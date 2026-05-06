# 05 — Voice pipeline & AI assistant

> *Everything that happens between a microphone and a speaking avatar.*

**Type:** Explanation + Reference · **Audience:** All engineers

---

## What this page covers

1. The full audio path from mic → Gemini → avatar.
2. The Gemini Live API specifics (model, modalities, transcription, voice).
3. The system prompt that turns Gemini into "Priya".
4. The tool schemas the bot can call.
5. The streaming caption pipeline (deduplication, tail-window, filtering).
6. The disambiguation-by-ordinal logic.
7. Common operational concerns (interrupt handling, idempotent start,
   double-WS protection).

The single file that owns most of this logic is
`frontend/src/features/assistant/useAssistant.js`. Read it alongside
this document.

---

## The full audio path

```mermaid
flowchart LR
    Mic["Browser microphone<br/>(getUserMedia)"]
    AC["AudioContext<br/>(16 kHz)"]
    AW["AudioWorklet<br/>/audioProcessor.js"]
    UA["useAssistant.js"]
    GW["Gemini WS<br/>(BidiGenerateContent)"]
    AS["App-server WS<br/>(:3001)"]
    TH["TalkingHead<br/>streamAudio (24 kHz)"]
    AV["3D avatar<br/>(lip-sync)"]
    DOM["Dom (DOM event<br/>volume → Waveform)"]

    Mic --> AC --> AW
    AW -->|Int16 PCM| UA
    AW -->|volume float| DOM
    UA -->|base64 PCM<br/>realtimeInput| GW
    UA -->|base64 PCM<br/>tool relay| AS
    GW -->|inlineData audio<br/>24 kHz PCM| UA --> TH --> AV
    GW -->|outputTranscription<br/>text deltas| UA --> Caption["CaptionStream"]
    GW -->|inputTranscription<br/>text deltas| UA -->|userUtterance| App["App.jsx<br/>ordinal detection"]
    GW -->|toolCall| UA --> AS --> Backend["domain/tools/executor"]
    Backend --> AS --> UA --> GW
```

A short narrative version for the impatient:

1. The browser asks for the microphone, opens an `AudioContext` at 16 kHz
   (Gemini's required input rate), and pipes mic input through an
   `AudioWorklet` (`/audioProcessor.js` in `public/`).
2. The worklet emits two things on a regular cadence:
   - **Volume** (a float for the waveform visualiser).
   - **Int16 PCM chunks** (Base64-encoded for transport).
3. The PCM chunks go to **two places**:
   - **Gemini Live**, as `realtimeInput.mediaChunks` with mime
     `audio/pcm;rate=16000`.
   - **Our app server's WebSocket**, as `{ type: "audio", ... }`. (Used
     today for session bookkeeping; intentional headroom for server-side
     features like recording or barge-in detection later.)
4. Gemini answers in 24 kHz PCM (`serverContent.modelTurn.parts[].inlineData`).
   We pipe each chunk into the avatar's `streamAudio()` so the lips
   sync to the actual audio.
5. Gemini also streams **transcription** in two flavours:
   - `outputTranscription` — what *Priya* is saying. We render this as
     captions.
   - `inputTranscription` — what the *visitor* is saying. We use this for
     interrupt detection AND for the disambiguation-by-ordinal logic.

---

## Gemini Live specifics

### Endpoint

```
wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1alpha.GenerativeService.BidiGenerateContent?key=<API_KEY>
```

### Setup payload

```js
{
  setup: {
    model: "models/gemini-2.5-flash-native-audio-preview-12-2025",
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Aoede" } } },
    },
    systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
    tools: [{ functionDeclarations: TOOLS_FROM_BACKEND }],
    inputAudioTranscription: {},     // enabled (no config needed)
    outputAudioTranscription: {},    // enabled
  },
}
```

The `tools` list is fetched at runtime from the backend
(`GET /tools`) so the source of truth lives in one place
(`backend/src/domain/tools/registry.js`).

### Why `Aoede`?

Listed as natural and warm. Other voices (`Puck`, `Kore`, `Charon`,
`Fenrir`) are available; we picked `Aoede` for the "calm, premium
receptionist" tone. To swap, change the `voiceName` in `useAssistant.js`.

### Modalities

We use `["AUDIO"]` only. We do **not** request `["AUDIO", "TEXT"]`
because the text turn is unreliable as a caption source — it sometimes
contains tool-call JSON, internal thoughts, or partial sentences. Captions
come from `outputTranscription` instead, which is the model's actual
spoken text.

---

## The system prompt

Verbatim, from `useAssistant.js`:

```text
## IDENTITY
You are Priya, the CyberOne front-desk concierge — calm, warm, professional, and never robotic. Speak as a human receptionist would at a premium IT-park lobby.

## GOAL
Help the visitor reach the right resident, capture the bare minimum needed (visitor name, 10-digit mobile, purpose, verified resident), and notify the host.

## STYLE
- Short sentences. Natural rhythm. Never read out unit numbers, member IDs, or any internal codes.
- Refer to residents by full name plus the building/tower if you have it (e.g. "Tanaji from Tower B"). NEVER say "unit 148" or any flat number aloud.
- Confirm gracefully ("Got it." / "Thank you." / "Just a moment.") instead of repeating the visitor verbatim.

## AMBIGUITY HANDLING
If 'find_member' returns multiple residents with similar names, DO NOT guess. Phrase the choices as a numbered list using the building/tower (no unit numbers):
   "I have a few people by that name. Option one is Tanaji from Tower B. Option two is Tanaji from Tower C. Which option works?"
Accept any of: "option one", "first one", "the first", "1", "Tower B Tanaji", or the visitor restating the name unambiguously.
Once the visitor picks, call 'update_visitor_info' with the chosen resident's name and continue without restating the list.

## REAL-TIME UPDATES
Call 'update_visitor_info' as soon as you learn any single detail (name, 10-digit mobile, purpose, or resolved resident). Don't batch.

## FINALIZATION
Once you have visitor name + 10-digit mobile + purpose + verified resident, call 'register_visitor'.

## CONVERSATION CLOSURE
After 'register_visitor' completes, say exactly:
"Please wait in the lobby — we're notifying your host and you'll receive a confirmation on your device."
Do not add anything after this sentence.
```

Why each section matters:

- **IDENTITY** keeps the model in character even on long turns.
- **STYLE** is *the* reason "unit 148" never gets read aloud — there is no
  enforcement other than the prompt; trust but verify with QA.
- **AMBIGUITY HANDLING** is calibrated against `update_visitor_info` so
  the bot will *say* the chosen resident even when the visitor says only
  "the second one".
- **REAL-TIME UPDATES** is what makes the dock tags fill in incrementally
  rather than all at once at the end.
- **CONVERSATION CLOSURE** is a fixed string so the UI knows when to
  trigger the photo capture without parsing the bot's wording.

---

## Tool schemas

Defined in `backend/src/domain/tools/registry.js`. The frontend fetches
them at runtime via `GET /tools`.

### `find_member`

```json
{
  "name": "find_member",
  "description": "Search for a society member by name. Use to verify resident existence.",
  "parameters": {
    "type": "object",
    "properties": {
      "name": { "type": "string", "description": "Full or partial name of the member." }
    },
    "required": ["name"]
  }
}
```

Behaviour:

- Requires ≥3 chars in `name`. Returns failure otherwise.
- Single match → returns the record + clears `session.pendingList`.
- Multiple matches → sets `session.pendingList`, returns
  `{ multiple: true, message: { member_details: [...] } }`.
- Zero matches → returns failure.

### `update_visitor_info`

```json
{
  "name": "update_visitor_info",
  "description": "Update the visitor's information (name, mobile, or purpose) as it is being gathered during the conversation. Use this as soon as you learn any detail to update the UI.",
  "parameters": {
    "type": "object",
    "properties": {
      "visitor_name":   { "type": "string" },
      "visitor_mobile": { "type": "string" },
      "purpose":        { "type": "string" },
      "resident_name":  { "type": "string" }
    }
  }
}
```

Behaviour: pure data echo. Returns `{ success: true, data: params }`.
**No session persistence.** This is intentional — it exists so the UI can
update tags in real time. The "real" persistence happens in
`register_visitor`.

### `register_visitor`

```json
{
  "name": "register_visitor",
  "description": "Submit final visitor registration. REQUIRED: Valid find_member result, visitor name, 10-digit mobile, and purpose.",
  "parameters": {
    "type": "object",
    "properties": {
      "visitor_name":   { "type": "string" },
      "visitor_mobile": { "type": "string", "description": "10-digit Indian mobile number (e.g. 9876543210)." },
      "coming_from":    { "type": "string", "description": "Coming from (e.g. Amazon, Guest)" },
      "purpose":        { "type": "string", "enum": ["Meeting", "Delivery"] },
      "member_id":      { "type": "number", "description": "The member_ids from find_member result" }
    },
    "required": ["visitor_name", "visitor_mobile", "member_id", "purpose"]
  }
}
```

Behaviour:

- Validates the mobile via `isValidMobileNumber` (regex
  `^[6-9]\d{9}$`, rejects all-same-digit dummies and `1234567890`).
- Looks up the member via `findMemberById`.
- Writes a Redis log row at `logs:visitor:<id>` (24 h TTL) and adds the
  ID to the daily set `logs:visitors:today`.
- Updates the session with visitor + member fields.
- Returns `{ success, message, trigger_flow: "register_visitor", ... }`.

The `trigger_flow` field tells the browser **"now go take the photo and
register the visit with CubeOne"** — see `App.jsx` →
`handleRegistration`.

---

## The streaming caption pipeline

Captions are not just `setText(message)` — they need to handle:

- **Partial deltas**: Gemini sometimes splits words across messages
  ("Take ca" → "re." reassembles to "Take care.").
- **Overlapping deltas**: occasionally Gemini re-sends the tail of the
  previous message with new content tacked on.
- **Tool-call leakage**: in older versions, the `parts[].text` channel
  could contain JSON or function-call internals.
- **2-line cap**: like real movie subtitles, never more than two lines.

The pipeline:

```
Gemini deltas
   │
   ▼
appendBotCaption(delta)        ─ suffix/prefix overlap dedup (≤64 chars)
   │                              + collapse whitespace
   ▼
captionBufRef (running buffer)
   │
   ▼
finalizeBotCaption()           ─ on turnComplete; clears buffer after 2.5 s
   │
   ▼
clearBotCaption()              ─ on interrupted / stop()
   │
   ▼
isHumanReadable() filter       ─ rejects JSON-shaped strings
   │
   ▼
setCaption(buffer) → CaptionStream
   │
   ▼
isCleanCaption() filter (UI side, defensive)
   │
   ▼
tail(text, 110)                ─ keep only last 110 chars on word boundary
   │
   ▼
<div class="caption-line">
  <div class="caption-line__text">…</div>   ← max-height = lh × fz × 2
</div>
```

Two filters belt-and-braces against tool-call leakage. The text reaches
the DOM only if both pass.

---

## Disambiguation by ordinal

When `find_member` returns multiple candidates with the same name (e.g.
two residents called "Tanaji"), the bot reads them as:
*"Option one is Tanaji from Tower B, option two is Tanaji from Tower C."*

The visitor responds with an ordinal: *"second one"*.

Gemini sends `inputTranscription` deltas of the visitor's speech,
**concurrently with** producing its own audio response. Eventually it
calls `update_visitor_info` with `resident_name: "Tanaji"`. But that
string alone cannot disambiguate — both candidates are named "Tanaji".

Solution: **read the ordinal from the visitor's own speech**.

```
useEffect(() => {
  if (current !== STATES.DISAMBIG) {
    ordinalPickRef.current = null;
    return;
  }
  const idx = detectOrdinalIndex(assistant.userUtterance, candidates.length);
  if (idx >= 0) {
    ordinalPickRef.current = candidates[idx];
    setAutoPickedKey(...);  // visual flash
  }
}, [assistant.userUtterance, current, candidates]);
```

`detectOrdinalIndex(utterance, max)` matches against:

```
first / 1st / one  / number one  / option one  / option 1   → 0
second / 2nd / two / number two  / option two  / option 2   → 1
third  / 3rd / three / number three / option three / option 3 → 2
fourth / 4th / four  / number four  / option four / option 4  → 3
fifth  / 5th / five  / number five  / option five / option 5  → 4
```

Plus a digit fallback: `(option|number|the )?\d(st|nd|rd|th)?`.

**Latest-wins** within the trailing 140 chars of the utterance — so
self-corrections like *"first… no, second"* resolve to **second**.

When `update_visitor_info` fires, `handleToolResult` consumes the ref
with priority order:

1. `ordinalPickRef` (high-confidence, derived from visitor speech)
2. Unique candidate match by name OR by combined name + tower
3. First candidate (last-resort)

After 550 ms of terracotta flash, `DISAMBIG_PICK` dispatches and the
state machine returns to LIVE. The visitor never sees a stalled picker.

---

## Idempotent `start()` and double-WS protection

`useAssistant.start()` is **idempotent** by design:

```js
if (isStartingRef.current || active || geminiWsRef.current) {
  console.log("[useAssistant] start() ignored — already starting/active");
  return;
}
```

Why this matters: the redesign streamlined the flow so a single
"Tap to begin" both transitions to LIVE **and** calls `start()`. Without
the guard, a fast double-tap (or React StrictMode in dev) would open two
WebSockets and fire every transcription delta twice — the user-visible
symptom was "you with your visitor you with your visitor registration
registration today? today?" duplicated text in the caption.

Belt-and-braces: even if the guard somehow fails, `appendBotCaption` does
suffix/prefix overlap dedup so duplicated deltas merge cleanly.

---

## Interrupt / barge-in handling

The bot streams audio for several seconds at a time. If the visitor
starts talking mid-sentence, we want the avatar to stop immediately.

```
ws.onmessage:
  if (data.serverContent?.interrupted) {
    isBotSpeakingRef.current = false;
    headRef.current.streamInterrupt();
    clearBotCaption();
  }
```

Plus a client-side guard: when `inputTranscription` arrives **while the
bot is speaking**, we call `triggerInterruption()` which is the same
operation issued early.

The mic stays open the whole time — what changes is whether we forward
mic audio to Gemini (`isPrimarySpeakerRef.current && !isBotSpeakingRef.current`).

---

## What the assistant hook returns

Used by `App.jsx`:

```js
const assistant = useAssistant(VITE_GEMINI_API_KEY, headRef, handleToolResult);

// returns:
{
  start, stop,
  status,          // human-readable status string
  caption,         // streaming bot subtitle (string, may be "")
  userUtterance,   // streaming user speech (for ordinal detection only)
  volume,          // float for waveform
  active,          // true once first audio chunk has been received
  connecting,      // true between user tap and first audio chunk
  sessionId,
  analyser,        // AnalyserNode for the waveform component
}
```

`active` and `connecting` together drive the dock's eyebrow text:

| `connecting` | `active` | Eyebrow |
|---|---|---|
| `true` | `false` | "Connecting…" |
| `false` | `true` | "Listening" (or "Looking that up…" while a tool runs) |

There is **no** "Tap to speak" two-step button. The whole UI is one
listening state from the moment the user taps "Begin".

---

## Gotchas

- **Don't send mic audio while the bot is speaking.** It causes the bot
  to interrupt itself. The `isBotSpeakingRef` gate exists for this.
- **Don't trust `parts[].text` for captions.** It can contain tool-call
  JSON. Use `outputTranscription` only.
- **Don't render `inputTranscription`.** Privacy + clutter. We use it
  only for interrupt detection and ordinal parsing.
- **Don't change `responseModalities` to include `"TEXT"`.** Native
  audio model behaves better with `["AUDIO"]` alone.
- **Don't add a frame to the avatar overlay**. The whole point of the
  redesign was to put the caption *next to* the avatar, not on top of it.

For more cross-cutting decisions and context, continue to
[09 — Context for agents](./09-context-for-agents.md).

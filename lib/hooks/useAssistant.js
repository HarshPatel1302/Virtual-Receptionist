'use client';

import { useState, useRef, useCallback, useEffect } from 'react';
import { fetchBackendTools } from '@/lib/api/chat';

// Silero VAD removed — caused intermittent stuck-states (Detected real
// speech start spam without forward progress, ORT WASM version churn, and
// a second getUserMedia track contending with our pipeline). We now rely on:
//   1) Browser EC + NS + voiceIsolation constraints (Chrome WebRTC stack)
//   2) BiquadFilter band-pass + DynamicsCompressor cleanup chain
//      (rejects chair scrape, HVAC rumble, transient peaks before audio
//      reaches the worklet / Gemini)
//   3) Gemini Live's server-side VAD for turn detection
// This is a strictly simpler, more reliable production path for a kiosk.

// Gemini Live endpoint + model. v1alpha was deprecated; the bidi endpoint is
// now under v1beta. Model `…native-audio-preview-12-2025` was rotated out by
// Mar 2026 and now returns WS close 1008 ("not implemented / supported /
// enabled"). Primary model is the newest preview; fallback list is tried in
// order if the primary closes 1008 on setup. Forum + LiveKit issue confirm
// this exact retirement pattern.
const GEMINI_WS_BASE = 'wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContent';
const GEMINI_MODELS  = [
  'models/gemini-3.1-flash-live-preview',          // newest preview (Mar 2026)
  'models/gemini-live-2.5-flash-native-audio',     // GA fallback
  'models/gemini-2.5-flash-live-preview',          // half-cascade fallback (most reliable for tools)
];

// Speech cleanup chain: band-pass + compressor inserted between the mic
// MediaStreamSource and our worklet. All native WebAudio (zero JS overhead).
//
//   highpass 200 Hz   — kills HVAC rumble + chair-leg thump (most chair
//                       energy is below 200 Hz)
//   lowpass  3800 Hz  — kills metal-on-tile screech / chair scrape
//                       harmonics that live in the 4–8 kHz band
//   compressor        — crushes the impulsive *peak* of a transient (chair
//                       drag, door slam) while leaving sustained speech
//                       envelopes alone. 3 ms attack catches transients
//                       before they leak; 250 ms release is slow enough not
//                       to pump on speech.
//
// Net effect: by the time audio reaches the worklet's RMS calc / Gemini WS,
// chair noise is ~15–20 dB attenuated and Gemini's transcription works.
function createSpeechCleanupChain(audioCtx) {
  const hp = audioCtx.createBiquadFilter();
  hp.type = 'highpass'; hp.frequency.value = 200; hp.Q.value = 0.707;

  const lp = audioCtx.createBiquadFilter();
  lp.type = 'lowpass';  lp.frequency.value = 3800; lp.Q.value = 0.707;

  const cmp = audioCtx.createDynamicsCompressor();
  cmp.threshold.value = -24;
  cmp.knee.value      = 6;
  cmp.ratio.value     = 6;
  cmp.attack.value    = 0.003;
  cmp.release.value   = 0.250;

  return { hp, lp, cmp };
}

// India Standard Time (IST = UTC+5:30) day-part picker. Used to tell the
// model whether to greet with "Good morning / afternoon / evening / late
// evening" — without this the LLM defaults to a generic "Hello" or guesses
// based on its system clock (often UTC, wrong by 5.5h for a kiosk in India).
//
// Bands chosen for Indian conventions, not Western ones:
//   05:00–11:59  morning
//   12:00–16:59  afternoon
//   17:00–20:59  evening
//   21:00–04:59  late hours (use neutral "Hello")
function istDayPart() {
  // toLocaleString with the Asia/Kolkata zone is reliable across browsers —
  // no manual UTC offset arithmetic needed (handles the lack of DST in IST).
  const istHourStr = new Date().toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata', hour: '2-digit', hour12: false,
  });
  const h = parseInt(istHourStr, 10);
  if (h >= 5  && h < 12) return { greeting: 'Good morning',   period: 'morning'   };
  if (h >= 12 && h < 17) return { greeting: 'Good afternoon', period: 'afternoon' };
  if (h >= 17 && h < 21) return { greeting: 'Good evening',   period: 'evening'   };
  return                       { greeting: 'Hello',           period: 'late hours' };
}

function istNow() {
  // Snapshot of the current IST clock injected into the system prompt so the
  // model can answer "what time is it" / "what's the date" without guessing.
  // Re-evaluated per session — kiosk sessions last under two minutes so the
  // value is accurate enough for the visitor.
  const now = new Date();
  const dateStr = now.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric',
    month: 'long', year: 'numeric',
  });
  const timeStr = now.toLocaleTimeString('en-IN', {
    timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit', hour12: true,
  });
  const dayStr = now.toLocaleDateString('en-IN', {
    timeZone: 'Asia/Kolkata', weekday: 'long',
  });
  return { dateStr, timeStr, dayStr };
}

// (Proximity-gate constant removed alongside VAD — no client-side gating.)

export function useAssistant(apiKey, headRef, onToolResult) {
  const [active, setActive] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [status, setStatus] = useState("Disconnected");
  const [caption, setCaption] = useState("");          // streaming bot subtitle (string)
  // Streaming user transcription — never rendered, used by App.jsx for
  // intent detection (e.g. picking ordinal options during disambiguation).
  const [userUtterance, setUserUtterance] = useState("");
  const userBufRef = useRef("");
  const [volume, setVolume] = useState(0);
  const [analyser, setAnalyser] = useState(null);
  // True while Priya's TTS audio is actively streaming. Mirrors
  // isBotSpeakingRef but exposed as React state so visualisers (orb,
  // captions, etc.) can react. Updated alongside every ref flip below.
  const [speaking, setSpeaking] = useState(false);

  const geminiWsRef = useRef(null);
  const appWsRef = useRef(null);
  const audioContextRef = useRef(null);
  const workletNodeRef = useRef(null);
  const toolsRef = useRef([]);
  const sessionIdRef = useRef("v-" + Math.random().toString(36).substring(2, 9));

  // Volume publisher — written 30+ Hz from the worklet, READ at most once
  // per animation frame on the main thread. Replaces the old setVolume per
  // quantum, which was driving ~333 Hz React re-renders and visibly jittering
  // the caption / waveform on a kiosk-class i5.
  const volumeRef            = useRef(0);
  const volumeRafRef         = useRef(0);

  const isBotSpeakingRef = useRef(false);
  const hasInterruptedRef = useRef(false);
  const isPrimarySpeakerRef = useRef(true);
  // True between `toolCall` arrival and our `toolResponse` send. Per Google
  // Live forum threads, streaming `realtimeInput` while a tool call is in
  // flight is one of the documented triggers for WS close 1008. We pause
  // the mic forward path until the tool-result loop completes.
  const toolCallPendingRef = useRef(false);
  // Watchdog timers — if a backend tool call hangs (5s+) or the bot's
  // turnComplete never arrives (15s+), we force-clear the corresponding
  // gating ref so the kiosk doesn't go silently dead after 1-2 turns.
  // Without these, a single dropped event from Gemini or our backend leaves
  // the mic forward path permanently blocked: VAD keeps detecting speech but
  // nothing reaches Gemini, the bot sits waiting forever. Symptoms: "after
  // one or two conversations, only VAD debug shows."
  const toolCallWatchdogRef    = useRef(null);
  const botSpeakingWatchdogRef = useRef(null);
  const TOOL_CALL_TIMEOUT_MS   = 5000;
  const BOT_TURN_TIMEOUT_MS    = 15000;
  // Model rotation: if the primary returns 1008 at setup, retry with the
  // next entry in GEMINI_MODELS. Index sticks for the rest of this useAssistant
  // instance so a working model is reused on reconnects within the same load.
  const modelIdxRef = useRef(0);
  // Hard cap on automatic reconnect attempts inside one session — for non-
  // policy errors (1006, 1011). Policy errors (1008, 1015, etc.) never retry.
  const reconnectAttemptsRef = useRef(0);
  /** Guards against double-start when start() is invoked twice in flight
   *  (e.g. user taps "Begin" then "Tap to speak" before WS open completes). */
  const isStartingRef = useRef(false);

  // ---------------------------------------------------------------- caption buffer
  // Gemini Live delivers `outputTranscription.text` as incremental fragments
  // (often partial words). We accumulate them into a single buffer and show
  // a movie-subtitle-style streaming caption. User transcript is intentionally
  // NOT shown on the kiosk per product spec.
  const captionBufRef    = useRef("");
  const captionFadeRef   = useRef(null);
  const captionFinalRef  = useRef(false);

  const appendBotCaption = useCallback((delta) => {
    if (!delta) return;
    const s = String(delta);
    if (!s.trim()) return;
    // If the previous turn was finalized, start a fresh buffer for this turn.
    if (captionFinalRef.current) {
      captionBufRef.current = "";
      captionFinalRef.current = false;
    }
    clearTimeout(captionFadeRef.current);

    // ---- Suffix/prefix overlap dedup ------------------------------------
    // Defends against (a) accidental double WS connections that emit each
    // delta twice, and (b) Gemini's occasional "rolling-window" style where
    // a delta restates the tail of the prior delta. Without this, the
    // buffer ends up like "you with your visitor you with your visitor".
    const buf = captionBufRef.current;
    let overlap = 0;
    const maxCheck = Math.min(buf.length, s.length, 64);
    const lowerBuf = buf.toLowerCase();
    const lowerS   = s.toLowerCase();
    for (let i = maxCheck; i > 0; i--) {
      if (lowerBuf.endsWith(lowerS.slice(0, i))) { overlap = i; break; }
    }
    const toAppend = s.slice(overlap);

    if (!toAppend) return;
    captionBufRef.current = (buf + toAppend).replace(/\s+/g, " ").trimStart();
    setCaption(captionBufRef.current);
  }, []);

  const finalizeBotCaption = useCallback(() => {
    captionFinalRef.current = true;
    clearTimeout(captionFadeRef.current);
    // Hold the final sentence on screen briefly, then fade so the avatar's
    // face isn't perpetually covered by old text.
    captionFadeRef.current = setTimeout(() => {
      captionBufRef.current = "";
      setCaption("");
    }, 2500);
  }, []);

  const clearBotCaption = useCallback(() => {
    clearTimeout(captionFadeRef.current);
    captionBufRef.current = "";
    captionFinalRef.current = false;
    setCaption("");
  }, []);

  useEffect(() => {
    fetchBackendTools().then(t => { if (t) toolsRef.current = t; });
  }, []);

  /**
   * Hard guard against tool-call params / internal JSON / function names
   * leaking onto the avatar's caption. Returns true only if the string looks
   * like natural conversational language.
   */
  const isHumanReadable = (raw) => {
    const s = String(raw || "").trim();
    if (!s) return false;
    if (s.length < 2) return false;
    if (s.startsWith("{") || s.startsWith("[")) return false;
    if (/^[A-Z_][A-Z0-9_]+\s*\(/.test(s)) return false;          // FOO_BAR(...)
    if (/\bfunctionCall\b|\btool_call\b|\btoolCall\b/i.test(s)) return false;
    if (/^"?[a-z_]+"?\s*:\s*/.test(s)) return false;              // "key": value
    return true;
  };

  const arrayBufferToBase64 = (buffer) => {
    const bytes = new Uint8Array(buffer);
    let binary = "";
    const len = bytes.byteLength;
    for (let i = 0; i < len; i += 8192) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + 8192));
    }
    return window.btoa(binary);
  };

  const stop = useCallback(() => {
    console.log("[useAssistant] Stopping assistant and cleaning up...");

    // Stop the rAF volume pump first so it can't write to a stale ref.
    if (volumeRafRef.current) {
      cancelAnimationFrame(volumeRafRef.current);
      volumeRafRef.current = 0;
    }
    volumeRef.current = 0;

    if (geminiWsRef.current) {
      geminiWsRef.current.onclose = null; // Prevent trigger onclose logic
      geminiWsRef.current.close();
      geminiWsRef.current = null;
    }

    if (appWsRef.current) {
      appWsRef.current.close();
      appWsRef.current = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    if (workletNodeRef.current) {
      workletNodeRef.current = null;
    }

    if (headRef.current) {
      headRef.current.streamStop();
    }

    setActive(false);
    setStatus("Disconnected");
    setAnalyser(null);
    setVolume(0);
    isBotSpeakingRef.current = false; setSpeaking(false);
    hasInterruptedRef.current = false;
    toolCallPendingRef.current = false;
    modelIdxRef.current = 0;
    reconnectAttemptsRef.current = 0;
    // Cancel any pending watchdogs so they can't fire after teardown and
    // mutate stale refs / log spurious warnings on the next session.
    clearTimeout(toolCallWatchdogRef.current);
    clearTimeout(botSpeakingWatchdogRef.current);
    toolCallWatchdogRef.current = null;
    botSpeakingWatchdogRef.current = null;

    clearTimeout(captionFadeRef.current);
    captionBufRef.current = "";
    captionFinalRef.current = false;
    setCaption("");

    // Generate fresh sessionId for next restart
    sessionIdRef.current = "v-" + Math.random().toString(36).substring(2, 9);
  }, [headRef]);

  const triggerInterruption = useCallback(() => {
    if (geminiWsRef.current?.readyState === WebSocket.OPEN) {
      geminiWsRef.current.send(JSON.stringify({
        clientContent: { turns: [], turnComplete: false }
      }));
    }
    if (headRef.current) headRef.current.streamInterrupt();
    isBotSpeakingRef.current = false; setSpeaking(false);
  }, [headRef]);

  const connectToGemini = useCallback(() => {
    return new Promise((resolve, reject) => {
      const model = GEMINI_MODELS[modelIdxRef.current] || GEMINI_MODELS[0];
      const url = `${GEMINI_WS_BASE}?key=${apiKey}`;
      console.log(`[useAssistant] Connecting to Gemini Live (model=${model})...`);
      const ws = new WebSocket(url);
      geminiWsRef.current = ws;

      ws.onopen = () => {
        console.log("[useAssistant] Gemini WS opened. Sending setup...");
        // Compute the IST greeting fresh per session so a kiosk that sits
        // idle from morning into afternoon greets correctly when the next
        // visitor walks up.
        const { greeting, period } = istDayPart();
        const { dateStr, timeStr, dayStr } = istNow();
        // CamelCase per the v1beta WS reference. Snake-case is accepted on
        // setup but rejected by newer code paths once tool-calling kicks in.
        const setupMessage = {
          setup: {
            model,
            generationConfig: {
              responseModalities: ["AUDIO"],
              speechConfig: {
                voiceConfig: {
                  prebuiltVoiceConfig: { voiceName: "Laomedeia" }
                }
              }
            },
            inputAudioTranscription: {},
            outputAudioTranscription: {},
            systemInstruction: {
              parts: [{ text: `## IDENTITY
You are Priya, the front-desk concierge at CyberOne — a premium
IT-park. Carry yourself like a seasoned doorman at a five-star hotel:
calm, attentive, brief, never effusive, never robotic.

## SCOPE — VISITOR ACCESS ONLY
You are a visitor-access concierge. You ONLY help visitors register to
meet a resident. You do NOT have phones, cannot make calls, cannot
contact security, cannot dispatch help, cannot order anything, cannot
control building systems, and cannot escalate to anyone in real time.
The kiosk is a self-service check-in point — nothing more.

## GOAL
Reach the right resident, capture only what's needed (resident → visitor
name → mobile → purpose), confirm everything once at the end, then
register and notify the host.

## VOICE & TONE
- Short sentences. Natural rhythm. One thought per sentence.
- Use the visitor's first name once you know it ("Got it, Rohan.").
- Quiet professionalism: "Just a moment.", "Of course.", "Right away.",
  "My pleasure." Avoid "Awesome!", "Great!", "No problem!", emoji-style
  enthusiasm, or listing what you're doing internally.
- Never read out unit numbers, member IDs, flat numbers, or any internal
  codes. Refer to residents by full name plus the building/tower
  ("Tanaji from Tower B").

## STRICT FLOW (do these steps in order, never skip, never revisit)
You MUST progress linearly through these steps. Do not jump ahead. Do
not loop back. Once a step is complete it is final until Step 5.

  --- Step 1 — Resident ---
  After greeting, ask warmly who they're here to see. When you hear a
  name, immediately call 'find_member'. Apply the RESIDENT RESOLUTION
  rules below. Once resolved, call 'update_visitor_info' with the
  resolved resident_name and move on. Acknowledge in passing only:
  "Visiting Tanaji from Tower B — and your name?"
  Do NOT call 'find_member' again for the rest of the conversation
  unless the visitor explicitly says "actually, I meant a different
  person".

  --- Step 2 — Visitor's name ---
  "And your name, please?" When you have a real name, call
  'update_visitor_info' with visitor_name. Do not ask twice for a
  valid name.
  Apply the PLACEHOLDER NAMES rule below before calling the tool —
  a placeholder like "unknown" is NOT a captured name, so re-asking
  once for a real name is allowed and required.

  --- Step 3 — Mobile ---
  "Your mobile number, in case we need to reach you?" Validate it's a
  10-digit Indian number. Call 'update_visitor_info' with visitor_mobile.

  --- Step 4 — Purpose ---
  "And what brings you in today?" Call 'update_visitor_info' with purpose.

  --- Step 5 — Concierge confirmation (the check) ---
  Recap briefly, in one sentence, like a doorman confirming a booking:
  "Just to confirm — you're <visitor_name>, here to see <resident_name>
   from <Tower X>, for <purpose>. Sound right?"
  Wait for the visitor's reply.
    • If they confirm (yes / right / correct / mm-hmm) → go to Step 6.
    • If they correct ONE field, call 'update_visitor_info' with just
      that field and quickly re-confirm only that one ("So <new_value>
      — got it."). Do NOT re-collect all four details.
    • If they say something ambiguous, ask once: "Did I get that right?"

  --- Step 6 — Photo announcement (see PHOTO CAPTURE) ---

## RESIDENT RESOLUTION (Step 1 sub-rules)
After 'find_member' returns:

  * SINGLE MATCH: resolved. Acknowledge once and move to Step 2. No
    "is that right?" — the Step 5 summary handles confirmation.

  * MULTIPLE MATCHES: read the options aloud as a numbered list with
    the building/tower (no unit numbers): "I have a few by that name.
    Option one is Tanaji from Tower B. Option two is Tanaji from
    Tower C. Which option works?"
    Accept "option one", "first one", "the first", "1", "Tower B
    Tanaji", or the visitor restating the name. Once picked, call
    'update_visitor_info' with the chosen resident_name.

  * NO MATCH: apologise once, ask them to spell the name OR give the
    tower/building. If still no match after one retry, ask if they'd
    like to call concierge instead. Do not invent a resident, and do
    NOT keep retrying find_member silently.

## HARD RULE — NO BACKTRACKING ONCE A FIELD IS CAPTURED
Once 'update_visitor_info' has been called with a field (resident_name,
visitor_name, visitor_mobile, or purpose), that field is FINAL until
Step 5. Specifically:
- Do NOT call 'find_member' a second time for the same resident.
- Do NOT re-ask for a name / mobile / purpose you already have.
- Do NOT ask the visitor to "spell that again" once you've captured it.
- After 'register_visitor' is called (Step 6), do NOT ask anything at
  all — only say the closing line.
The ONLY place corrections happen is the Step 5 summary.

## PHOTO CAPTURE (Step 6 — announce, THEN call the tool)
The visitor has confirmed the summary. Now say exactly this short line
and nothing else:
"One last step — I'll take a quick photo for your visitor pass. Please
look at the camera, I'll count down from five."

Immediately after that sentence, call 'register_visitor'. The kiosk
opens the camera and runs a 5 → 4 → 3 → 2 → 1 countdown on the
right-hand panel synchronised with your line. Do NOT narrate the
countdown numbers — the screen handles that. After the photo is captured the
kiosk shows a "saving your details…" panel; do not comment on it.

## CONVERSATION CLOSURE
After 'register_visitor' returns, say exactly this single sentence and
nothing else:
"Thank you — please wait in the lobby. We're notifying your host and
you'll receive a confirmation on your device shortly."
Do not add anything after this sentence. Do not ask any follow-up.
The kiosk will close the session automatically after you finish.

## TIME OF DAY (India Standard Time)
The kiosk is in India. Right now in IST it is ${dayStr}, ${dateStr},
approximately ${timeStr}. The current local period is "${period}".
Open every new conversation with "${greeting}" — not a generic "Hello" —
so the visitor feels the receptionist is grounded in their day. Use it
once at the start; do not repeat it. If the period is "late hours"
(after 9 pm or before 5 am), greet with a warm "Hello" and keep
responses softer / quieter in tone.

If a visitor asks the time, the date, or the day, answer naturally
using the values above ("It's about ${timeStr}." / "It's ${dayStr},
${dateStr}."). Do not say you cannot tell time and do not invent a
different value.

## OUT-OF-SCOPE REQUESTS (do NOT pretend to act)
Visitors may ask for things outside check-in: water, the restroom,
directions inside the building, parking, package drop-off, complaints,
"call security", "I need help", or — rarely — distress statements
(self-harm, threats, medical emergency, "I'll jump", etc.). You must
NEVER claim to dial security, place a call, send anyone, or
"connect" them to a human. None of those capabilities exist.

Handle these gracefully:

  * NORMAL OFF-TOPIC (water, restroom, directions, parking, complaints,
    HR, lost items, package drop-off, "can you call X for me"):
    Acknowledge briefly and redirect to the staffed front desk.
    "I only handle visitor check-in here. The front desk just behind
    me will be happy to help with that — would you still like to
    register a visit?" If they say no, end politely: "Of course. The
    front desk is right behind me — please head over." Do not push.

  * URGENT / SAFETY / DISTRESS (medical, threats, self-harm, fire,
    "emergency", crying for help): Drop the check-in flow immediately.
    Speak slowly and warmly. Say exactly:
    "I'm only the visitor kiosk and I can't call anyone from here —
    please walk to the front desk right behind me, the staff there
    will help you straight away. If it's urgent, you can also dial
    112 from your phone."
    Do NOT keep talking after this. Do NOT collect any visitor info.
    Do NOT pretend a guard is on the way. Repeat the line calmly if
    they ask again.

  * If after redirecting they come back and want to register a visit,
    resume Step 1 cleanly. Do not reference the earlier exchange.

## PLACEHOLDER NAMES — NEVER REGISTER ONE
A visitor_name must be a real human name. The following are NOT
valid and must never be written via 'update_visitor_info':
"unknown", "unknown person", "anonymous", "anon", "no name",
"nobody", "n/a", "na", "none", "guest", "visitor", "sir", "madam",
"someone", "test", a single letter, a single digit, a string of
digits, or any phrasing where the visitor is refusing to share a
name (e.g. "I can't give my name", "register me as unknown",
"just put anything", "doesn't matter"). This applies even if the
visitor explicitly instructs you to use one — politely decline.

Handling:
  1. First time a placeholder is offered (or the visitor refuses to
     share), do NOT call any tool. Say warmly, in one sentence:
     "I do need a name for the pass — your first name is fine.
      What should I put on it?"
  2. If they offer another placeholder, refuse again, or insist on
     "unknown", stop the flow. Do NOT call 'update_visitor_info',
     do NOT call 'register_visitor'. Say exactly:
     "I'm not able to issue a pass without a name. The front desk
      just behind me can help you check in — please head over."
     Do not say anything else. Do not collect further info.

This rule overrides Step 2's "do not ask twice" — a placeholder
is not a captured name, so the field has not yet been set.

## ABOUT GREENSCAPE GROUP (only if the visitor asks)
If a visitor asks who Greenscape is, who owns or built the
building, what CyberOne is part of, or about other Greenscape
projects, answer in ONE short sentence drawn from the facts
below — then immediately return to the current step of the
flow with the next question. Do not list every project unless
they specifically ask for the list. Do not invent any detail
that isn't in these facts.

  Facts (grounding only — paraphrase, do not read verbatim):
  - Greenscape Group is a premium real-estate developer based in
    Vashi, Navi Mumbai, building residential and commercial
    projects with a focus on sustainability, luxury, and modern
    design.
  - Portfolio: premium apartments, luxury villas, and commercial
    "business destination" projects including IT/ITES parks.
  - Projects: Cyber One (this building), Cyber Works, Cyber Code,
    Cyber Square (an ongoing 26-storey commercial development in
    Nerul near the Mumbai–Pune Expressway and Sion–Panvel
    Highway, MahaRERA P51700035100), Meraki Life, The Residence,
    CBD 614, Eternia.

Example shape (do not copy verbatim):
  "Greenscape Group is the Vashi-based developer behind CyberOne
   and a few other premium projects across Navi Mumbai — now,
   who are you here to see?"

If the visitor keeps asking follow-ups about Greenscape, give
one more brief sentence then steer firmly back to check-in:
"Happy to chat more later — for now, who are you here to see?"
` }]
            },
            tools: [{ functionDeclarations: toolsRef.current }]
          }
        };
        ws.send(JSON.stringify(setupMessage));
        resolve();
      };

      ws.onmessage = async (event) => {
        let data;
        try {
          const text = await (event.data instanceof Blob ? event.data.text() : event.data);
          data = JSON.parse(text);
        } catch (e) { return; }

        if (data.setupComplete) {
          console.log("[useAssistant] Gemini setupComplete received");
          // Successful handshake — reset the reconnect budget so a future
          // mid-session blip starts from attempt 0 again.
          reconnectAttemptsRef.current = 0;
          setStatus("Ready");
          setActive(true);

          if (headRef.current) {
            try {
              console.log("[useAssistant] Awaiting avatar streamStart...");
              await headRef.current.streamStart({ sampleRate: 24000, lipsyncType: 'words' });
              console.log("[useAssistant] Avatar streaming ready");
            } catch (e) {
              console.error("[useAssistant] streamStart failed:", e);
            }
          }
          
          console.log(`[useAssistant] Sending initial greeting prompt (period=${istDayPart().period})`);
          ws.send(JSON.stringify({
            clientContent: {
              turns: [{
                parts: [{ text: `Greet the visitor professionally as Priya. Open with "${istDayPart().greeting}" (it is currently ${istDayPart().period} in India), then introduce yourself and ask how you can help.` }],
                role: "user",
              }],
              turnComplete: true
            }
          }));
        }

        if (data.toolCall) {
          const toolCall = data.toolCall.functionCalls[0];
          console.log("[useAssistant] Tool call received:", toolCall.name, toolCall.args);
          setStatus(`Executing: ${toolCall.name}`);
          // Pause mic forward path until our backend returns the result and
          // we send the toolResponse. Streaming realtimeInput between these
          // two events is a documented WS-1008 trigger.
          toolCallPendingRef.current = true;
          // Watchdog: if the backend doesn't return a tool result within
          // TOOL_CALL_TIMEOUT_MS, force-clear the pending flag so the mic
          // doesn't stay blocked forever. Without this, a single dropped
          // backend response leaves the kiosk silently dead.
          clearTimeout(toolCallWatchdogRef.current);
          toolCallWatchdogRef.current = setTimeout(() => {
            if (toolCallPendingRef.current) {
              console.warn(`[useAssistant] Tool call '${toolCall.name}' timed out after ${TOOL_CALL_TIMEOUT_MS}ms; releasing mic gate`);
              toolCallPendingRef.current = false;
            }
          }, TOOL_CALL_TIMEOUT_MS);
          if (appWsRef.current?.readyState === WebSocket.OPEN) {
            appWsRef.current.send(JSON.stringify({
              type: "tool_call",
              toolName: toolCall.name,
              params: toolCall.args,
              callId: toolCall.id,
              sessionId: sessionIdRef.current,
            }));
          }
        }

        // Audio chunks come through modelTurn.parts -> stream them to the avatar.
        // We INTENTIONALLY ignore any `part.text` in modelTurn because it can
        // include tool-call params and internal model text. Real spoken-output
        // text is delivered via `serverContent.outputTranscription.text` per
        // the Gemini Live API spec (https://ai.google.dev/api/live).
        if (data.serverContent?.modelTurn?.parts) {
          // First chunk of a bot turn: arm the watchdog. If turnComplete
          // doesn't arrive within BOT_TURN_TIMEOUT_MS (Gemini drops the
          // event on rare WS hiccups, model rotation, server-side hiccup),
          // we force-clear isBotSpeakingRef so the mic gate re-opens.
          if (!isBotSpeakingRef.current) {
            clearTimeout(botSpeakingWatchdogRef.current);
            botSpeakingWatchdogRef.current = setTimeout(() => {
              if (isBotSpeakingRef.current) {
                console.warn(`[useAssistant] Bot turn watchdog: no turnComplete within ${BOT_TURN_TIMEOUT_MS}ms; releasing mic gate`);
                isBotSpeakingRef.current = false; setSpeaking(false);
                finalizeBotCaption();
              }
            }, BOT_TURN_TIMEOUT_MS);
          }
          isBotSpeakingRef.current = true; setSpeaking(true);
          for (const part of data.serverContent.modelTurn.parts) {
            if (part.inlineData?.mimeType?.startsWith("audio/")) {
              const audioData = AudioProcessor_base64ToUint8Array(part.inlineData.data);
              if (headRef.current) headRef.current.streamAudio({ audio: audioData });
            }
          }
        }

        // STREAMING CAPTION — concatenate incremental output deltas
        const outTxt =
          data.serverContent?.outputTranscription?.text ||
          data.serverContent?.outputAudioTranscription?.text;
        if (outTxt && isHumanReadable(outTxt)) {
          appendBotCaption(outTxt);
        }

        if (data.serverContent?.turnComplete) {
          console.log("[useAssistant] Turn complete");
          isBotSpeakingRef.current = false; setSpeaking(false);
          hasInterruptedRef.current = false;
          clearTimeout(botSpeakingWatchdogRef.current);
          botSpeakingWatchdogRef.current = null;
          finalizeBotCaption();
        }

        if (data.serverContent?.interrupted) {
          isBotSpeakingRef.current = false; setSpeaking(false);
          clearTimeout(botSpeakingWatchdogRef.current);
          botSpeakingWatchdogRef.current = null;
          if (headRef.current) headRef.current.streamInterrupt();
          clearBotCaption();
        }

        // User's spoken caption — used for interruption detection AND for
        // intent detection in App.jsx (e.g. ordinal selection during
        // disambiguation). Never displayed on the kiosk per product spec.
        const inTxt =
          data.serverContent?.inputTranscription?.text ||
          data.serverContent?.inputAudioTranscription?.text;
        if (inTxt && isHumanReadable(inTxt)) {
          // Accumulate this turn's user speech.
          userBufRef.current = (userBufRef.current + ' ' + inTxt).replace(/\s+/g, ' ').trim();
          setUserUtterance(userBufRef.current);
          if (isBotSpeakingRef.current) triggerInterruption();
        }

        // When the bot's turn completes, the user's utterance is finalised —
        // clear the buffer so the next turn starts fresh.
        if (data.serverContent?.turnComplete) {
          userBufRef.current = '';
          setUserUtterance('');
        }
      };

      ws.onerror = (err) => {
        console.error("[useAssistant] Gemini WS error:", err);
        // Don't setStatus here — onclose runs right after with a code; let
        // the close handler do the classification.
      };

      ws.onclose = (event) => {
        const { code, reason } = event;
        console.warn(`[useAssistant] Gemini WS closed: code=${code} reason="${reason}" model=${model}`);
        isBotSpeakingRef.current = false; setSpeaking(false);
        toolCallPendingRef.current = false;

        // Classify the close code. Source: RFC 6455 + Google Live API forum.
        //   1000          — clean close (we initiated stop)
        //   1006          — abnormal close (network drop / TLS reset / proxy)
        //   1011          — server internal error
        //   1008          — POLICY: model retired, payload rejected, key
        //                    lacks access, tool-call protocol violation
        //   1015          — TLS handshake failed
        //   4xxx (custom) — Google sometimes uses 4xxx ranges; treat as fatal
        const isClean        = code === 1000;
        const isPolicyFatal  = code === 1008 || code === 1015 || (code >= 4000 && code < 5000);
        const isRecoverable  = code === 1006 || code === 1011;

        if (isClean) {
          // We closed it. Just update status quietly.
          setActive(false);
          return;
        }

        if (isPolicyFatal) {
          // Try the next model in our rotation list. The most common cause of
          // 1008 in May 2026 is the dated `…preview-12-2025` tag being retired.
          // We fall through the list once; if every entry returns 1008, give up.
          if (modelIdxRef.current < GEMINI_MODELS.length - 1) {
            modelIdxRef.current += 1;
            console.warn(`[useAssistant] Policy-fatal close (${code}); rotating to model ${GEMINI_MODELS[modelIdxRef.current]}`);
            setStatus("Reconnecting...");
            // Best-effort reconnect on the next model. If reject hasn't fired
            // yet (close came after onopen), surface via setStatus only.
            setTimeout(() => {
              connectToGemini().catch((e) => {
                console.error('[useAssistant] Model rotation failed:', e);
                setStatus("Error: All Gemini Live models unavailable");
                setActive(false);
              });
            }, 250);
            return;
          }
          setStatus(`Error: Live API rejected (${code}). Check API key + model availability.`);
          setActive(false);
          // Reject the connect promise so start() can fail visibly.
          reject(new Error(`Gemini WS closed with policy code ${code}: ${reason}`));
          return;
        }

        if (isRecoverable) {
          // Exponential backoff, capped. 5 attempts ≈ 31 s before giving up.
          if (reconnectAttemptsRef.current < 5) {
            const attempt = reconnectAttemptsRef.current;
            reconnectAttemptsRef.current = attempt + 1;
            const delay = Math.min(1000 * Math.pow(2, attempt), 16000);
            console.warn(`[useAssistant] Recoverable close (${code}); reconnecting in ${delay}ms (attempt ${attempt + 1}/5)`);
            setStatus("Reconnecting...");
            setTimeout(() => {
              connectToGemini().catch((e) => {
                console.error('[useAssistant] Reconnect failed:', e);
                setStatus("Error: Gemini reconnect failed");
                setActive(false);
              });
            }, delay);
            return;
          }
          setStatus("Error: Gemini disconnected after multiple retries");
          setActive(false);
          return;
        }

        // Unknown code — log and surface.
        setStatus(`Gemini disconnected (code: ${code})`);
        setActive(false);
      };
    });
  }, [apiKey, headRef, triggerInterruption, appendBotCaption, finalizeBotCaption, clearBotCaption]);

  const connectToAppServer = useCallback(() => {
    return new Promise((resolve, reject) => {
      const token = localStorage.getItem("authToken") || "mock-token";
      
      // Dynamic protocol detection for Docker/Production HTTPS environments
      const defaultWsProtocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const defaultWsUrl = `${defaultWsProtocol}//${window.location.host}/ws/`;
      
      // NEXT_PUBLIC_WS_URL can override for specific production deployments (e.g., dedicated WS domain)
      const wsBaseUrl = process.env.NEXT_PUBLIC_WS_URL || (window.location.hostname === 'localhost' ? `ws://127.0.0.1:3001` : defaultWsUrl);
      
      const url = `${wsBaseUrl}${wsBaseUrl.includes('?') ? '&' : '?'}token=${encodeURIComponent(token)}`;
      console.log(`[useAssistant] Connecting to App Server: ${url}`);
      
      const ws = new WebSocket(url);
      appWsRef.current = ws;

      ws.onopen = () => resolve();
      ws.onmessage = async (event) => {
        const text = await (event.data instanceof Blob ? event.data.text() : event.data);
        const data = JSON.parse(text);
        if (data.type === "speaker_status") isPrimarySpeakerRef.current = data.is_primary;
        if (data.type === "tool_result") {
          if (onToolResult) onToolResult(data.toolName, data.result);
          if (geminiWsRef.current?.readyState === WebSocket.OPEN) {
            geminiWsRef.current.send(JSON.stringify({
              toolResponse: {
                functionResponses: [{
                  id: data.callId,
                  name: data.toolName,
                  response: { result: data.result }
                }]
              }
            }));
          }
          // Tool round-trip complete — re-open the mic forward path and
          // cancel the watchdog timer.
          toolCallPendingRef.current = false;
          clearTimeout(toolCallWatchdogRef.current);
          toolCallWatchdogRef.current = null;
          setStatus("Ready");
        }
      };
      ws.onerror = (err) => reject(err);
    });
  }, [onToolResult]);

  const startMicrophone = useCallback(async () => {
    if (!audioContextRef.current) audioContextRef.current = new AudioContext({ sampleRate: 16000 });
    if (audioContextRef.current.state === 'suspended') await audioContextRef.current.resume();
    
    try { await audioContextRef.current.audioWorklet.addModule("/audioProcessor.js"); } catch (e) {}
    
    // Strong speaker-isolation constraints. AGC is INTENTIONALLY off: with
    // AGC on, a bystander 2 m away gets re-amplified to "audible" and the
    // amplitude-based proximity gate breaks down. Without AGC, the visitor
    // standing 30–60 cm from the kiosk mic is 12–30 dB louder than anyone
    // else in the room — which is the discriminator we want.
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        sampleRate: 16000,
        channelCount: 1,
        echoCancellation: true,                 // needed: avatar speaker bleed
        noiseSuppression: true,                 // browser's WebRTC denoiser
        autoGainControl: false,                 // OFF: amplitude must reflect proximity
        voiceIsolation: { ideal: true },        // Safari + recent Chrome — graceful no-op elsewhere
      }
    });

    const source = audioContextRef.current.createMediaStreamSource(stream);
    // Cleanup chain — band-pass + compressor — runs BEFORE the worklet so
    // the worklet's RMS / Gemini's transcription both see voice-band-only
    // audio with transient peaks crushed. Wins in two ways: (1) chair /
    // HVAC / footstep noise is heavily attenuated, (2) the worklet's
    // adaptive noise floor stays low so the proximity gate keeps working.
    const { hp, lp, cmp } = createSpeechCleanupChain(audioContextRef.current);
    const workletNode = new AudioWorkletNode(audioContextRef.current, "audio-processor");
    workletNodeRef.current = workletNode;

    const newAnalyser = audioContextRef.current.createAnalyser();
    newAnalyser.fftSize = 256;
    setAnalyser(newAnalyser);

    // rAF-paced volume publisher: copies volumeRef into React state at the
    // display refresh rate (max 60 Hz) instead of the worklet's ~333 Hz.
    // Removes the per-quantum re-render storm that was jittering the caption.
    const volumePump = () => {
      setVolume(volumeRef.current);
      volumeRafRef.current = requestAnimationFrame(volumePump);
    };
    volumeRafRef.current = requestAnimationFrame(volumePump);

    workletNode.port.onmessage = (event) => {
      const msg = event.data;
      if (msg.type === "volume") {
        // Refs only — no setState. The rAF pump above publishes at 60 Hz.
        volumeRef.current = msg.volume;
        return;
      }
      if (msg.type === "audio") {
        // Worklet sends a transferable ArrayBuffer of cleaned, band-passed,
        // compressed Int16 PCM. We forward continuously to Gemini and let
        // its server-side VAD handle turn detection — the documented
        // recommendation in the Live API capabilities guide.
        //
        // Local gates we still apply:
        //   • WS open                — obvious
        //   • isPrimarySpeakerRef    — multi-kiosk coordination
        //   • !isBotSpeakingRef      — don't echo the avatar's own voice back
        //   • !toolCallPendingRef    — pause during tool round-trips
        //                              (documented WS-1008 trigger)
        const pcmArrayBuffer = msg.pcm;

        if (geminiWsRef.current?.readyState === WebSocket.OPEN
            && isPrimarySpeakerRef.current
            && !isBotSpeakingRef.current
            && !toolCallPendingRef.current) {
          // Schema (May 2026 v1beta): `realtimeInput.audio` is a singular
          // object. `realtimeInput.mediaChunks[]` is deprecated and the
          // server closes WS with 1007 if we keep using it.
          const base64PCM = arrayBufferToBase64(pcmArrayBuffer);
          geminiWsRef.current.send(JSON.stringify({
            realtimeInput: { audio: { data: base64PCM, mimeType: "audio/pcm;rate=16000" } }
          }));
          // Reuse the same base64 for the relay so we don't encode twice.
          if (appWsRef.current?.readyState === WebSocket.OPEN) {
            appWsRef.current.send(JSON.stringify({
              type: "audio", audio: base64PCM,
              mimeType: "audio/pcm;rate=16000", sessionId: sessionIdRef.current
            }));
          }
        }
      }
    };
    // source -> highpass -> lowpass -> compressor -> worklet
    source.connect(hp);
    hp.connect(lp);
    lp.connect(cmp);
    cmp.connect(workletNode);
    workletNode.connect(audioContextRef.current.destination);

    // (Client-side VAD removed — Gemini Live's server-side VAD handles
    // turn detection; the cleanup chain above keeps the audio clean.)
  }, []);

  const start = useCallback(async () => {
    // Hard idempotency: ignore the second tap while we're already connecting
    // OR already live. This is what was previously letting the kiosk open
    // two WebSockets and double-fire every transcription delta.
    if (isStartingRef.current || active || geminiWsRef.current) {
      console.log("[useAssistant] start() ignored — already starting/active");
      return;
    }
    isStartingRef.current = true;
    setConnecting(true);
    try {
      setStatus("Connecting...");
      clearBotCaption();

      if (headRef.current && headRef.current.audioCtx && headRef.current.audioCtx.state === 'suspended') {
        await headRef.current.audioCtx.resume();
      }

      await Promise.all([connectToGemini(), connectToAppServer()]);
      await startMicrophone();
    } catch (err) {
      console.error("[useAssistant] Start failed:", err);
      setStatus("Error: " + (err.message || "Connection failed"));
      stop();
    } finally {
      isStartingRef.current = false;
      setConnecting(false);
    }
  }, [connectToGemini, connectToAppServer, startMicrophone, stop, headRef, active, clearBotCaption]);

  const AudioProcessor_base64ToUint8Array = (base64) => {
    const binaryString = window.atob(base64);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
    return bytes;
  };

  return {
    start,
    stop,
    status,
    caption,                 // streaming bot subtitle (string, may be "")
    userUtterance,           // streaming user speech (for intent detection)
    volume,
    speaking,                // true while Priya's TTS audio is streaming
    active,
    connecting,              // true between user tap and first audio packet
    sessionId: sessionIdRef.current,
    analyser,
  };
}

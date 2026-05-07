# Voice Pipeline

End-to-end view of how a visitor's spoken word becomes a tool result and a spoken reply.

## Two parallel WebSockets

The browser opens two WebSockets — one to Google, one to us:

```
                    ┌─────────────────────────────────────────┐
                    │ Browser                                 │
                    │ ┌─────────────────────────────────────┐ │
                    │ │ AudioWorklet → 40 ms PCM chunks     │ │
                    │ └────┬────────────────────┬───────────┘ │
                    └──────┼────────────────────┼─────────────┘
                           ▼                    ▼
                  ┌────────────────┐   ┌──────────────────┐
                  │ Gemini Live    │   │ Our voiceServer  │
                  │ wss://generat… │   │ ws://kiosk:3001  │
                  │ /BidiGenerate  │   │ /ws/?token=…     │
                  └────────────────┘   └──────────────────┘
                  Direct, low-latency  Tool-call relay only
                  (audio + tool_call)  (no audio after capture)
```

- **Mic audio** flows directly to Gemini Live. Our backend never sees the raw audio.
- **Tool calls** issued by Gemini are forwarded by the browser to our `voiceServer.cjs` over the second WS as `{type:"tool_call", toolName, params, callId}`.
- **Tool results** flow back from our server to the browser as `{type:"tool_result",...}`. The browser then forwards the result to Gemini as a `toolResponse` so the model can keep talking.

## Mic capture

`public/audioProcessor.js` is the AudioWorklet. It reads 16 kHz mono PCM from the mic, aggregates **640 samples = 40 ms** chunks, and posts them to the main thread as transferable `ArrayBuffer` (zero-copy).

`lib/hooks/useAssistant.js` consumes the chunks, base64-encodes them, and sends to Gemini Live as:
```json
{ "realtimeInput": { "audio": { "data": "<base64>", "mimeType": "audio/pcm;rate=16000" } } }
```

## Gating rules (mic → Gemini)

The forward path is gated by several refs:

| Ref | Reason |
|---|---|
| `geminiWsRef.readyState === OPEN` | obvious |
| `isPrimarySpeakerRef.current` | multi-kiosk coordination signal from the backend |
| `!isBotSpeakingRef.current` | don't echo Priya's voice back into the model |
| `!toolCallPendingRef.current` | pause during tool round-trip ([07-research-decisions.md → tool-call gating](07-research-decisions.md#tool-call-gating)) |

Watchdog timers self-heal stuck states:
- `toolCallPendingRef` clears after 5 s if backend doesn't respond.
- `isBotSpeakingRef` clears after 15 s if Gemini drops a `turnComplete` event.

## Captions

Gemini emits incremental `outputTranscription.text` deltas. The hook concatenates them into a buffer and renders via `CaptionStream`. Hard rule: **never use `parts[].text`** for captions — that path can leak tool-call params + internal model text. Only `outputTranscription` is safe.

## Avatar lipsync

`lib/talkinghead/talkinghead.mjs` is the vendored 3D avatar. Audio chunks from Gemini's `modelTurn.parts[].inlineData` (audio/...) are decoded and fed to `headRef.current.streamAudio({ audio })` for lipsync. **Do not modify this module** — it's vendored from the original repo and is expected to stay byte-identical.

## System prompt

The full prompt for Priya lives in `lib/hooks/useAssistant.js` inside `setupMessage.setup.systemInstruction.parts[0].text`. It defines:
- Identity, tone, voice
- Strict 6-step flow (resident → name → mobile → purpose → recap → photo)
- Hard rule on no-backtracking
- Photo announcement + closing line (exact strings)
- IST time-of-day greeting hint

The IST greeting is computed fresh each session via `istDayPart()` so an idle kiosk that boots in the morning still greets afternoon visitors correctly.

## Tools (`tool_call`s)

| Tool | Purpose |
|---|---|
| `find_member` | Search Fuse.js index by name; returns single match, multiple matches, or empty |
| `update_visitor_info` | Persist a single field — visitor_name / visitor_mobile / purpose / resident_name |
| `register_visitor` | Final commit — triggers photo capture client-side, uploads to upstream, sends FCM |

Tools live in `lib/server/domain/tools/handlers/*.cjs`. Registry + executor in `lib/server/domain/tools/{registry,executor}.cjs`.

## Closing flow

After `register_visitor` returns success, two parallel paths converge on `endSession()` in `KioskApp.jsx`:
1. **Photo flow** — image upload + DB writes + FCM. Sets `photoFlowDoneRef.current = true` when all four awaits land.
2. **Closing-phrase watcher** — sees "wait in the lobby" / "notifying your host" in the caption stream. Schedules a 15 s fail-safe in case the photo flow gets stuck.

The first to call `endSession()` wins. `endSession()` polls for `photoFlowDoneRef` (max 15 s grace), then shows the lobby splash with its visible 5 s countdown, then `assistant.stop()` + `window.location.reload()`.

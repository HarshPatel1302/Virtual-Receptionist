# 09 — Context for AI agents & maintainers

> *The single most valuable page in this folder if you are an AI coding
> agent or a future maintainer. Read it before opening a PR.*

**Type:** Explanation · **Audience:** AI agents, future maintainers

This document records the **why** behind decisions that look strange in
the code, and the **boundaries** that were drawn deliberately. If you
ever feel an urge to "clean up" something below, read the matching
section first — it will probably explain why the apparent mess is
intentional.

---

## Quick rules of thumb

1. **Never modify** `frontend/src/components/Avatar.jsx`,
   `Waveform.jsx`, or anything inside `frontend/src/talkinghead/`.
   These are vendored, working, and intentionally untouched by the
   redesign.
2. **Never put network calls in screen components.** Use
   `frontend/src/api/*` wrappers.
3. **Never put React state in `state/kioskMachine.js`.** It is a pure
   reducer.
4. **Never reintroduce** the slide-up animation on `.action-dock`. Use
   the cross-fade.
5. **Never use `-webkit-line-clamp` in `CaptionStream`.** It adds a
   horizontal "…" mid-word. Keep the inner-div + `max-height` approach.
6. **Never include `"TEXT"`** in Gemini's `responseModalities`. Captions
   come from `outputTranscription`, not `parts[].text`.
7. **Never read `unit_id` aloud or surface it in the UI.** The system
   prompt forbids it, and the Resolution.jsx `meta()` helper drops it.
   Display tower / building only.
8. **Never bypass `start()`'s idempotency guard.** Two WebSockets to
   Gemini = duplicated captions. The guard exists for a reason.

When in doubt, the source of truth is the code, but the **intent** is
this document.

---

## The redesign in one paragraph

This project went through a full UI/UX redesign aimed at a **premium IT
park kiosk** experience. The redesign:

- Anchors aesthetics on **Claude (warmth)**, **Linear (precision /
  micro-typography)**, and **Stripe (soft display gradients)**. Secondary
  cues from Apple, Notion, Vercel, Airbnb, Mintlify.
- **Streamlined the visitor flow** to a single voice-first path:
  Idle → Live conversation → done. All the side-paths (delivery, cab,
  QR, OTP, group, language picker, consent sheet, keyboard fallback)
  are kept in code as **dormant** screens for future re-enablement.
- **Preserved** the existing 3D avatar, the universal background image
  (`/public/New_bg.png`), and the `<Waveform>` audio visualiser. They
  predate the redesign and were intentionally not touched.
- Replaced every visual built on cyan glow / glass-morphism / ALL-CAPS
  popups with the new design tokens (warm cream / terracotta / Tiempos
  + Inter typography).

The new structure is documented at length in [04 — Frontend](./04-frontend.md)
and [02 — Architecture](./02-architecture.md).

---

## Intentional dead code

Several components and FSM states exist in the codebase but are
**unreachable** in the current visitor flow. They are kept on purpose.

| Component / state | Why it stays |
|---|---|
| `ApproachWake` | Future "wake on approach" sensor flow. The state machine still has the transition. |
| `LanguagePicker` + `LANGUAGES` array | Multi-language support is on the roadmap. English-only was a product decision for the first deployment. |
| `ConsentSheet` + `CONSENT` state | Some buildings will require explicit DPDP consent. Today the kiosk uses **implicit consent** (`consentVersion: 'implicit'`). |
| `ModeGrid`, `QrScanScreen`, `DeliveryScreen`, `CabScreen` | Visitor mode is the only one wired today; the other modes will return when business validates them. |
| `KeyboardFallback`, `TouchKeyboard` | Voice-only is the current target. Touch fallback may return for accessibility. |
| `ProgressiveField`, `OtpVerify`, `GroupStepper` | Today the bot collects these via voice. Touch fallback again. |
| `BiometricFrame` (FSM state, not the component) | The component **is** used as an overlay during photo capture, but the `BIOMETRIC` state itself is never entered — `isCapturing` drives the overlay instead. |
| `ConfirmResident` | Removed from the flow. Bot confirms verbally; the `Visiting: …` tag is the visual confirmation. |
| `NotificationSending`, `AwaitingApproval`, `AccessGranted`, `PoliteExit`, `QrPassCard` | The end-of-visit sequence is currently handled inside `handleRegistration` without entering these states. They are wired up in the FSM for future flow expansion (host approval, QR pass card etc.). |

> **Don't delete these.** The codebase deliberately models the **full**
> kiosk lifecycle, even when the current visitor-only path uses a
> subset. Deleting them and then re-adding them later will cost more
> than leaving them.

---

## The "missing transitions" gap

`App.jsx`'s `handleRegistration` dispatches `CAPTURE_OK`, then
`NOTIFY_DONE`, then `APPROVED`. But:

- `CAPTURE_OK` is only meaningful in `STATES.BIOMETRIC`.
- `NOTIFY_DONE` only in `STATES.NOTIFY`.
- `APPROVED` only in `STATES.AWAITING`.

In the current flow, the FSM is in `STATES.LIVE` when registration
fires, so **these dispatches are no-ops**. The visible flow still works
because the camera overlay is driven by `isCapturing` (a separate React
state) and the post-registration reset is driven by `dispatch({ type:
'RESET' })`.

This is a **known gap**, not a bug. Closing it requires either:

- Driving the FSM through `BIOMETRIC → NOTIFY → AWAITING → GRANTED`
  during registration, **or**
- Removing the unreachable dispatches from `handleRegistration`.

We chose the first option as the "future correct" but the second as the
"current acceptable" because the visitor-visible behaviour is fine and
the FSM machinery for those states isn't fully connected yet (no host
approval round-trip in code today).

If you are an AI agent asked to "wire BIOMETRIC end-to-end", that is a
real piece of work — make sure you read `App.jsx → handleRegistration`
and `Capture.jsx`, then plan the camera overlay → FSM driving carefully.

---

## Why the audio path is direct to Google

Latency. Going browser → backend → Gemini → backend → browser adds two
network hops to every utterance. The user-perceived response time is
dominated by network round-trips, so we chose to ship a Gemini API key
into the browser and let it talk to Google directly.

This means the API key in `frontend/.env` is **public**. Treat it like a
public key:

- Scope it to the Generative Language API only.
- Rate-limit at the Google project level.
- Rotate it on a schedule.
- Never use it for anything other than `BidiGenerateContent`.

If your security posture cannot accept a public key, you will need to
build a backend WebSocket proxy. That is **not** in the codebase today,
and it will introduce ~80–200 ms of additional latency per turn.

---

## Why the caption moved out of `AvatarStage`

Before the redesign, captions were rendered as `captionSlot` inside
`AvatarStage`. That broke in two ways:

1. **Layout-half clipping.** In landscape the `.stage` element only
   takes the left half (the dock takes the right half). The caption
   inherited that half-width and got truncated.
2. **Positioning ambiguity.** `position: absolute` inside `.stage`
   anchored the caption to a non-viewport-sized parent in some kiosk
   layouts.

The fix: render `<CaptionStream>` as a **sibling** at the shell level
and use `position: fixed` so its bounds are always the full viewport,
independent of layout. The 10 px gutter convention is enforced via
`left: 10px; right: 10px`.

If you "tidy up" by moving the caption back inside `AvatarStage`, you
will reintroduce both bugs.

---

## Why the bot says "Tower B" instead of "Unit 148"

Product spec. Premium IT-park visitors don't need (and shouldn't hear)
internal flat numbers — that's housekeeping detail. Tower / building is
the right level of disambiguation.

Two enforcement layers:

1. **System prompt** explicitly forbids reading unit numbers / member
   IDs / internal codes aloud. See
   [05 — Voice & AI](./05-voice-and-ai.md#the-system-prompt).
2. **Resolution.jsx `meta()` helper** drops `unit_id` from any UI
   string and falls back to tower / building / nothing.

If you are tempted to add `unit_id` "for clarity", don't. Use the
disambiguation flow's "Option N" labels instead. The numbered format
exists so visitors can pick by ordinal even when names collide.

---

## Why disambiguation reads the visitor's speech

Two candidates with identical names ("Tanaji" × 2) cannot be told apart
by the bot's tool call. `update_visitor_info({ resident_name: "Tanaji" })`
is ambiguous on its face.

The trick: read **the visitor's own speech** (Gemini's
`inputTranscription`) and detect ordinal phrases ("second", "option 2",
"two", "the second one"). When the visitor says "second one", we
record `ordinalPickRef.current = candidates[1]` ahead of the bot's
tool call. By the time `update_visitor_info` fires, the right candidate
is already known.

The detection function (`detectOrdinalIndex`) is **latest-wins** — if
the visitor self-corrects ("first… no, second"), the later ordinal
wins. The 140-char trailing window keeps stale ordinals from earlier
turns from leaking in.

If you replace this with a "let the bot tell us which candidate" flow,
you will hit the identical-name failure case again. Keep both layers
(speech-based + tool-result-based) in priority 1 → 2 → 3 order.

---

## Why we don't enable `"TEXT"` modality

`responseModalities: ["AUDIO", "TEXT"]` makes Gemini emit two parallel
streams. The text stream often contains internal thoughts, tool-call
JSON, or partial sentences and is **not** suitable as a caption
source. We use only `"AUDIO"` and rely on `outputTranscription`
(transcription of the model's actual spoken audio) for captions.

If you switch to `"TEXT"`, the caption pipeline will pick up tool-call
strings and the visitor will see things like `{ "visitor_name":` in the
subtitles.

---

## Why `start()` is idempotent

The redesign deliberately has a single tap (`Tap to begin`) that both
transitions the state machine **and** starts the assistant. Without an
idempotency guard, anything that triggered `start()` again — a fast
double-tap, a re-render that ran an effect twice, React StrictMode in
dev, you name it — would open a second WebSocket to Gemini.

The visible result was duplicated captions ("you with your visitor you
with your visitor…") because each transcription delta fired twice.

Guards in place:

- `isStartingRef` — covers the "user double-taps before connect
  finishes" race.
- Check `active` and `geminiWsRef.current` — covers the "already
  connected, just re-rendered" race.
- Belt-and-braces: `appendBotCaption` does suffix/prefix overlap dedup
  so even if a duplicate slips through, the caption still reads
  cleanly.

---

## Why the dock cross-fades instead of slides up

`kioskSlideUp` was the original dock animation. Every screen renders
its **own** `<ActionDock>`, so on every state transition the new dock
mounts as a fresh DOM node and the slide-up animation plays again.

That's a stutter. Especially noticeable on the `Idle → Live` transition
where the heavy `getUserMedia` + AudioWorklet boot was happening at the
same time.

`dockFadeIn` (180 ms, opacity only) is the replacement. It's cheap,
GPU-friendly, and looks deliberate rather than janky. Don't put the
slide-up back.

---

## Why the assistant `start()` is wrapped in `requestAnimationFrame`

`getUserMedia` and `AudioContext.audioWorklet.addModule` are heavy
synchronous calls that block the main thread for ~150–300 ms. If they
run during the same React render cycle as the screen transition, the
transition stutters.

Two `requestAnimationFrame` wrappers in `App.jsx → startConversation`
defer `assistant.start()` until **after** the screen has painted. The
visitor sees the dock fade in to "Connecting…" instantly; only then
does the mic boot start.

If you remove the rAF, the symptom is "tap Begin → 200 ms freeze →
state catches up". With the rAF, "tap Begin → smooth fade → Connecting
→ Listening".

---

## Why "Confirm" was removed from the flow

The bot already verbally confirms ("Got it. So you're here to visit
Tanaji from Tower B."). Adding a UI confirmation card on top of that
is a redundant click that delays the next question. The dock's
`Visiting: <Name>` tag is the visual confirmation.

The `ConfirmResident` component is kept in code in case a future build
wants explicit on-screen confirmation (e.g. for VIP residents). Today
the FSM transitions LIVE → DISAMBIG → LIVE (skipping CONFIRM), and
LIVE → LIVE (instead of LIVE → CONFIRM) on a single match.

---

## Why the system prompt is so prescriptive

Premium kiosk + voice AI is an unforgiving combo. A few examples we hit
in early testing:

- The bot tried to schedule meetings.
- The bot apologised excessively when it couldn't find a name.
- The bot read out unit numbers when reciting a candidate.
- The bot changed languages mid-conversation when the visitor sneezed.

Each of these is a one-line addition in the system prompt. The
prescriptive style is a feature, not over-engineering.

If you simplify the prompt for "naturalness", expect the visitor flow
to drift. Test against the full happy path before merging.

---

## Why the design system uses CSS variables, not a CSS-in-JS solution

The kiosk runs on a single deployment target. Hot-swappable themes
need no runtime JS — `data-theme="day|night"` on `<html>` flips every
surface variable atomically. A component never needs to import a theme
object; it just reads `var(--bg-base)`.

We chose this over CSS-in-JS to:

- Keep the bundle smaller (no styled-components / emotion runtime).
- Allow DevTools-driven theme previews (just edit the data-attr).
- Keep CSS auditable by non-React designers.

The design system layer is therefore "old-school" by 2026 standards.
It's also tiny, fast, and maintainable.

---

## How to extend safely

If you are adding a new feature:

1. **Decide which layer it belongs to.** Pure logic → domain. State
   transitions → kioskMachine. Side effects → infrastructure or api/.
   Visual → UI primitives. Composition → screens.
2. **Read the surrounding files** in that layer. Match the existing
   style.
3. **Don't introduce a new global** (provider / context) without
   reason. The `KioskThemeProvider` already covers theme + a11y.
4. **Don't bake new colours / sizes / timings into components.** Add
   a token first.
5. **Don't break the "visitor-only flow" assumption** without explicit
   product approval. If you re-enable a side-path (delivery, cab,
   keyboard), do it as an opt-in with clear visibility.

Open a small PR per feature. The codebase is intentionally easy to
review one layer at a time.

---

## Recent commits worth knowing about

- `b652b0d feat(frontend): premium kiosk UI redesign + voice-first
  disambiguation` — the bulk of the redesign.
- `517162d fix(caption): full-bleed subtitle plate, no horizontal
  ellipsis` — the caption fixes described above.

If your task touches the caption, the disambiguation flow, the dock
animation, or the assistant start sequence, your reading list is:

1. This file (you are here).
2. The relevant section of [04 — Frontend](./04-frontend.md) or
   [05 — Voice & AI](./05-voice-and-ai.md).
3. The git log for those two commits.

That is the short path to "I understand why this code is the way it
is" before you start changing it.

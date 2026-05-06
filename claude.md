# Claude (and agent) workspace context

Quick orientation for **Claude**, **Composer**, Cursor agents, or any automated
coding assistant working in this repository.

Full documentation lives in **`docs/`** ([index](./docs/README.md)). Treat
[`docs/09-context-for-agents.md`](./docs/09-context-for-agents.md) as the
canonical “do not regress this” briefing — **read it before sizeable changes**.

---

## What this repo is

**CyberOne Virtual Receptionist** — voice-first kiosk React app + Node backend.
Visitors talk to an on-screen avatar (**Priya**); **Gemini Live** streams
speech; the browser talks to Gemini **directly** for latency and relays **tool
calls** to the local WebSocket server (`:3001`). Resident search is **Fuse.js +
Double Metaphone** over `member_details.json` (cached in Redis).

---

## Read first (priority order)

1. [`docs/09-context-for-agents.md`](./docs/09-context-for-agents.md) — rules,
   intentional dead code, caption / disambiguation / assistant gotchas
2. [`docs/02-architecture.md`](./docs/02-architecture.md) — data flow, layers
3. [`docs/05-voice-and-ai.md`](./docs/05-voice-and-ai.md) — `useAssistant.js`,
   system prompt, tools
4. [`docs/04-frontend.md`](./docs/04-frontend.md) or
   [`docs/06-backend.md`](./docs/06-backend.md) — depending on your task

---

## Key files (edit here, not elsewhere)

| Area | File(s) |
|------|---------|
| UI orchestration | `frontend/src/App.jsx` |
| Voice + Gemini + captions | `frontend/src/features/assistant/useAssistant.js` |
| Kiosk state machine | `frontend/src/state/kioskMachine.js` |
| Design tokens | `frontend/src/design/tokens.css`, `theme.jsx` |
| Shell / dock / caption CSS | `frontend/src/components/shell/shell.css` |
| Screen components | `frontend/src/components/screens/*.jsx` |
| Tool schemas + handlers | `backend/src/domain/tools/` |
| HTTP + wiring | `backend/src/app.js`, `backend/src/http/` |
| WebSocket relay | `backend/src/ws/voiceServer.js` |
| Process entry | `server.js` (repo root) |

**Do not modify** unless explicitly asked:

- `frontend/src/components/Avatar.jsx`
- `frontend/src/components/Waveform.jsx`
- `frontend/src/talkinghead/**`

---

## Hard rules (short list)

1. Avatar / Waveform / `talkinghead/` — hands off.
2. `kioskMachine.js` stays a **pure reducer** — no hooks, no I/O.
3. Network calls go through **`frontend/src/api/`**, not screen components.
4. Captions use **`outputTranscription`** only; never rely on model `parts[].text`
   for subtitles; avoid `responseModalities: ["TEXT"]` with captions.
5. **`useAssistant.start()`** must remain **idempotent** (no double Gemini WS).
6. **`.action-dock`** animation: **fade-in**, not slide-up (re-mount causes stutter).
7. **`CaptionStream`**: no `-webkit-line-clamp` on the subtitle text layer; use the
   inner `.caption-line__text` + `max-height` for exactly two lines.
8. Do not surface **`unit_id`** in UI or prompt the bot to read flat numbers aloud;
   use tower/building + “Option one / two” phrasing.

---

## Commands

```bash
# Install (root + frontend)
npm run install:all

# Backend + WS — from repo root
node server.js

# Frontend dev (separate terminal) — http://localhost:5173
npm run dev --prefix frontend

# Production-style single process (builds UI then serves :3000)
npm run build
npm start

# Backend tests
npm test
```

Environment: copy `.env.example` → `.env` and `frontend/.env.example` →
`frontend/.env`. See [`docs/07-deployment.md`](./docs/07-deployment.md).

---

## Product shape (current)

- **English-only**, **visitor (“I’m visiting someone”) flow** wired in UI;
  other modes (QR, delivery, cab, consent, keyboard) largely exist but are
  **dormant** — do not delete without reading `docs/09-context-for-agents.md`.
- **Disambiguation** uses visitor **`inputTranscription`** ordinals (“second”,
  “option 2”) — identical names need this; rely on [`App.jsx`] `ordinalPickRef`
  + [`useAssistant`] `userUtterance`.

---

## If something contradicts `claude.md`

**Code wins** until the docs are updated. When you fix a divergence, update both
[`docs/09-context-for-agents.md`](./docs/09-context-for-agents.md) and this file
so the next agent inherits the truth.

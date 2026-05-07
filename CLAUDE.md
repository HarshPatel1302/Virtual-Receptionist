# Agent context (Claude / Composer / Cursor)

Brief orientation for any automated coding agent working in this repo. Full docs are in [`docs/`](./docs/README.md).

## What this is

Single Next.js 16 app for the CyberOne lobby kiosk. UI, all HTTP routes, and the voice WebSocket relay run in one Node process via a custom `server.js`. There is no separate frontend / backend split.

## Read first (priority order)

1. [`docs/01-architecture.md`](./docs/01-architecture.md) — request flow, file layout, key invariants
2. [`docs/07-research-decisions.md`](./docs/07-research-decisions.md) — every architectural decision + the research behind it
3. [`docs/04-voice-pipeline.md`](./docs/04-voice-pipeline.md) — Gemini Live + audio worklet + tool relay
4. [`docs/06-logging.md`](./docs/06-logging.md) — structured NDJSON logging schema
5. Any task-specific doc under [`docs/`](./docs/README.md)

## Hard rules

1. **`lib/talkinghead/`, `components/Avatar.jsx`, `components/Waveform.jsx` — DO NOT modify.** Vendored from the original repo; expected to stay byte-identical.
2. **`lib/state/kioskMachine.js` stays a pure reducer** — no hooks, no I/O. Side effects belong in `KioskApp.jsx` or `useAssistant.js`.
3. **Network calls go through `lib/api/`**, not screen components.
4. **Captions use `outputTranscription` only** — never rely on model `parts[].text` for subtitles.
5. **`useAssistant.start()` must remain idempotent** — guarded by `isStartingRef`.
6. **Photo announcement, then tool call.** Per the system prompt's `PHOTO CAPTURE` step, Priya says the announcement line BEFORE calling `register_visitor`. The tool result triggers client-side photo capture.
7. **Single match auto-resolves** in `find_member` results — by design. Single confirmation at Step 5 (the concierge recap). Do not re-add per-step "is that right?" prompts. See [`docs/07-research-decisions.md → resident resolution`](./docs/07-research-decisions.md#resident-resolution).
8. **Do not surface `unit_id`** in UI or prompt the bot to read flat numbers aloud — use tower/building + "Option one / two" phrasing.
9. **`NEXT_PUBLIC_GEMINI_API_KEY` is intentionally in the browser bundle.** Mitigation is Google-side HTTP-referrer restriction. Do not "fix" this by moving the WS server-side without weighing the +50–150 ms latency cost first.

## Hard-rule flow (Priya, Step 1 → 6)

The system prompt (`lib/hooks/useAssistant.js → setupMessage.setup.systemInstruction`) defines a strict 6-step flow. Steps must run in order; `update_visitor_info` makes a field final until the Step 5 recap:

```
1. Resident       → find_member → update_visitor_info(resident_name)
2. Visitor name   → update_visitor_info(visitor_name)
3. Mobile (10d)   → update_visitor_info(visitor_mobile)
4. Purpose        → update_visitor_info(purpose)
5. Concierge recap (only confirmation point)
6. Photo announcement → register_visitor → camera + 3-2-1 → uploads → splash → reload
```

`HARD RULE — NO BACKTRACKING` enforces no re-asking, no second `find_member` for the same person, and no re-questioning after `register_visitor` is called.

## Commands

```bash
npm install               # one-time
npm run dev               # dev (Turbopack HMR) — http://localhost:3000 + WS on :3001
npm run build             # production build
npm start                 # production run (NODE_ENV=production node server.js)
npm run lint
```

Quick checks:
```bash
curl -s http://localhost:3000/health    # totalMembers > 0
nc -z 127.0.0.1 3001 && echo "WS up"
```

Environment: copy `.env.local.example` → `.env.local` for dev, `.env.production.example` → `.env.production` for prod.

## When code conflicts with this file

**Code wins** until `CLAUDE.md` and the relevant `docs/*.md` are updated. When you fix a divergence, update both so the next agent inherits the truth.

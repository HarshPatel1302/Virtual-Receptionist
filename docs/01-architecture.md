# Architecture

## What this app is

A voice-first virtual receptionist — visitors walk up to a kiosk in the CyberOne IT-park lobby, talk to an on-screen avatar (Priya), and get checked in to visit a resident. The kiosk handles resident lookup, visitor name + mobile + purpose capture, photo capture, and notification of the host.

## Single Next.js 16 application

Everything is one Next.js process:

```
┌────────────────────────────────────────────────────────────────────────┐
│  Browser (kiosk Chromium)                                              │
│  ┌──────────────┐    ┌──────────────────┐    ┌───────────────────┐    │
│  │ React UI     │    │ AudioWorklet     │    │ TalkingHead       │    │
│  │ (Next.js     │    │ (mic capture →   │    │ avatar (lipsync)  │    │
│  │  client)     │    │  16kHz PCM)      │    │                   │    │
│  └──────┬───────┘    └────────┬─────────┘    └────────┬──────────┘    │
│         │                     │                       │                │
└─────────┼─────────────────────┼───────────────────────┼────────────────┘
          │ HTTPS               │ WSS direct            │ WSS to /ws/
          │ (page + API)        │ (Gemini Live)         │ (tool relay)
          ▼                     ▼                       ▼
┌──────────────────────────────────────────────────────────────────────────┐
│  Single Node.js process — `node server.js`                              │
│  ┌────────────────────────────────────────────────────────────────────┐ │
│  │ Next.js 16 (Turbopack, App Router)                                 │ │
│  │   • Static page assets at /                                        │ │
│  │   • Route Handlers under app/api/* — every HTTP endpoint           │ │
│  │ ──────────────────────────────────────────────────────────────────│ │
│  │ ws server (lib/server/voiceServer.cjs) bound to WS_PORT (3001)     │ │
│  │   • Verifies JWT, decodes Opus, runs tool calls                    │ │
│  └────────────────────────────────────────────────────────────────────┘ │
└─────────┬────────────────────────────────────────────────────────────────┘
          │
          ▼
┌──────────────────────────┐    ┌─────────────────────────┐    ┌─────────────────┐
│ Redis                    │    │ Society backend (auth)  │    │ Gate backend    │
│  • session store         │    │  societybackend.cubeone │    │  stggateapi.    │
│  • member roster cache   │    │  proxied at /auth-api/* │    │  cubeone        │
│  • visitor-log set       │    │                         │    │  proxied at     │
└──────────────────────────┘    └─────────────────────────┘    │  /visitor-api/* │
                                                                └─────────────────┘
```

Two TCP ports are bound:

| Port | Role |
|---|---|
| `3000` (default) | HTTP — serves the Next.js app: page UI + every Route Handler under `app/api/*` |
| `3001` (default) | WebSocket — `lib/server/voiceServer.cjs` for the kiosk's tool / transcript relay |

Browser-to-Gemini-Live opens its own WebSocket directly to Google (`wss://generativelanguage.googleapis.com/...`) — that traffic does **not** transit our backend. See [04-voice-pipeline.md](04-voice-pipeline.md).

## File layout

```
.
├── app/                      Next.js App Router
│   ├── layout.jsx            root HTML shell
│   ├── page.jsx              client-only entry, dynamic import w/ ssr:false
│   ├── error.jsx             global error boundary, auto-reload after 5 s
│   ├── globals.css, app.css  design tokens + page styles
│   └── api/                  17 Route Handlers (one folder per endpoint)
├── components/               all client React components ('use client')
│   ├── KioskApp.jsx          state machine + flow orchestration
│   ├── shell/                KioskShell, AvatarStage, ActionDock, …
│   ├── screens/              IdleAttract, Conversation, Resolution, Capture, …
│   ├── features/auth/        Login.jsx
│   ├── ui/                   Button, Choice, OtpInput, …
│   └── Avatar.jsx, Waveform.jsx
├── lib/
│   ├── api/                  browser → server fetch helpers
│   ├── design/               tokens.css, theme.jsx, icons.js
│   ├── hooks/useAssistant.js Gemini Live + audio worklet + tool relay
│   ├── state/kioskMachine.js finite-state controller (pure reducer)
│   ├── server/               server-only modules
│   │   ├── env.cjs           JWT_SECRET, ACCEPT_OPAQUE_TOKENS, ALLOWED_ORIGINS
│   │   ├── logger.js         pino instance (NDJSON in prod, pretty in dev)
│   │   ├── withLogging.js    HOF — full request/response logging w/ reqId
│   │   ├── validate.js       zod-based request body validation helper
│   │   ├── auth.js           JWT verify (requireAuth helper)
│   │   ├── proxy.js          /api/auth-api/* + /api/visitor-api/* helper
│   │   ├── uploads.js        multipart → public/uploads/
│   │   ├── state.js          Redis + member registry + log store singleton
│   │   ├── voiceServer.cjs   the kiosk WS relay (port 3001)
│   │   ├── domain/           tool registry, find_member, register_visitor,
│   │   │                     update_visitor_info, chat helpers
│   │   └── infrastructure/   sessionStore, visitorLogStore, memberRegistry,
│   │                         serviceAuth, uploads (multer legacy)
│   └── talkinghead/          vendored — DO NOT MODIFY
├── public/                   static assets — avatars, fonts, audio worklets
│   ├── audioProcessor.js     mic AudioWorklet (16kHz PCM aggregator)
│   ├── input-processor-worklet.js
│   ├── avatars/, animations/, poses/, fonts/, audio/, views/, images/
│   └── uploads/              ← visitor photos written here at runtime
├── data/                     committed seed data
│   └── member_details.json   resident roster (loaded into Redis at boot)
├── docs/                     this directory
├── scripts/
│   └── migrate_env_to_next.sh (legacy env-migration helper, kept for reference)
├── server.js                 custom server (Next.js + ws)
├── next.config.js            rewrites + security headers + Turbopack alias
├── jsconfig.json             @/* path aliases
├── package.json
├── Dockerfile                production container
├── docker-compose.yml        local stack (server + Redis)
└── .env.local                runtime env (DO NOT COMMIT — `.env.local.example`
                              and `.env.production.example` are templates)
```

## Request flow examples

### A) Visitor opens the kiosk
1. Browser GET `/` → Next.js serves the static SSR page shell.
2. Page hydrates → `app/page.jsx` dynamically imports `components/KioskApp.jsx` with `ssr: false` (the kiosk needs `localStorage` / `MediaStream` / `AudioContext` which don't exist in Node).
3. KioskApp initialises the `kioskMachine` reducer, mounts the `IdleAttract` screen.
4. Tap "I'm visiting someone" → `useAssistant.start()` opens **two** WebSockets:
   - One to **`wss://generativelanguage.googleapis.com/...`** (Gemini Live, direct).
   - One to **`ws://<kiosk>:3001/ws/?token=<JWT>`** (our tool relay).

### B) Visitor says "I'm here to see Tanaji"
1. Audio frames stream over the Gemini WS.
2. Gemini transcribes + recognises a tool call → emits `find_member({name:"Tanaji"})` on the WS.
3. Browser forwards the tool call to our backend over **`ws://kiosk:3001/ws/`** as `{type:"tool_call",toolName,params,callId}`.
4. `voiceServer.cjs` runs `executeTool(...)` which:
   - Reads the in-memory Fuse.js index (built from `data/member_details.json`).
   - Returns `{success:true, multiple:false, data:{name:"Tanaji Kadam", ...}}`.
5. Server sends `{type:"tool_result",...}` back over the WS.
6. Browser forwards the tool result to Gemini as `toolResponse` so the model can continue speaking.

### C) Browser logs in (later)
1. Browser POSTs `/auth-api/login` (legacy URL preserved via `next.config.js` rewrites).
2. Next.js rewrites it to `/api/auth-api/login` → `app/api/auth-api/[...path]/route.js`.
3. The Route Handler calls `proxyTo('societybackend.cubeone.in', '/api', request, params)`.
4. Helper rewrites the URL, drops hop-by-hop headers, fetches upstream, returns the response.

Every step above is logged as structured NDJSON. See [06-logging.md](06-logging.md).

## Key invariants

- **The avatar (`lib/talkinghead/`) and `Avatar.jsx` / `Waveform.jsx` are off-limits** — they're vendored from the original repo and we MUST NOT modify them.
- **`kioskMachine.js` stays a pure reducer** — no hooks, no I/O. Side effects belong in `KioskApp.jsx` or `useAssistant.js`.
- **Captions use `outputTranscription` only** — never `parts[].text`.
- **`useAssistant.start()` is idempotent** — guarded by `isStartingRef` so a double-tap doesn't open two Gemini WS.
- **Browser→Gemini is direct.** The `NEXT_PUBLIC_GEMINI_API_KEY` is intentionally inlined into the client bundle. See the [Gemini key visibility decision](07-research-decisions.md#gemini-key-visibility) for why and the mitigation (HTTP-referrer restriction at Google's end).

## What lives where

| Concern | File |
|---|---|
| UI state machine | `lib/state/kioskMachine.js` |
| Voice + Gemini + captions | `lib/hooks/useAssistant.js` |
| System prompt for Priya | `lib/hooks/useAssistant.js` (`systemInstruction.parts[0].text`) |
| Resident search | `lib/server/domain/members/memberIndex.cjs` |
| Tool definitions | `lib/server/domain/tools/registry.cjs` |
| Tool execution | `lib/server/domain/tools/executor.cjs` |
| WS auth | `lib/server/voiceServer.cjs` |
| HTTP proxy | `lib/server/proxy.js` |
| HTTP auth | `lib/server/auth.js` |
| Per-request logging | `lib/server/withLogging.js` |
| Redis client | `lib/server/infrastructure/sessionStore.cjs` |
| Member loader (file/Redis/upstream) | `lib/server/infrastructure/memberRegistry.cjs` |
| Server-state singleton | `lib/server/state.js` |

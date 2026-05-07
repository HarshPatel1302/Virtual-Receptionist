# CyberOne Virtual Receptionist

Voice-first lobby kiosk. Visitors talk to an on-screen avatar (Priya), get a resident resolved, register their details, take a photo, and the host gets notified — all in a single Next.js 16 app on one Node process.

| | |
|---|---|
| Stack | Next.js 16.2.5 · React 18.3.1 · Node 20.9+ · Redis · `ws` |
| Voice | Gemini Live (browser ↔ Google direct) + a tool/relay WS on our server |
| Deploy | Self-hosted (Docker or VM) — **not** Vercel (custom server + WS) |
| Docs | [`docs/`](docs/README.md) — 9 files; start with [01-architecture.md](docs/01-architecture.md) |
| Agent context | [CLAUDE.md](CLAUDE.md) — read this if you're an automated coding agent |

---

## TL;DR run

```bash
git clone <repo> && cd cyberone-virtual-receptionist
npm install                                 # one-time
cp .env.local.example .env.local            # fill in NEXT_PUBLIC_GEMINI_API_KEY
npm run dev                                 # → http://localhost:3000 + WS on :3001
```

For production:
```bash
cp .env.production.example .env.production  # fill in JWT_SECRET, NEXT_PUBLIC_GEMINI_API_KEY, etc.
npm run build
npm start
```

---

## Prerequisites

| | Why |
|---|---|
| **Node.js 20.9+** (we develop on 25.x) | Next.js 16 requirement |
| **Redis 7+** running locally or accessible via `REDIS_URL` | sessions + member roster cache + visitor logs |
| **Gemini API key** with HTTP-referrer restrictions in Google Cloud Console | browser opens WS directly to Gemini Live |
| Test creds for the upstream society auth (provided by the dev team) | login + visitor-API proxies |

Quick install (macOS):
```bash
brew install node@20 redis
brew services start redis
```

---

## Repository layout

```
.
├── app/                       Next.js App Router — page + 17 Route Handlers
│   ├── layout.jsx, page.jsx, error.jsx
│   ├── globals.css, app.css
│   └── api/                   /api/{health, login, tools, chat, tool-execute,
│                                     auth-api/[...path], visitor-api/[...path],
│                                     visitor/{uploadFile,entry,log,logs,sendFcmNotification},
│                                     v1/upload-cover, reload-data,
│                                     admin/clear-member-cache, session/cleanup}
├── components/                React UI (kiosk shell, screens, ui kit, avatar)
│   ├── KioskApp.jsx           state machine wiring + flow orchestration
│   ├── shell/, screens/, ui/, features/auth/
│   ├── Avatar.jsx, Waveform.jsx        ← vendored, DO NOT MODIFY
├── lib/
│   ├── api/                   browser → server fetch helpers
│   ├── design/                tokens.css, theme.jsx, icons.js
│   ├── hooks/useAssistant.js  Gemini Live + audio worklet + tool relay (the system prompt lives here)
│   ├── state/kioskMachine.js  pure reducer for the kiosk's state machine
│   ├── server/                server-only modules
│   │   ├── env.cjs, logger.js, withLogging.js, validate.js
│   │   ├── auth.js, proxy.js, uploads.js, state.js
│   │   ├── voiceServer.cjs                ← /ws/ on port 3001
│   │   ├── domain/{tools,members,visitor,chat}/…
│   │   └── infrastructure/{sessionStore,visitorLogStore,memberRegistry,serviceAuth,uploads}.cjs
│   └── talkinghead/           vendored avatar — DO NOT MODIFY
├── public/                    avatars, fonts, audio worklets, uploads/
├── data/
│   └── member_details.json    resident roster (loaded into Redis at boot)
├── docs/                      see "Documentation" below
├── scripts/
│   └── migrate_env_to_next.sh (legacy env migrator, kept for reference)
├── server.js                  custom server (Next.js + ws)
├── next.config.js             rewrites, security headers, Turbopack alias
├── jsconfig.json              @/* path aliases
├── package.json
├── Dockerfile, docker-compose.yml
├── .env.local                 ← runtime secrets, DO NOT COMMIT
├── .env.local.example         ← template (dev)
├── .env.production.example    ← template (prod)
├── CLAUDE.md                  agent context + hard rules
└── README.md
```

---

## Run commands

### Development

```bash
npm run dev
# Boots:  Next.js 16 (Turbopack HMR) on :3000
#         Voice WS relay on :3001
#         Redis connection
#         Member registry hydrate (330 entries from data/member_details.json)
# Logs:   pretty-printed (colorised) via pino-pretty
# HMR:    every code change hot-reloads
```

### Production build + run

```bash
NODE_ENV=production npm run build      # compiles .next/ — required before npm start
npm start                              # runs `NODE_ENV=production node server.js`
# Same two ports.  Logs are NDJSON.  No HMR.
```

> ⚠️ Do **not** run `next start` directly — the WebSocket relay needs the custom `server.js`. The npm scripts use `node server.js` for both dev and prod.

### Docker

```bash
docker compose build
docker compose up -d                   # → kiosk on :3000, WS on :3001, redis on :6379
docker compose logs -f kiosk           # NDJSON tail
docker compose down                    # stop everything
```

### Stop / restart

```bash
# Stop dev or prod server
lsof -t -i:3000 -i:3001 | xargs kill

# Restart dev
npm run dev

# Restart prod (after a code/env change)
NODE_ENV=production npm run build && npm start
```

### Lint

```bash
npm run lint                           # eslint via eslint-config-next
```

---

## Environment variables

The minimum to run **dev**:

```bash
# .env.local
NEXT_PUBLIC_GEMINI_API_KEY=AIza...      # required: browser → Gemini Live
JWT_SECRET=any-32-char-string-for-dev   # required: route-handler auth
REDIS_URL=redis://localhost:6379
ALLOWED_ORIGINS=http://localhost:3000
```

Recommended additions:

```bash
KIOSK_AUTH_USER=917666755466            # used for backend service-account login
KIOSK_AUTH_PASS=1234567890              # (auto-renews JWT every ~24 h)
MEMBERS_REFRESH_INTERVAL_MS=600000      # re-evaluate member roster every 10 min
LOG_LEVEL=debug                         # trace | debug | info | warn | error | fatal
LOG_BODIES=true                         # include request/response bodies in logs
```

For **production** copy `.env.production.example` to `.env.production` and fill in everything. Critical:

| Var | Why |
|---|---|
| `JWT_SECRET` | required; generate with `openssl rand -hex 32` |
| `REDIS_URL` | required; sessions + member cache + visitor logs |
| `NEXT_PUBLIC_GEMINI_API_KEY` | inlined into the bundle at **build time** — rebuild after changing |
| `ALLOWED_ORIGINS` | comma-separated list of origins the kiosk runs on |
| `KIOSK_AUTH_USER` + `KIOSK_AUTH_PASS` | backend's auto-login creds for the upstream society API |

Full annotated reference: `.env.production.example`.

---

## Smoke-test commands

After `npm run dev` or `npm start`:

```bash
# 1. Server health (member roster loaded?)
curl -s http://localhost:3000/health | jq .
# Expected: {"status":"ok","totalMembers":330}

# 2. Page renders + security headers in place
curl -sI http://localhost:3000/
# Expected: 200, X-Frame-Options: DENY, X-Content-Type-Options: nosniff,
#           Permissions-Policy: camera=(self), microphone=(self), …

# 3. WebSocket relay accepts connections
nc -z 127.0.0.1 3001 && echo "WS up"

# 4. Tool registry endpoint (Gemini fetches this on session start)
curl -s http://localhost:3000/tools | jq '.tools[].name'
# Expected: "find_member" "update_visitor_info" "register_visitor"

# 5. End-to-end auth + tool execute round-trip
TOKEN=$(curl -s -X POST http://localhost:3000/auth-api/login \
  -H "Content-Type: application/json" \
  -d '{"username":"917666755466","password":"1234567890"}' \
  | jq -r .data.access_token)

curl -s -X POST http://localhost:3000/tool-execute \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"toolName":"find_member","params":{"name":"Pradeep"}}' | jq .
# Expected: {"success":true,"multiple":true,"count":2,...}
```

---

## Visitor-flow walkthrough (for manual testing)

1. Open **http://localhost:3000** in Chrome.
2. Tap "I'm visiting someone" on the attract screen.
3. Allow microphone + camera permissions.
4. Say a resident name (e.g. *"I'm here to see Pradeep"*) — Priya should resolve via `find_member`.
   - **Single match** → bot acknowledges and moves on (this is by design, see [docs/07-research-decisions.md → resident resolution](docs/07-research-decisions.md#resident-resolution)).
   - **Multiple matches** → "Option one is …, option two is …, which option works?"
5. Provide your name → 10-digit mobile → purpose.
6. Step 5 recap: *"Just to confirm — you're \<name\>, here to see \<resident\> from \<tower\>, for \<purpose\>. Sound right?"* — say "yes".
7. Photo: 3-2-1 countdown → frame captured → uploads + DB write + FCM.
8. Lobby splash with 5-second countdown → kiosk auto-reloads.

---

## Operations cheat-sheet

| Task | Command |
|---|---|
| Health check | `curl localhost:3000/health` |
| Drop Redis member cache | `redis-cli DEL registry:members:final registry:members:final:mtime` |
| Re-seed members from request body | `curl -X POST localhost:3000/reload-data -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" -d @data/member_details.json` |
| Re-read members from disk (cache miss) | `curl -X POST localhost:3000/reload-data -H "Authorization: Bearer $TOKEN"` |
| Tail one request's full chain | `tail -f log \| grep <reqId> \| jq .` |
| Watch upstream proxy latency | `tail -f log \| jq 'select(.msg=="proxy:upstream:in") \| {durationMs,status,url}'` |
| Show only errors (level ≥ 40) | `tail -f log \| jq 'select(.level >= 40)'` |

Full ops runbook: [docs/09-ops-runbook.md](docs/09-ops-runbook.md).

---

## Documentation

| | |
|---|---|
| [docs/01-architecture.md](docs/01-architecture.md) | High-level architecture, request flow, file layout, key invariants |
| [docs/02-getting-started.md](docs/02-getting-started.md) | Local dev, env vars, common commands |
| [docs/03-deployment.md](docs/03-deployment.md) | Production build + run, Docker, env-var checklist, hardening |
| [docs/04-voice-pipeline.md](docs/04-voice-pipeline.md) | Browser ↔ Gemini Live ↔ tool relay; audio worklet, captions, system prompt |
| [docs/05-api-reference.md](docs/05-api-reference.md) | Every Route Handler + WS message + their schemas |
| [docs/06-logging.md](docs/06-logging.md) | NDJSON schema, request IDs, redaction, jq recipes |
| [docs/07-research-decisions.md](docs/07-research-decisions.md) | All architectural decisions + research (Next.js migration, WS strategy, Gemini key, **resident resolution**, member loader, model rotation, …) |
| [docs/08-troubleshooting.md](docs/08-troubleshooting.md) | Common issues + fixes |
| [docs/09-ops-runbook.md](docs/09-ops-runbook.md) | Member roster refresh, Redis cache, rotation procedures |

**Read first** for context: [docs/01-architecture.md](docs/01-architecture.md) → [docs/07-research-decisions.md](docs/07-research-decisions.md).

---

## Key facts (the things people forget)

- **Two TCP ports.** `3000` (HTTP — Next.js + every `/api/*` route). `3001` (WebSocket — voice/tool relay).
- **Browser ↔ Gemini Live is direct.** `NEXT_PUBLIC_GEMINI_API_KEY` is intentionally in the bundle. Mitigation = HTTP-referrer restriction in Google Cloud Console. See [docs/07-research-decisions.md → Gemini key visibility](docs/07-research-decisions.md#gemini-key-visibility).
- **Member roster is `data/member_details.json`** (committed, 330 entries). Cached in Redis with mtime auto-refresh and 24 h TTL. Optional upstream API via `MEMBERS_UPSTREAM_URL` env var (currently off).
- **Single `find_member` match auto-resolves** — by design. Visitor confirms once at the Step 5 recap. See [docs/07-research-decisions.md → resident resolution](docs/07-research-decisions.md#resident-resolution).
- **TalkingHead avatar is vendored**, off-limits to modify (`lib/talkinghead/`, `components/Avatar.jsx`, `components/Waveform.jsx`).
- **Custom `server.js` ≠ `output: 'standalone'`.** They're mutually exclusive in Next.js 16 — we picked the custom server because the WS relay needs it.
- **Logging:** every HTTP and WS round-trip emits NDJSON with `reqId`. See [docs/06-logging.md](docs/06-logging.md).

---

## License

UNLICENSED — internal CubeOne / Futurescape Tech project.

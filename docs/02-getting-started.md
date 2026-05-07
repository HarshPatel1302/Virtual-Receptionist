# Getting Started

## Prerequisites
- **Node.js 20.9+** (developed on 25.x; required by Next.js 16)
- **Redis** (local: `brew install redis && brew services start redis`)
- A **Gemini API key** with HTTP-referrer restrictions configured (see [07-research-decisions.md → Gemini key visibility](07-research-decisions.md#gemini-key-visibility))
- Test creds for the upstream society auth (used for login during dev)

## First-time setup

```bash
git clone <repo>
cd cyberone-virtual-receptionist
npm install                # one-time, ~30 s
cp .env.local.example .env.local
# Fill in NEXT_PUBLIC_GEMINI_API_KEY (required), JWT_SECRET (required for prod),
# REDIS_URL if not localhost, KIOSK_AUTH_USER / KIOSK_AUTH_PASS if you'll use
# the optional upstream member fetch
```

## Run

### Dev mode (Turbopack HMR)
```bash
npm run dev          # → http://localhost:3000   + WS on :3001
```

Logs are pretty-printed (colorised). Code changes hot-reload.

### Production mode (test the real bundle locally)
```bash
NODE_ENV=production npm run build    # build the .next/ artefact
npm start                             # → http://localhost:3000 + WS on :3001
```

Logs are NDJSON. No HMR. Bundles are minified + cache-keyed.

### Stop / restart

```bash
# Stop
lsof -t -i:3000 -i:3001 | xargs kill

# Restart (dev)
npm run dev

# Restart (prod, after a code change)
NODE_ENV=production npm run build && npm start
```

## Test flow

1. Open **http://localhost:3000** in Chrome.
2. Tap "I'm visiting someone" on the attract screen.
3. Allow microphone + camera permissions.
4. Say a resident name (e.g. "I'm here to see Pradeep") — Priya should resolve via `find_member`. With the seed roster, "Pradeep" returns 2 candidates → say "option one".
5. Provide your name → 10-digit mobile → purpose.
6. At the recap, say "yes".
7. Photo: 3-2-1 countdown → frame captured.
8. Lobby splash with 5-second countdown → kiosk reloads.

## Test creds (society auth dev)

For exercising the proxy + login routes during development, use these (provided to the dev team):

```
username: 917666755466
password: 1234567890
```

These authenticate against `societybackend.cubeone.in/api/login` (forwarded via `/auth-api/login`). The kiosk also accepts `919028431000 / 9028431000`.

## Common tasks

| Task | Command |
|---|---|
| Run dev server | `npm run dev` |
| Run prod server | `npm start` |
| Build for prod | `NODE_ENV=production npm run build` |
| Lint | `npm run lint` |
| Tail server logs (dev) | watch the terminal |
| Tail server logs (prod) | redirect: `npm start > /var/log/kiosk.log 2>&1` |
| Re-seed members from `data/member_details.json` (Redis cache miss) | `KIOSK_USER=… KIOSK_PASS=… npm run seed:members` (if `seed_members.sh` is wired) |
| Drop Redis member cache | `redis-cli DEL registry:members:final registry:members:final:mtime` |
| Check member count loaded | `curl localhost:3000/health` |

## Env vars cheat-sheet

See `.env.production.example` (committed) for the full annotated list. The minimum to run locally:

```bash
# .env.local
NEXT_PUBLIC_GEMINI_API_KEY=AIza...
JWT_SECRET=any-32-char-string-for-dev
REDIS_URL=redis://localhost:6379
ALLOWED_ORIGINS=http://localhost:3000
```

Optional (for upstream member fetch, member-mtime watcher, periodic refresh):

```bash
KIOSK_AUTH_USER=917666755466
KIOSK_AUTH_PASS=1234567890
MEMBERS_REFRESH_INTERVAL_MS=600000   # 10 min
LOG_LEVEL=debug
LOG_BODIES=true
```

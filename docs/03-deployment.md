# Deployment

## Pre-flight

- Node.js **20.9+** (Next.js 16 requirement). Build host needs at least Node 20.9; production host the same.
- Redis reachable at `REDIS_URL` (sessions + member cache + visitor logs).
- A static `data/member_details.json` shipped with the deploy, OR `MEMBERS_UPSTREAM_URL` configured for live fetch.
- A Gemini API key with HTTP-referrer restrictions set in Google Cloud Console (`https://<your-domain>/*` and `http://localhost:3000/*` for any local prod testing).

## Required env vars

```bash
# .env.production
NODE_ENV=production
PORT=3000
HOST=0.0.0.0
WS_PORT=3001
WS_HOST=0.0.0.0

# Auth
JWT_SECRET=$(openssl rand -hex 32)        # REQUIRED in production
ACCEPT_OPAQUE_TOKENS=true                  # accept upstream Keycloak tokens
ALLOWED_ORIGINS=https://virtualrp.cubeone.in
MOCK_LOGIN=false

# Redis
REDIS_URL=redis://redis:6379

# Browser-inlined (baked at build time)
NEXT_PUBLIC_GEMINI_API_KEY=AIza...

# Backend service-account (used as bearer for upstream member fetch)
AUTH_BASE=https://societybackend.cubeone.in/api
KIOSK_AUTH_USER=...
KIOSK_AUTH_PASS=...

# Member roster refresh policy
MEMBERS_CACHE_TTL_SECONDS=86400
MEMBERS_REFRESH_INTERVAL_MS=600000   # 10 minutes
MEMBERS_UPSTREAM_URL=                # leave empty to use data/member_details.json

# Logging
LOG_LEVEL=info
LOG_BODIES=true                       # set false in high-traffic prod if log volume is a concern
```

See `.env.production.example` for the full annotated reference.

## Build + run (single host)

```bash
# 1. Build (compiles Route Handlers + emits .next/ static assets)
NODE_ENV=production npm run build

# 2. Run
NODE_ENV=production npm start          # → http://0.0.0.0:3000 + WS on :3001
```

The `start` script runs `NODE_ENV=production node server.js`. It does NOT use `next start` because the WebSocket relay needs the custom server. **Do not set `output: 'standalone'` in `next.config.js`** — it's mutually exclusive with custom server mode per the Next.js 16 docs.

## Docker

The repo ships with a `Dockerfile` + `docker-compose.yml` at the root:

```yaml
# docker-compose.yml (excerpt — see actual file for the full contract)
services:
  kiosk:
    build: .
    ports:
      - "3000:3000"     # HTTP
      - "3001:3001"     # WS relay
    environment:
      REDIS_URL: redis://redis:6379
      # … rest of env vars from your .env.production …
    depends_on: [redis]
  redis:
    image: redis:7-alpine
```

Build and run:
```bash
docker compose build
docker compose up -d
docker compose logs -f kiosk
```

The container's healthcheck hits `/health` — expect `{"status":"ok","totalMembers":>0}` once the member registry has hydrated.

## Smoke-test checklist (post-deploy)

```bash
curl -sS https://your-host/health | jq .       # status ok, totalMembers > 0
curl -sIS https://your-host/ | head -10        # 200, security headers present
curl -sSI https://your-host/audioProcessor.js  # 200, cache-control header
nc -z your-host 3001 && echo "WS up"           # WebSocket port reachable
```

Open the kiosk in Chrome and run a full visitor flow — the lobby splash should show after photo capture and the page should auto-reload to the attract screen.

## Security checklist

- [ ] `JWT_SECRET` is unique per deployment (not the dev value).
- [ ] `ACCEPT_OPAQUE_TOKENS=true` is set (the kiosk relies on upstream Keycloak tokens it can't verify locally).
- [ ] `ALLOWED_ORIGINS` lists ONLY your production origin(s).
- [ ] `MOCK_LOGIN=false` (no shortcut auth in production).
- [ ] HTTPS terminated at a reverse proxy in front of the Node process (HSTS header is set in `next.config.js`).
- [ ] `NEXT_PUBLIC_GEMINI_API_KEY` is restricted to your kiosk domain in Google Cloud Console (HTTP referrer restriction).
- [ ] `LOG_BODIES=true` in prod is fine for kiosk-class traffic; if you ever scale to many concurrent kiosks, flip it to `false` to drop body fields.
- [ ] Redis is on a private network or auth-protected — it stores session data and the member roster cache.

## Updating the member roster

The kiosk's resident search index is built from `data/member_details.json` at boot, then cached in Redis. Two ways to refresh:

1. **Edit the file in-place + restart** — the loader's mtime check picks up file changes within the next refresh tick (`MEMBERS_REFRESH_INTERVAL_MS`) without a restart. Restart guarantees immediate effect.
2. **POST to `/reload-data`** with the new JSON body OR an empty body to re-read the file:
   ```bash
   curl -X POST https://your-host/reload-data \
     -H "Authorization: Bearer <token>" \
     -H "Content-Type: application/json" \
     -d @data/member_details.json
   ```

To clear the Redis cache without dropping members from disk:
```bash
curl -X POST https://your-host/admin/clear-member-cache \
  -H "Authorization: Bearer <token>"
# OR direct:
redis-cli DEL registry:members:final registry:members:final:mtime
```

## Production hardening already in place

- **Security headers** in `next.config.js` — `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Strict-Transport-Security`, `Permissions-Policy: camera=(self), microphone=(self), geolocation=()`.
- **Cache-Control** on long-lived `public/*` worklet + avatar assets.
- **Global error boundary** (`app/error.jsx`) — kiosk auto-reloads after 5 s on any unhandled client error.
- **Server-state singleton** (`lib/server/state.js`) pre-warmed in `server.js` so the first kiosk request doesn't pay the cold-Redis-connect tax.
- **Graceful shutdown** (`server.js`) — SIGTERM/SIGINT close HTTP + WS servers, drain in-flight requests, exit clean within 5 s.
- **Member roster TTL + mtime auto-refresh** in `lib/server/infrastructure/memberRegistry.cjs` — Redis cache evicts every 24 h by default, file edits propagate without manual seed.
- **Per-request structured logs** ([06-logging.md](06-logging.md)) — every HTTP and WS round-trip emits NDJSON with reqId + timing + redacted payloads for ops debugging.

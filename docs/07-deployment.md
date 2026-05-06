# 07 — Deployment & configuration

> *How to ship this thing into a real building.*

**Type:** How-to · **Audience:** Ops, DevOps, deployment engineers

---

## Deployment topology

A production install consists of:

| Component | Where |
|---|---|
| Kiosk hardware | Lobby of the IT park, portrait 1080×1920 touchscreen |
| Browser (Chromium kiosk mode) | On the kiosk, autostarts to the kiosk URL |
| Node service | A Linux box (or container host) reachable from the kiosk LAN |
| Redis | Same box or a managed service (≥ 7.x) |
| CubeOne APIs | External, owned by the building's society platform |
| Google Gemini Live | External, accessed directly from the browser |

The kiosk box typically has:

- Wired Ethernet (Wi-Fi only as a fallback).
- Microphone and camera enabled at the OS level.
- Chromium launched with `--kiosk --disable-pinch --noerrdialogs --use-fake-ui-for-media-stream`
  pointed at `https://<your-host>/`.

> **Why `--use-fake-ui-for-media-stream`?** It auto-grants microphone and
> camera permissions so the visitor never has to dismiss a permission
> popup. You still need the OS-level permission, but the browser dialog
> is suppressed.

---

## Environment variables

### Backend (`./.env`)

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `PORT` | no | `3000` | HTTP port for API + UI |
| `WS_PORT` | no | `3001` | WebSocket port for voice + tool relay |
| `HOST` | no | `0.0.0.0` | Bind address (keep `0.0.0.0` inside Docker) |
| `WS_HOST` | no | `HOST` then `127.0.0.1` | WS bind address |
| `JWT_SECRET` | **prod yes** | `dev-secret-keep-it-safe` | Signing key. Production refuses to boot with the dev fallback. |
| `ACCEPT_OPAQUE_TOKENS` | no | `true` | If `true`, accept tokens we can't verify locally (CubeOne JWTs). Set `false` to reject. |
| `ALLOWED_ORIGINS` | no | localhost + `virtualrp.cubeone.in` | Comma-separated CORS allow-list |
| `GEMINI_API_KEY` | optional | unset | Used only for the optional `/chat` text-mode polish |
| `GEMINI_MODEL` | no | `gemini-2.5-flash` | Model for `/chat` polish |
| `GEMINI_TIMEOUT_MS` | no | `2500` | Per-request timeout |
| `GEMINI_CACHE_TTL_MS` | no | `300000` (5 min) | LRU-ish cache TTL |
| `REDIS_URL` | no | `redis://localhost:6379` | Redis endpoint |
| `REDIS_CONNECT_TIMEOUT_MS` | no | `500` | Redis socket timeout |
| `DISABLE_REDIS` | no | `false` | Skip Redis entirely (in-memory fallback) |
| `MOCK_LOGIN` | no | `false` | Accept any username/password on `/api/login` (dev only) |
| `NODE_ENV` | yes (prod) | `development` | `production` enforces JWT secret + tightens CORS |

### Frontend (`./frontend/.env`)

| Variable | Required | Purpose |
|---|---|---|
| `VITE_GEMINI_API_KEY` | **yes** | Browser-side key for the Gemini Live WebSocket |
| `VITE_AUTH_API_BASE` | no | Auth API base. Use `/auth-api` to route through the proxy. |
| `VITE_VISITOR_API_BASE` | no | Visitor API base. Use `/visitor-api` for the proxy. |
| `VITE_API_BASE` | no | Local Node API base. Empty for same-origin. |
| `VITE_WS_URL` | no | Override the assistant WebSocket URL (otherwise auto-detected) |

> **Why a key in the browser?** Gemini Live uses a direct WebSocket from
> the browser for the lowest possible audio latency. Treat this key like
> a public key — scope it to the Generative Language API, rate-limit at
> the Google project level, and rotate it on a schedule.

---

## Docker Compose (recommended)

The repo ships a working `docker-compose.yml` for the **API + Redis**
combo. The frontend is built **inside the same Node container** at
image-build time and served by Express.

```yaml
services:
  api-gateway:
    build: { context: ., dockerfile: Dockerfile }
    container_name: api-gateway
    env_file: [ .env ]
    environment:
      - REDIS_URL=redis://redis:6379
    ports:
      - "3000:3000"
      - "3001:3001"
    volumes:
      - ./public/uploads:/usr/src/app/public/uploads
    depends_on: [ redis ]
    restart: unless-stopped
    networks: [ internal-network ]

  redis:
    image: redis:alpine
    container_name: redis
    command: redis-server --save 60 1 --loglevel warning
    ports: [ "6379:6379" ]
    networks: [ internal-network ]
    volumes:
      - redis-data:/data
```

Bring it up:

```bash
docker compose up --build
```

Bring it down:

```bash
docker compose down            # leaves volumes intact
docker compose down -v         # also drops the redis-data volume
```

### Things to know about the Dockerfile

It is a two-stage Node 18-slim build:

1. **Stage 1 (`builder`)** — installs all deps including frontend dev
   deps, builds the Vite production bundle into `frontend/dist`.
2. **Stage 2 (`runner`)** — installs production deps only, copies
   `server.js`, `backend/`, `public/`, `frontend/dist`, and the
   `.env.example`. Runs `node server.js`.

> ⚠️ **Member directory caveat:** `member_details.json` is **excluded by
> `.dockerignore`**. Containers will boot with `0 searchable entries`
> unless you:
>
> - Mount it as a volume: `- ./member_details.json:/usr/src/app/member_details.json:ro`, **or**
> - `POST /reload-data` after boot with the directory in the body, **or**
> - Pre-seed Redis with `registry:members:final`.
>
> See [08 — Troubleshooting](./08-troubleshooting.md#0-searchable-entries-on-boot).

---

## Production deploy without Docker

If you prefer plain processes:

```bash
# on the server
cd /opt/cyberone-virtual-receptionist
npm ci --omit=dev               # ignores frontend devDeps; build is deployed elsewhere
npm run build --prefix frontend # OR copy a pre-built frontend/dist
NODE_ENV=production node server.js
```

Run under `systemd` or `pm2`. A minimal systemd unit:

```ini
[Unit]
Description=CyberOne Virtual Receptionist
After=network.target redis.service

[Service]
Type=simple
WorkingDirectory=/opt/cyberone-virtual-receptionist
EnvironmentFile=/opt/cyberone-virtual-receptionist/.env
ExecStart=/usr/bin/node server.js
Restart=on-failure
User=virtualrp

[Install]
WantedBy=multi-user.target
```

---

## Reverse proxy / TLS

Browsers will refuse to grant microphone or camera permission on plain
HTTP outside `localhost`. In production you **must** terminate TLS in
front of the Node service.

Minimal nginx config:

```nginx
server {
  listen 443 ssl http2;
  server_name virtualrp.example.com;

  ssl_certificate     /etc/letsencrypt/live/virtualrp/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/virtualrp/privkey.pem;

  # HTTP + UI
  location / {
    proxy_pass http://127.0.0.1:3000;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
  }

  # WebSocket (kept on the same host with a path prefix)
  location /ws/ {
    proxy_pass http://127.0.0.1:3001/;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "Upgrade";
    proxy_read_timeout 600s;
  }
}
```

If you take this path, set `VITE_WS_URL=wss://virtualrp.example.com/ws/`
in `frontend/.env` so the browser opens the WS at the right URL.

---

## Health and liveness

- **HTTP**: `GET /health` returns `{ status: "ok", totalMembers }`.
  A well-behaved deploy has `totalMembers > 0` after a few seconds.
- **WebSocket**: there is no explicit health endpoint. Open the WS with
  a fake token; expect `1008 Authentication required`.

For Kubernetes-style probes:

```yaml
livenessProbe:
  httpGet: { path: /health, port: 3000 }
  initialDelaySeconds: 5
  periodSeconds: 10
readinessProbe:
  httpGet: { path: /health, port: 3000 }
  initialDelaySeconds: 5
  periodSeconds: 10
```

---

## Updating the resident directory

Two ways:

1. **Replace the file + restart**
   - Drop the new `member_details.json` at the project root (or the path
     mounted into the container).
   - Restart the Node process. It re-reads on boot.
2. **Hot-reload via API**
   - `POST /reload-data` with `Authorization: Bearer <admin-jwt>`.
   - Body: `{ "member_details": [...] }` (or empty body to re-read disk).
   - Response: `{ totalMembers }`.
   - Updates Redis (`registry:members:final`) and rebuilds the Fuse.js
     in-process index. No restart needed.

---

## Logs

All output is on stdout/stderr. The conventions are:

- `[INFO]` — normal lifecycle (`Virtual Assistant index built…`,
  `HTTP listening…`, `WS Authenticated successfully`).
- `[WARN]` — recoverable (`Redis not connected`, `Falling back to in-memory`).
- `[ERROR]` — actionable problems.
- Per-component prefixes: `[useAssistant]` (frontend), `[VisitorLog]`,
  `[VoiceServer]`, `[Auth]`.

Pipe stdout to your logging stack (Loki, CloudWatch, journald, …).

---

## Backups

| Asset | Backup strategy |
|---|---|
| `member_details.json` | Source-controlled with the deployment. Re-deploy to restore. |
| `users.json` (admin login) | Treat as a secret; back up with the rest of `/etc` or your secrets store. |
| Redis | The Redis container persists `/data` to a Docker volume (`redis-data`). For external Redis, use `BGSAVE` + standard backup tooling. |
| Visitor photos | Stored both locally (`public/uploads/`) and in CubeOne. The local copy is a fallback; CubeOne is authoritative. |
| Visitor logs | `visitor_logs.json` (file-backed) holds today only. Long-term storage is in CubeOne. |

---

## Security checklist

- `JWT_SECRET` is a long random value, set via `EnvironmentFile=` (not
  baked into images).
- `ACCEPT_OPAQUE_TOKENS=false` if you do not need to accept CubeOne
  tokens that can't be verified locally (recommended in production).
- `ALLOWED_ORIGINS` is set to **only** the kiosk hostname(s).
- The Gemini API key is scoped to the Generative Language API only and
  has request-rate quotas.
- TLS terminates somewhere (`nginx`, Cloudflare, ALB) before reaching
  Node — needed for mic + camera permissions.
- Microphone and camera are physically reachable only from the lobby
  side of the kiosk (no remote-management plug-ins enabled).
- The kiosk Chromium runs as an unprivileged user with no shell access
  for visitors (kiosk mode + screen-saver lockout).

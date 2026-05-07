# API Reference

Every HTTP endpoint and WebSocket message the kiosk speaks.

## HTTP — Route Handlers

All endpoints live under `app/api/*/route.js` and are wrapped in `withLogging(routeName, …)` for structured per-request logs.

### Public (no auth)

| Method · Path | Body | Returns | Notes |
|---|---|---|---|
| `GET /api/health` (alias `/health`) | — | `{status, totalMembers}` | Fast — used as healthcheck. |
| `GET /api/tools` (alias `/tools`) | — | `{tools: [...]}` | Tool registry — Gemini fetches this at session start. |
| `POST /api/login` (no alias) | `{username, password}` | `{success, token, message}` or `{success:false, message}` (401) | Local kiosk-attendant login. Rarely used directly — most flows use the proxy. |
| `POST /api/auth-api/[...path]` (alias `/auth-api/*`) | passthru | passthru | Proxy → `https://societybackend.cubeone.in/api/*` |
| `POST /api/visitor-api/[...path]` (alias `/visitor-api/*`) | passthru | passthru | Proxy → `https://stggateapi.cubeone.in/api/*` |
| `POST /api/v1/upload-cover` | multipart `cover_image` | `{success, status, data: {file_path}}` | Image upload (cover art). |
| `POST /api/chat` (alias `/chat`) | `{message, sessionId?}` | `{reply}` | Stateless chat helper. |

### Auth-gated (Bearer JWT required)

| Method · Path | Body | Returns | Notes |
|---|---|---|---|
| `POST /api/visitor/uploadFile` | multipart `file` | `{success, data: {file_path}}` | Visitor photo upload — written to `public/uploads/`. |
| `POST /api/visitor/entry` | `{mobile|phone|number}` | `{success, data: {visitor_id}}` | Validates 10-digit Indian mobile. |
| `POST /api/visitor/log` | `{visitor_id?, member_details?, …}` | `{success, data: {visitor_log_id, in_time, …}}` | Dual create/lookup — Redis-backed log set. |
| `POST /api/visitor/sendFcmNotification` | `{name}` | `{success, message}` | Mock FCM (real one is upstream via `/visitor-api/`). |
| `GET /api/visitor/logs` | — | `{success, count, logs: [...]}` | Last 24 h. |
| `POST /api/tool-execute` (alias `/tool-execute`) | `{toolName, params, sessionId?}` | tool-dependent | Run a registered tool. zod-validated. |
| `POST /api/reload-data` (alias `/reload-data`) | `{member_details?}` or `{}` or `?force=true` | `{success, totalMembers, source, message}` | Re-seed member registry — see [09-ops-runbook.md](09-ops-runbook.md). |
| `POST /api/admin/clear-member-cache` (alias `/admin/clear-member-cache`) | — | `{success, removed, message}` | Drops Redis member keys. |
| `POST /api/session/cleanup` (alias `/session/cleanup`) | `{sessionId}` | `{success, message}` | Destroy a session. |

Aliases are wired via `next.config.js` rewrites so legacy URLs (no `/api` prefix) keep working without client changes.

## Auth header

Auth-gated routes accept `Authorization: Bearer <JWT>`. The JWT is either:
- A locally-issued token from `POST /api/login` (currently unused in production).
- An upstream Keycloak token from `/auth-api/login` (the normal flow).

Local verification uses `JWT_SECRET`. Upstream tokens won't verify locally — `ACCEPT_OPAQUE_TOKENS=true` (default) accepts them as opaque.

## WebSocket — `wss://kiosk:3001/ws/?token=<JWT>`

The voice WS relay. Token is verified on connect (rejected with WS code 1008 if missing or invalid + `ACCEPT_OPAQUE_TOKENS=false`).

### Inbound (browser → server)

| `type` | Fields | Meaning |
|---|---|---|
| `audio` | `audio` (base64), `mimeType`, `sessionId?` | Raw mic audio for the legacy diarisation filter. Currently the filter is bypassed; the field is accepted but the bytes are discarded after decode. |
| `transcript` | `role`, `text` | A user/assistant transcription line — currently logged but not relayed. |
| `tool_call` | `toolName`, `params`, `callId`, `sessionId?` | Browser is forwarding a tool call from Gemini. Server runs `executeTool(...)` and replies. |
| `selection` | `number`, `sessionId?` | Visitor picked an option from a previous disambiguation list. |
| `reset_filter` | — | Reset the (legacy) audio filter state. |

### Outbound (server → browser)

| `type` | Fields | Meaning |
|---|---|---|
| `speaker_status` | `is_primary`, `speaker` | Sent on connect. Currently always `is_primary: true` (diarisation bypassed). |
| `tool_result` | `toolName`, `callId`, `result` | Reply to an inbound `tool_call`. |
| `selection_result` | `result` (JSON-stringified) | Reply to an inbound `selection`. |

Close codes:
- `1000` — clean.
- `1008` — auth failure (missing or invalid token + ACCEPT_OPAQUE_TOKENS=false).

# 06 — Backend reference

> *Every route, every tool handler, every file. Use this as a lookup
> while you write code.*

**Type:** Reference · **Audience:** Backend devs + AI agents

---

## Files at a glance

```
backend/src/
├── index.js                      # Public barrel: { createApp, createVoiceWss }
├── app.js                        # Express orchestrator (wiring only)
├── config/
│   └── env.js                    # JWT_SECRET, ACCEPT_OPAQUE_TOKENS, ALLOWED_ORIGINS
├── http/
│   ├── proxy.js                  # CubeOne reverse proxy
│   ├── middleware/
│   │   ├── auth.js               # JWT (with optional opaque-token pass-through)
│   │   └── cors.js               # CORS allow-list
│   └── routes/
│       ├── auth.routes.js        # /api/login
│       ├── visitor.routes.js     # /api/visitor/*
│       ├── chat.routes.js        # /chat, /tools, /tool-execute
│       └── admin.routes.js       # /health, /reload-data, /session/cleanup
├── domain/                       # Pure business logic
│   ├── members/
│   │   └── memberIndex.js        # Fuse.js + Double Metaphone search
│   ├── chat/
│   │   └── responseBuilder.js    # /chat response shaper
│   ├── tools/
│   │   ├── registry.js           # TOOLS array (Gemini function declarations)
│   │   ├── executor.js           # Maps tool name → handler
│   │   └── handlers/
│   │       ├── handleFindMember.js
│   │       ├── handleRegisterVisitor.js
│   │       └── handleUpdateVisitorInfo.js
│   └── visitor/
│       └── validators.js         # isValidMobileNumber, pickMobileNumber
├── infrastructure/               # The only place that talks to outside services
│   ├── sessionStore.js           # Redis or in-memory session cache
│   ├── visitorLogStore.js        # File-backed visitor log
│   ├── memberRegistry.js         # Loads member_details.json into Redis
│   └── uploads.js                # Multer disk storage
├── ws/
│   └── voiceServer.js            # WebSocket relay (audio + tool_call)
├── public/                       # Static dir (uploads land in public/uploads)
└── tests/                        # Jest suites
```

---

## Process boot

### `server.js` (project root)

```js
require('dotenv').config();
const { createApp, createVoiceWss } = require('./backend/src');

(async () => {
  const { app, sessionStore, searchableCount } = await createApp();
  console.log(`[INFO] Virtual Assistant index built: ${searchableCount} searchable entries`);

  if (require.main === module) {
    app.listen(PORT, HOST);
    createVoiceWss({ sessionStore });
  }
})();
```

Two listeners, two ports:

| Server | Default port | Env vars |
|---|---|---|
| HTTP (Express) | `3000` | `PORT`, `HOST` (default `0.0.0.0`) |
| WebSocket (`ws.Server`) | `3001` | `WS_PORT`, `WS_HOST` (fallback `HOST`, then `127.0.0.1`) |

### `createApp({ ... })` accepts

| Option | Purpose |
|---|---|
| `visitorLogsPath` | Override JSON path for `VisitorLogStore`. Defaults to `./visitor_logs.json`; `null` in `NODE_ENV=test`. |
| `memberDataPath` | Override path for `member_details.json` (else uses `memberRegistry` default). |
| `data` | Inline `{ member_details: [...] }` for tests / programmatic seeding. |
| `forceReloadFromFile` | Skip Redis, prefer file/in-line data. |

Returns `{ app, searchableCount, sessionStore, visitorLogStore }`.

### `createVoiceWss({ sessionStore })`

Creates a separate `ws.Server` on `WS_PORT`. Only `options.sessionStore`
is used (to load/save session state when `tool_call` or `selection`
messages arrive).

---

## HTTP routes

All paths are relative to the Node server (default `http://localhost:3000`).

### Public

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Liveness probe. Returns `{ status: "ok", totalMembers }`. |
| `POST` | `/chat` | Text-mode chat fallback (no audio). Uses `responseBuilder` + optional Gemini polish. |
| `GET` | `/tools` | Returns `{ tools: TOOLS }` from `registry.js`. Frontend fetches at runtime. |

### Auth-protected (`Authorization: Bearer <jwt>`)

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/login` | Issues a JWT. Mock-friendly via `MOCK_LOGIN=true` or `NODE_ENV=test`. |
| `POST` | `/tool-execute` | Run a tool by name. Server-side counterpart to the WS `tool_call`. |
| `POST` | `/api/visitor/uploadFile` | Multer upload, field `file`. Returns `{ file_path: "/uploads/..." }`. |
| `POST` | `/api/visitor/entry` | Validates mobile, returns synthetic `visitor_id`. |
| `POST` | `/api/visitor/log` | Create/log a visit. Persists via `visitorLogStore`. |
| `POST` | `/api/visitor/sendFcmNotification` | Stub notification (returns success). VIP shortcut if name matches `/vip/i`. |
| `GET`  | `/api/visitor/logs` | Last 24 h of visits (Redis-backed). |
| `POST` | `/reload-data` | Re-seed member registry from disk + rebuild index. |
| `POST` | `/session/cleanup` | Evict a single voice session. |
| `POST` | `/api/v1/upload-cover` | Frontend-friendly photo upload (field `cover_image`). |

### CORS-bypass proxies

| Path prefix | Forwards to |
|---|---|
| `/auth-api/*` | `https://societybackend.cubeone.in/api/*` |
| `/visitor-api/*` | `https://stggateapi.cubeone.in/api/*` |

The proxy strips the leading `/auth-api` or `/visitor-api`, prepends
`/api`, and pipes the request via Node's `https` module on port 443
(`rejectUnauthorized: false`). Hop-by-hop headers (`connection`,
`transfer-encoding`, etc.) are filtered on the response.

The static `frontend/dist` (built UI) is also served from Express in
production builds. The repo-root `public/` dir is served at `/`
for upload URLs.

---

## WebSocket relay (`/ws/voiceServer.js`)

URL: `ws://<host>:<WS_PORT>/?token=<jwt>`

### Auth on connect

- Read `token` query param.
- Missing → close `1008` `"Authentication required"`.
- `jwt.verify(token, JWT_SECRET)` → if success, log `"WS Authenticated successfully"`.
- On JWT verification failure: if `ACCEPT_OPAQUE_TOKENS` is true (default),
  log opaque-mode warning and continue. Else close `1008` `"Invalid token"`.

### Client → server

| `message.type` | Handling |
|---|---|
| *(any with `sessionId`)* | Loads `session` from `sessionStore` if available. |
| `audio` | Base64 PCM (or Opus if decoder present) — currently piped to `filterWs` if open. The legacy filter pipe is **not opened** anywhere in the current code, so server-side audio handling is effectively a no-op pass-through. |
| `reset_filter` | Forwards a JSON to the (non-existent) filter WS. |
| `transcript` | Logged to console. |
| `tool_call` | Calls `executeTool(toolName, params, session, sessionStore)`, persists session, sends `tool_result`. |
| `selection` | Picks an item from `session.pendingList` by 1-indexed `number`, persists, sends `selection_result`. |

### Server → client

- On connect: `{ type: "speaker_status", is_primary: true, speaker: "ALWAYS_PRIMARY" }`.
- After `tool_call`: `{ type: "tool_result", toolName, callId, result }`.
- After `selection`: `{ type: "selection_result", result: <stringified JSON> }`.

---

## Domain layer

### `members/memberIndex.js`

The resident search engine.

**Building the index:**

1. `expandMembers(data)` — for each row, derive `member_id` from
   `member_ids` / `member_id` / `user_id`. If `name` contains commas, emit
   one expanded row per name. Each row gets `searchName`.
2. `buildIndex(expanded)`:
   - Resets `memberMap`, `phoneticMap`.
   - Builds a Fuse.js index:
     ```js
     new Fuse(expanded, {
       keys: ["searchName"],
       threshold: 0.35,
       ignoreLocation: true,
       minMatchCharLength: 3,
       includeScore: true,
       distance: 100,
     });
     ```
   - For each `normalizeName(searchName)`:
     - Bucket by **full normalized key** in `memberMap`.
     - `getPhoneticKey(fullKey)` (primary Double Metaphone via `talisman`)
       → bucket in `phoneticMap`.
     - Also bucket by **first token** and **last token**.

`normalizeName`:

- NFKD normalisation, strip combining marks.
- Lowercase.
- Strip leading honorifics: `Mr`, `Mrs`, `Ms`, `Miss`, `M/s`.
- Replace anything that isn't a letter or digit with a space.
- Collapse whitespace.

**Query:** `findMember(userMessage)` returns
`{ results, confidence }` with confidence:

| Order | Confidence | When |
|---|---|---|
| 1 | `exact` | Full normalised key matches a `memberMap` bucket. |
| 2 | `partial` | Sliding n-gram of words (n from `min(3, len)` down to 1) hits `memberMap`. |
| 3 | `phonetic` | Double Metaphone of the normalised query hits `phoneticMap`. |
| 4 | `fuzzy_high` | Fuse top score `< 0.2` (after filtering `< 0.4`). |
| 5 | `fuzzy_suggest` | Fuse top score `< 0.4` but ≥ `0.2`. |
| 6 | `none` | Nothing else matched. |

`findMemberById(id)` walks `allExpanded` and matches across `member_id`,
comma-separated `member_ids`, and legacy string lists.

### `chat/responseBuilder.js`

Used by the `/chat` text endpoint (not by the voice path). Combines
`findMember` results with optional Gemini polish.

- `initGemini` / `getLLMResponse` — uses `GEMINI_API_KEY` if set.
  Model defaults to `gemini-2.5-flash`. Has an internal LRU-ish cache
  (`MAX_CACHE_ENTRIES`, TTL `GEMINI_CACHE_TTL_MS`, default 5 min) and a
  `GEMINI_TIMEOUT_MS` race (default 2500 ms).
- `formatSingleMember(member)` — produces lines with `Name` and
  `building_unit`.
- `buildResponse(findResult, userMessage, sessionState)` — handles
  multi-match by setting `sessionState.pendingList` and suggesting "reply
  with a number".
- `handleNumberReply(number, sessionState)` — picks from `pendingList`,
  clears it, returns `formatSingleMember(picked)`.

### `tools/registry.js`

The Gemini function declarations array. Three tools — exact schemas in
[05 — Voice & AI](./05-voice-and-ai.md#tool-schemas).

### `tools/executor.js`

```js
const handlers = {
  find_member:         require('./handlers/handleFindMember'),
  register_visitor:    require('./handlers/handleRegisterVisitor'),
  update_visitor_info: require('./handlers/handleUpdateVisitorInfo'),
};

async function executeTool(name, params, session, sessionStore) {
  if (!handlers[name]) return { success: false, error: `Unknown tool: ${name}` };
  return handlers[name](params, session, sessionStore);
}
```

### `tools/handlers/`

| Handler | Behaviour |
|---|---|
| `handleFindMember` | Requires `name.length ≥ 3`. Calls `findMember(name)`. 0 results → fail. 1 result → return record + clear `session.pendingList`. >1 → set `session.pendingList`, return `{ multiple: true, message: { member_details: [...] } }`. |
| `handleRegisterVisitor` | Validates mobile. `findMemberById(member_id)`. Persists to Redis: `logs:visitor:${id}` (24h TTL) + `sAdd` to `logs:visitors:today` (24h TTL on the set key). Updates `session` visitor/member fields. Returns `{ success, message, trigger_flow: "register_visitor" }`. |
| `handleUpdateVisitorInfo` | Echoes params back as `{ success: true, data: params }`. **No persistence**. The frontend uses this purely for UI streaming. |

### `visitor/validators.js`

```js
isValidMobileNumber(value)
  - regex: /^[6-9]\d{9}$/
  - rejects all-same-digit dummies (e.g. 9999999999)
  - rejects 1234567890

pickMobileNumber(payload)
  - first non-empty among:
    mobile_number, mobile, mobileNumber, phone, phone_number
```

---

## Infrastructure layer

### `sessionStore.js`

Per-conversation scratchpad (visitor name, mobile, purpose,
`pendingList`, member info).

| Behaviour | Detail |
|---|---|
| Key | `session:<sessionId>` |
| TTL | 1 hour (3600s) — passed by `app.js` |
| Storage | Redis JSON if connected; in-memory `Map` fallback |
| Skip Redis | `DISABLE_REDIS === "true"` or `NODE_ENV === "test"` |
| Url | `options.redisUrl` → `REDIS_URL` → `redis://localhost:6379` |
| Connect timeout | `REDIS_CONNECT_TIMEOUT_MS` (default 500 ms) |
| In-memory cleanup | every 5 min, drops entries older than `ttl * 1000` |

API: `get(id)`, `set(id, value)`, `merge(id, patch)`,
`markModified(id)` (refreshes Redis TTL), `destroy(id)`.

### `visitorLogStore.js`

File-backed visitor log (separate from the Redis `logs:visitor:*` set).

| Detail | Value |
|---|---|
| Default path | `./visitor_logs.json` (relative to repo root) |
| TTL | None (file-backed) |
| `load()` | Filters entries to today (`YYYY-MM-DD`) only |
| `addEntry(entry)` | Adds `date`, `timestamp`, normalises `mobile`, dedupes by `visitor_log_id`, writes file |

The schema mirrors what `/api/visitor/log` accepts: `visitor_log_id`,
`visitor_id`, `mobile`, `in_time`, `user_id`, `purpose_category`,
`company_id`, `company_name`, `member_details`.

### `memberRegistry.js`

| Item | Value |
|---|---|
| Redis key | `registry:members:final` |
| Default path | `path.join(__dirname, "..", "member_details.json")` resolves to **`backend/src/member_details.json`** |

> ⚠️ **Path discrepancy:** the canonical dataset lives at the **project
> root** (`./member_details.json`), but the default registry path
> resolves to `backend/src/member_details.json`. In dev, `app.js` reads
> the root file via the test config or via Docker volume mount; in
> production (Docker) the file is **excluded by `.dockerignore`**, so
> the registry loads from Redis instead. If you see "0 searchable
> entries" at boot, see [08 — Troubleshooting](./08-troubleshooting.md).

`reloadMemberData(sessionStore, options)` flow:

1. Try `GET registry:members:final` from Redis.
2. Fall back to `options.data` (unless `forceReloadFromFile`).
3. Else read `memberDataPath` file → parse → `syncMembersToRedis`.
4. Else warn "Waiting for Admin API"; use `{ member_details: [] }`.
5. `expandMembers` + `buildIndex`. Returns expanded length.

### `uploads.js`

```js
const uploadDir = path.join(__dirname, '..', 'public', 'uploads');
// resolves to: backend/src/public/uploads

multer.diskStorage({
  destination: uploadDir,
  filename: (req, file, cb) =>
    cb(null, `visitor_${Date.now()}${path.extname(file.originalname) || '.jpg'}`),
});
```

Note the destination is `backend/src/public/uploads/`. In dev the repo
also has a top-level `public/` folder served by Express for `/uploads`
URLs — this is intentional for backwards compatibility but be aware of
the duplication if you debug missing files.

---

## Configuration (`config/env.js`)

```js
const JWT_SECRET = process.env.JWT_SECRET || 'dev-secret-keep-it-safe';

if (JWT_SECRET === 'dev-secret-keep-it-safe' && process.env.NODE_ENV === 'production') {
  throw new Error('JWT_SECRET environment variable is required in production');
}

const ACCEPT_OPAQUE_TOKENS = process.env.ACCEPT_OPAQUE_TOKENS !== 'false';

const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS
  || 'http://localhost:3000,http://127.0.0.1:3000,https://virtualrp.cubeone.in'
).split(',');

module.exports = { JWT_SECRET, ACCEPT_OPAQUE_TOKENS, ALLOWED_ORIGINS };
```

Other env vars consumed elsewhere:

| Variable | Default | Used in |
|---|---|---|
| `PORT` | `3000` | `server.js` |
| `HOST` | `0.0.0.0` | `server.js` |
| `WS_PORT` | `3001` | `voiceServer.js` |
| `WS_HOST` | `HOST` → `127.0.0.1` | `voiceServer.js` |
| `REDIS_URL` | `redis://localhost:6379` | `sessionStore.js` |
| `REDIS_CONNECT_TIMEOUT_MS` | `500` | `sessionStore.js` |
| `DISABLE_REDIS` | `false` | `sessionStore.js`, `memberRegistry.js` |
| `MOCK_LOGIN` | `false` | `auth.routes.js` |
| `GEMINI_API_KEY` | unset | `responseBuilder.js` |
| `GEMINI_MODEL` | `gemini-2.5-flash` | `responseBuilder.js` |
| `GEMINI_TIMEOUT_MS` | `2500` | `responseBuilder.js` |
| `GEMINI_CACHE_TTL_MS` | `300000` | `responseBuilder.js` |
| `NODE_ENV` | – | many places (Redis, CORS, JWT enforcement, file paths) |

Full deployment-time matrix in [07 — Deployment](./07-deployment.md#environment-variables).

---

## Tests (`backend/tests/`)

Run with `npm test` from the repo root. Four suites:

| File | Coverage |
|---|---|
| `memberIndex.test.js` | `normalizeName`, `expandMembers` comma-split, `findMember` exact + shared-surname |
| `responseBuilder.test.js` | `formatSingleMember`, `buildResponse` multi-exact + `pendingList`, `handleNumberReply` |
| `server.behavior.test.js` | `createApp({ data })`, `/chat` empty + short, `GET /tools`, `POST /tool-execute` `find_member` |
| `visitor.behavior.test.js` | `findMemberById`, `POST /api/visitor/uploadFile` (mock `req.file`), `/visitor/entry`, `/visitor/log`, `sendFcmNotification`, `/tool-execute` `register_visitor` |

**Not yet covered:** the WebSocket relay end-to-end, real JWT vs opaque
token paths, `/health`, `/reload-data`, `/session/cleanup`,
`/api/visitor/logs` Redis integration, `/api/v1/upload-cover`, the
phonetic/fuzzy `find_member` paths, `update_visitor_info` handler,
session Redis persistence, `reloadMemberData` full file/Redis flow,
HTTPS proxy, production CORS denial.

---

## Member directory data

`member_details.json` (project root) — top-level `{ member_details: [...] }`.

Sample row (real data, redacted):

```json
{
  "name": "Pathik Thumar, Mr. Prathik Thumar, Mr. Chathur Thumar, Mrs. Nirmala Thumar",
  "unit_id": 73,
  "member_ids": 193,
  "email": "info@kscpl.com",
  "mobile_number": "919322695913",
  "building_unit": "Pathik Thumar, Mr. Prathik Thumar, Mr. Chathur Thumar, Mrs. Nirmala Thumar",
  "member_old_sso_id": 0
}
```

Notes:

- Comma-separated `name` fields **expand** in the search index — each
  comma-separated chunk is its own searchable record (so visitors can
  ask for any individual).
- `unit_id` is **never** read aloud or shown to visitors. Surfaced only
  internally for `member_id` lookups.
- Total ~100 records in the current snapshot.

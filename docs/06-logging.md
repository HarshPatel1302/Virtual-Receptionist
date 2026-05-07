# Logging

Every server log line is **NDJSON** via [pino](https://github.com/pinojs/pino). One line = one event. In dev, `pino-pretty` colorises for the terminal; in prod, raw NDJSON is emitted to stdout, ready to ship to Loki / Datadog / CloudWatch / `jq`.

## Common fields on every line

| Field | Meaning |
|---|---|
| `time` | ISO-8601 UTC timestamp |
| `level` | 30 = info, 40 = warn, 50 = error, 60 = fatal |
| `pid` | Node process id |
| `hostname` | Server hostname |
| `msg` | Short event tag (see categories below) |

## HTTP Route Handlers — `request:in` / `request:out` / `request:error`

Every Route Handler under `app/api/*` is wrapped in `withLogging(routeName, handler)`. Per request you get:

| `msg` | Fields |
|---|---|
| `request:in` | `reqId`, `route`, `method`, `url`, `headers` (Authorization/Cookie redacted), `body` (passwords/tokens redacted) |
| `request:out` | `reqId`, `route`, `status`, `durationMs`, `respHeaders`, `body` |
| `request:error` | `reqId`, `route`, `err.{message,stack}`, `durationMs` |

`reqId` is generated per request (`req_<base36-time>_<seq>`) and **echoed as the `X-Request-Id` response header** — frontend can quote it in any bug report and you grep the server log instantly.

## Proxy upstream calls — `proxy:upstream:out` / `proxy:upstream:in`

Whenever a Route Handler calls `proxyTo()` (`/api/auth-api/*` or `/api/visitor-api/*`):

| `msg` | Fields |
|---|---|
| `proxy:upstream:out` | `component:"proxy"`, `method`, `url`, `headers`, `bytes`, `body` |
| `proxy:upstream:in` | `component:"proxy"`, `status`, `durationMs`, `url`, `respHeaders`, `reqBytes`, `bytes`, `body` |
| `proxy:upstream:network-error` | `component:"proxy"`, `err`, `code`, `url`, `durationMs` |

Pair these with `request:in/out` (matching `reqId` is on the wrapping pair) to see the **full call chain**: client → kiosk handler → upstream → kiosk handler → client.

## WebSocket relay — `ws:*`

Each WS connection gets a child logger with `wsId`, `remote`, and (after first message) `sessionId`:

| `msg` | When |
|---|---|
| `ws:listening` | Server bound to port |
| `ws:connect:in` | Client opened a connection (token redacted in URL) |
| `ws:auth:ok` / `ws:auth:missing-token` / `ws:auth:fail` | Connection accepted/rejected |
| `ws:recv` (debug) | Inbound frame summarised |
| `ws:send` (debug) | Outbound frame summarised |
| `ws:transcript` | User/assistant transcript line (truncated 200 chars) |
| `ws:tool_call:start` / `:done` / `:error` | Tool invocation lifecycle (`toolName`, `params`, `callId`, `durationMs`, `success`) |
| `ws:selection:resolved` | Disambiguation pick |
| `ws:opus:decode-error` | Audio decode failed |
| `ws:close` | Connection ended (`code`, `reason`, `sessionId`) |
| `ws:error` | Socket-level error |

Per-frame `ws:recv`/`ws:send` are at `debug` level — set `LOG_LEVEL=debug` to see them. Lifecycle events stay at `info`.

## Sensitive-data redaction

Pino's `redact` censors these fields anywhere in a log object:

```
password, pass, token, access_token, refresh_token,
*.password, *.token, *.access_token
```

Plus the `withLogging` wrapper redacts these **headers**: `Authorization`, `Cookie`, `X-API-Key`, `Proxy-Authorization`.

Audio frames in WS logs are summarised to byte-count only — never the full base64 payload.

## Tuning

| Env var | Default | Effect |
|---|---|---|
| `LOG_LEVEL` | `info` (prod), `debug` (dev) | Min level emitted (`trace` / `debug` / `info` / `warn` / `error` / `fatal`) |
| `LOG_BODIES` | `true` | Set `false` to drop request/response/proxy body fields — saves disk |
| `LOG_BODY_MAX_BYTES` | `4096` | Truncation cap per body slice |

## Recipes

**Tail one request's full chain:**
```bash
tail -f /var/log/kiosk.log | grep req_movglk7e_2 | jq .
```

**Watch upstream latency:**
```bash
tail -f /var/log/kiosk.log | jq 'select(.msg=="proxy:upstream:in") | {durationMs, status, url}'
```

**Show only errors:**
```bash
tail -f /var/log/kiosk.log | jq 'select(.level >= 40)'
```

**Tool-call timing:**
```bash
tail -f /var/log/kiosk.log | jq 'select(.msg=="ws:tool_call:done") | {toolName, durationMs, success}'
```

**Stream to Loki / Datadog / CloudWatch:** the NDJSON output is already in their canonical shape — pipe `node server.js | your-shipper`.

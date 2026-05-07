# Operations Runbook

## Member roster lifecycle

The kiosk's `find_member` tool searches a Fuse.js index built from a roster object. The loader is at `lib/server/infrastructure/memberRegistry.cjs`. Source priority on every reload:

```
1. MEMBERS_UPSTREAM_URL (if env set)  ← fetch + cache to Redis
2. data/member_details.json (file)    ← fallback if upstream off / fails
3. Redis cache (TTL 24 h)             ← in-between reloads
```

### Refresh after editing `data/member_details.json`

The loader is **mtime-aware** — file edits propagate within `MEMBERS_REFRESH_INTERVAL_MS` (default off; recommended 600 000 = 10 min in prod). To force immediate effect:

```bash
# Option A: re-read via admin endpoint (no Redis access needed)
curl -X POST https://your-host/reload-data \
  -H "Authorization: Bearer <token>"

# Option B: drop the cache + let the next request re-read
curl -X POST https://your-host/admin/clear-member-cache \
  -H "Authorization: Bearer <token>"

# Option C: direct Redis (if you have access)
redis-cli DEL registry:members:final registry:members:final:mtime
```

### Refresh by POSTing the roster body directly
```bash
curl -X POST https://your-host/reload-data \
  -H "Authorization: Bearer <token>" \
  -H "Content-Type: application/json" \
  -d @data/member_details.json
```

Response: `{"success":true,"totalMembers":<N>,"source":"request-body","message":"Stationary data reloaded and Redis synced."}`.

## Verify member roster is loaded
```bash
curl -s https://your-host/health | jq .
# Expected: {"status":"ok","totalMembers":>0}
```

## Test a search end-to-end
```bash
TOKEN=$(curl -s -X POST https://your-host/auth-api/login \
  -H "Content-Type: application/json" \
  -d '{"username":"<phone>","password":"<pw>"}' \
  | jq -r .data.access_token)

curl -s -X POST https://your-host/tool-execute \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"toolName":"find_member","params":{"name":"Pradeep"}}' \
  | jq .
```

## Restart procedure

```bash
# Single-host
pm2 restart kiosk        # if PM2-managed
# OR
sudo systemctl restart kiosk    # if systemd

# Docker
docker compose restart kiosk
```

In all cases, watch for these boot log lines (NDJSON):
```
[next-server] starting
[next-server] Next.js compiler ready
Connected to Redis at redis://...
[MemberRegistry] Loading members from Redis (cache hit).    ← OR "Reading baseline from .../data/member_details.json"
[MemberIndex] Index built with N entries.
[next-server] server state pre-warmed (Redis + member registry)
[next-server] voice WS relay listening (port 3001)
[next-server] listening (Next.js 16) (http://0.0.0.0:3000)
ws:listening
```

## Drain & redeploy

`server.js` handles SIGTERM/SIGINT gracefully — it stops accepting new connections, drains in-flight requests, and exits within 5 s. Standard rolling-deploy pattern works.

## Common ops queries (from logs)

**Slow upstream calls last hour:**
```bash
journalctl -u kiosk --since "1 hour ago" | jq 'select(.msg=="proxy:upstream:in" and .durationMs>2000)'
```

**Errored requests (any 5xx):**
```bash
journalctl -u kiosk --since "1 hour ago" | jq 'select(.msg=="request:out" and .status>=500)'
```

**Tool-call failures:**
```bash
journalctl -u kiosk --since "1 day ago" | jq 'select(.msg=="ws:tool_call:error")'
```

**Visitor flow funnel (last 24 h):**
```bash
journalctl -u kiosk --since "1 day ago" | jq -r '
  select(.msg=="ws:tool_call:start") | "\(.toolName)"
' | sort | uniq -c | sort -rn
# Expected ratio: many find_member, equal update_visitor_info, fewer register_visitor.
```

## Rotating the JWT secret

1. Generate: `openssl rand -hex 32`
2. Set in `.env.production` → `JWT_SECRET=...`
3. Rolling restart.

Existing kiosk-attendant tokens (rare; most use upstream Keycloak tokens which are still accepted via `ACCEPT_OPAQUE_TOKENS=true`) will be rejected after the rotation.

## Rotating the Gemini key

1. Generate a new key in Google Cloud Console with the same HTTP referrer restrictions.
2. Update `NEXT_PUBLIC_GEMINI_API_KEY` in `.env.production`.
3. **Rebuild** (`npm run build`) — `NEXT_PUBLIC_*` vars are inlined at build time.
4. Redeploy.
5. Delete the old key in Google Cloud Console.

# Troubleshooting

## Server boots but `totalMembers: 0`
- Check `data/member_details.json` exists and is valid JSON.
- Check the boot log for `[MemberRegistry]` lines — should say "Reading baseline from …" or "Loading members from Redis (cache hit)".
- If neither, drop the Redis key + restart: `redis-cli DEL registry:members:final registry:members:final:mtime` then restart.
- See [09-ops-runbook.md](09-ops-runbook.md) for the full member-refresh playbook.

## Page renders but Gemini WS closes immediately

Look at the browser console for the close code:
- **`1007 — API key not valid`** → `NEXT_PUBLIC_GEMINI_API_KEY` was empty at build time. Fix env, rebuild (`npm run build`), redeploy.
- **`1007 — realtime_input.media_chunks is deprecated`** → outdated payload format. Already fixed in current code; if you see this, you're running old bundles. Rebuild.
- **`1008 — Operation is not implemented, or supported, or enabled`** → primary model retired. The auto-rotation list in `useAssistant.js` should fall back; if all three retire simultaneously, edit the list with current model names from [DeepMind's model card page](https://deepmind.google/models/).

## Bot keeps asking "can you confirm" / loops on resident
- Verify the system prompt's `RESIDENT RESOLUTION` block in `lib/hooks/useAssistant.js` still has the SINGLE / MULTIPLE / NO MATCH split + the `NO BACKTRACKING` rule.
- If the rules are present and the model still loops, check that `update_visitor_info` is being called by the backend — log the `ws:tool_call:start` lines and confirm the tool fired with a `resident_name` param.
- See [07-research-decisions.md → resident resolution](07-research-decisions.md#resident-resolution) for the design.

## Bot finds only one Tanaji (no disambiguation)
- This is **expected** if `data/member_details.json` only contains one Tanaji record. Add a second Tanaji to the roster to trigger disambiguation.
- See [07-research-decisions.md → resident resolution](07-research-decisions.md#resident-resolution) for the full discussion.

## Photo capture but FCM never fires
- Check the structured logs for `proxy:upstream:out` to `https://stggateapi.cubeone.in/api/visitor/sendFcmNotification`.
- If you see the request go out but the response is 4xx, check the bearer token isn't expired (the kiosk's auto-renew should handle this — see `lib/server/infrastructure/serviceAuth.cjs`).
- If you don't see the request go out at all, the `register_visitor` flow in the browser failed before reaching `sendFcmNotification`. Check the browser console + the kiosk-side `ws:tool_call:done` line to see what success result came back.

## Kiosk reloads before FCM completes
- Symptom: lobby splash auto-reloads and the API call gets cancelled.
- Already fixed: `endSession()` polls `photoFlowDoneRef` (max 15 s) before showing the splash, so the reload waits for all uploads + DB writes + FCM to land.
- If you see this regress, look at `KioskApp.jsx`'s `handleRegistration` and the `closingPhraseTimerRef` — both must converge on a single `endSession()` call.

## "Cannot find module backend/src/..." after a code change
- Phase 3 of the migration moved everything to `lib/server/`. There is no `backend/` directory anymore. Check your import paths use `@/lib/server/...` (ESM) or relative paths within `lib/server/` (CJS).

## Build error: "module has no exports at all"
- A CJS module under `lib/server/` is being imported via Next.js' static analyser. Rename `.js` → `.cjs` (the file uses `require/module.exports`). Update all internal `require()` calls + the ESM importers' paths to match.

## Custom server: "prepare() must be called before performing this operation"
- `getRequestHandler()` / `getUpgradeHandler()` are being called BEFORE `await nextApp.prepare()`. Always: `prepare()` first, then acquire the handlers.

## The kiosk WS port (3001) is closed but HTTP (3000) works
- Boot logs missing `voice WS relay listening`? `voiceServer.cjs` failed to import. Most likely cause: missing CJS dep (e.g. `opusscript`, `redis`, `@google/generative-ai`). `npm install` should pull them.
- Or `JWT_SECRET` is missing — the boot reads `lib/server/env.cjs` which throws in production mode. Set `JWT_SECRET` in `.env.local`.

## Logs are flooding with bodies in production
- Set `LOG_BODIES=false` in `.env.production`. Restart server. Per-request lines stay; body fields drop.

## Pretty (colorised) logs in production
- You're running with `pino-pretty` enabled. That's intentional in dev but should be off in prod. Verify `NODE_ENV=production` is actually set when you start the server.

## Redis member cache returns ancient data
- TTL is 24 h by default. Force a fresh re-read:
  ```bash
  curl -X POST https://your-host/admin/clear-member-cache -H "Authorization: Bearer <token>"
  # OR
  redis-cli DEL registry:members:final registry:members:final:mtime
  ```
  Next reload (boot or `MEMBERS_REFRESH_INTERVAL_MS` tick) will hit the file or upstream.

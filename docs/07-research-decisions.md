# Architectural Decisions + Research

Each entry: the question we faced, the research we did, the decision we made, and why. Records of decisions live here so future contributors don't re-litigate.

## Index
- [Next.js 16 migration (from Vite + Express)](#nextjs-16-migration)
- [WebSockets in Next.js (custom server, not Route Handlers)](#websockets-in-nextjs)
- [Gemini key visibility (browser-direct vs proxy)](#gemini-key-visibility)
- [Member roster source (file vs upstream API)](#member-roster-source)
- [**Resident resolution — single match auto-resolves**](#resident-resolution)
- [Tool-call gating during round-trip](#tool-call-gating)
- [Model rotation (Gemini Live)](#model-rotation)
- [Service-account auth (KIOSK_AUTH_USER / PASS)](#service-account-auth)
- [Audio chunk size + worklet design](#audio-chunk-size)
- [Production logging architecture](#production-logging)

---

## Next.js 16 migration

**Question:** The repo originally was Vite (frontend) + Express (backend), two separate codebases, two separate processes. Should we migrate to a single Next.js 16 app?

**Research:**
- Next.js 16.2.5 stable (May 2026), Turbopack default for both `dev` and `build`.
- App Router is the recommended path for new apps (Pages Router is deprecated for new code).
- Custom server pattern still officially supported — `next()` factory + `getRequestHandler()` + `getUpgradeHandler()`. See [Next.js 16 custom-server docs](https://nextjs.org/docs/app/guides/custom-server).
- `output: 'standalone'` is mutually exclusive with custom server — pick one.
- Min Node 20.9 (Node 18 dropped in Next.js 16); TS 5.1+.
- Migration scope: 17 Express routes → 17 Route Handlers, ~32 client components, vendored TalkingHead avatar (off-limits to modify).

**Decision:** Yes — migrate to a single Next.js 16 codebase with a custom `server.js` for the WebSocket relay. The migration was done in 4 phases:
1. Scaffold + port frontend (`app/`, `components/`, `lib/`, `public/`).
2. Port 17 Express routes → Route Handlers under `app/api/*`.
3. Port `backend/src/{config,domain,infrastructure}` modules in-tree to `lib/server/*`.
4. Collapse `next-app/` to repo root, delete `frontend/` + `backend/` + old `server.js` + Express deps.

**Why:** Single codebase, single deploy artefact, single dep tree. The custom server is ~100 lines and isolates the only thing Next.js can't do natively (WebSockets).

---

## WebSockets in Next.js

**Question:** How do we expose a WebSocket endpoint inside a Next.js 16 app?

**Research:**
- Next.js 16 Route Handlers do NOT natively handle the HTTP `Upgrade` event. RFC discussion at [vercel/next.js#58698](https://github.com/vercel/next.js/discussions/58698) is unresolved.
- Two viable workarounds:
  - **Custom server** (officially documented) — `next()` returns `getRequestHandler()` and `getUpgradeHandler()`; you bind a `ws` server to the same HTTP server via `server.on('upgrade', ...)`.
  - Third-party `next-ws` package — server-only, not Vercel-compatible, less mature.
- Vercel doesn't support persistent WS — self-hosting only. We're self-hosting on a Node VM / Docker, so this is moot.
- Real-world pattern: [Fly.io's Next.js + ws guide](https://fly.io/javascript-journal/websockets-with-nextjs/).

**Decision:** Custom `server.js` with `next()` + `ws`. The voice WS relay binds to its own port (`WS_PORT`, default 3001) for now to keep migration changes minimal. Phase 4 can merge it onto port 3000's `upgrade` event if we want a single-port deployment.

---

## Gemini key visibility

**Question:** The `NEXT_PUBLIC_GEMINI_API_KEY` is inlined into the browser bundle and visible in DevTools. Is that a security problem?

**Reality:** The kiosk's audio pipeline opens a WebSocket **directly from the browser to Gemini Live** (`wss://generativelanguage.googleapis.com/...`). That requires the API key in the browser. Hiding it would mean proxying audio through our backend — adding 50–150 ms of round-trip latency to every audio chunk (25 chunks/sec) and putting our server in the critical realtime path.

**Decision:** Keep the key in the browser bundle. **Mitigate via Google-side restriction**:
1. Google Cloud Console → APIs & Services → Credentials → the Gemini key.
2. **Application restrictions** → "HTTP referrers" → `https://virtualrp.cubeone.in/*` and `http://localhost:3000/*` (dev).
3. **API restrictions** → restrict to "Generative Language API" only.

After this, the key is effectively useless if extracted from the bundle — Google rejects calls from any other origin at their edge.

**If security review later demands zero-exposure**, the alternative is proxying audio through `voiceServer.cjs` to Gemini using a server-only `GEMINI_API_KEY` (no `NEXT_PUBLIC_` prefix). Cost: +50–150 ms latency per chunk + our server now sustains 25 fps × N kiosks of audio framing. Estimated effort: ~1 day in `voiceServer.cjs`.

---

## Member roster source

**Question:** Where should the resident roster come from — the local `data/member_details.json` file, or an upstream API?

**Research:**
- The `find_member` tool searches a Fuse.js index built from a roster object.
- The original repo loaded the roster from `backend/src/member_details.json` (curated, manually edited, file-on-disk).
- No upstream API in the codebase exposes "list all residents for company X" — confirmed by grepping the entire backend tree for axios/fetch and checking the test script (`scripts/test_external_apis.js`) which loads members from disk.
- The society backend (`societybackend.cubeone.in`) almost certainly has a member-list endpoint internally, but it's not currently used by this app.

**Decision:** Three-tier source-of-truth, configurable per environment:
1. **`MEMBERS_UPSTREAM_URL`** (env) — if set, the registry fetches from that URL on every reload (initial boot + periodic interval). Successful fetches are cached in Redis (`registry:members:final`) as last-known-good.
2. **`data/member_details.json`** — the on-disk fallback. The loader watches the file's mtime; edits picked up automatically without a restart, within the next refresh interval.
3. **Redis cache** — between reloads.

Redis cache TTL: `MEMBERS_CACHE_TTL_SECONDS` (default 24 h). Periodic refresh: `MEMBERS_REFRESH_INTERVAL_MS` (default 0 = off; recommended 600 000 = 10 min in prod).

For now, the kiosk runs in **file mode** (no upstream URL set). The plumbing for upstream mode is in place; once the society team gives us the endpoint URL + the bearer-token contract, flip the env var.

**Why:** Keeps the kiosk operational with zero external dependencies (file mode), while making upstream-fetch a flip-switch upgrade.

---

## Resident resolution

**Question:** When a visitor says a resident's name and `find_member` returns exactly one match, should the bot **auto-resolve and continue** or **ask the visitor to confirm**?

**Background:** Earlier prototypes had the bot loop endlessly: visitor says "Tanaji" → bot finds 1 match → bot says "Did you mean Tanaji Kadam?" → visitor says "yes" → bot says "Tanaji Kadam from Tower B?" → visitor says "yes" → … sometimes 3-5 confirmation rounds before moving on. Visitors complained it was painful.

**Research:**
- The system prompt previously said "DO NOT guess" for **multiple** matches but was silent on **single** matches. The model defaulted to confirmation-asking behaviour.
- The roster has 330 unique-name entries (after expansion). Most names are unique → 1 match → no real ambiguity.
- For the rare disambiguation case (multiple matches), Step 5 of the strict-flow gives a single recap-confirm point: "Just to confirm — you're <visitor>, here to see <resident> from <tower>, for <purpose>. Sound right?"

**Decision:** **Single match auto-resolves; no per-step confirmation.** The system prompt's `RESIDENT RESOLUTION` block in [`lib/hooks/useAssistant.js`](../lib/hooks/useAssistant.js) explicitly says:

> **SINGLE MATCH** (exactly one resident returned):
>   Treat it as resolved. Acknowledge ONCE in passing while moving to the next
>   question, e.g. "Visiting <Name> from Tower B — and your name?"
>   Do NOT ask "is that right?" / "can you confirm?" / "is that the one?".
>   Immediately call 'update_visitor_info' with the resolved resident_name.

Backed by a **HARD RULE — NO BACKTRACKING** section that prevents the bot from re-calling `find_member` for the same person, re-asking captured fields, or revisiting a step once `update_visitor_info` has been called.

**The single confirmation point is Step 5** (concierge recap). If the visitor corrects there, the bot can re-resolve a single field — but cannot re-collect the entire flow.

**Reported edge case:** A user noticed that saying "Tanaji" returned only one result, even though the original demo had two Tanajis (`Tanaji from Tower B`, `Tanaji from Tower C`). Investigation: the current `data/member_details.json` only contains **one** Tanaji record (`Tanaji Kadam`). The single-result auto-resolution is working as designed — the data simply has one match. To restore the disambiguation demo, add a second Tanaji record with a different tower to the roster. **This is not a bug**; it's the expected behaviour of the resolution rule combined with the shape of the current dataset.

**What we did NOT do:** revert to the old "always ask to confirm" behaviour, because the looping that caused was a worse failure mode than the rare misresolution Step 5 catches anyway.

---

## Tool-call gating

**Question:** When the bot is mid-tool-call (sent `toolCall`, awaiting `toolResponse`), should we keep streaming microphone audio to Gemini?

**Research:** Documented WS-1008 trigger ([Google Live API forum thread 115182](https://discuss.ai.google.dev/t/websocket-1008-error-operation-is-not-implemented-during-function-calling-in-live-api-gemini-2-5-flash-native-audio-preview-12-2025/115182)): streaming `realtimeInput` while a tool call is unresolved kills the WS. Google forum confirms this.

**Decision:** Track `toolCallPendingRef` in `useAssistant.js`. When `data.toolCall` arrives, set the flag. When our backend returns the result and we forward `toolResponse` back, clear the flag. The mic-forward path checks the flag and pauses while it's true.

**Plus a 5 s watchdog** so a stuck backend tool call doesn't permanently silence the mic.

---

## Model rotation

**Question:** Gemini Live preview models get rotated out roughly every 2–4 months. How do we avoid hard 1008 closes when one is retired?

**Research:** Confirmed via [LiveKit issue #4414](https://github.com/livekit/agents/issues/4414) and Google forum threads — retired model names return:
> Operation is not implemented, or supported, or enabled.

**Decision:** Three-model rotation list in `useAssistant.js`:
```js
const GEMINI_MODELS = [
  'models/gemini-3.1-flash-live-preview',     // primary (newest preview)
  'models/gemini-live-2.5-flash-native-audio',// GA fallback
  'models/gemini-2.5-flash-live-preview',     // half-cascade fallback (most reliable for tools)
];
```

The WS close handler classifies codes:
- `1000` → clean close (no retry).
- `1006` / `1011` → recoverable — exponential backoff retry (max 5).
- `1008` / `1015` / `4xxx` → policy-fatal — rotate to next model in the list. If exhausted, surface a fatal error to the user.

---

## Service-account auth

**Question:** The kiosk frontend authenticates by storing a user-issued JWT (24 h expiry) in `localStorage`. But background jobs on the BACKEND (the periodic member-roster refresh) need a bearer too — and there's no human in the loop. What do we use?

**Decision:** Mirror the existing pattern. Backend stores `KIOSK_AUTH_USER` + `KIOSK_AUTH_PASS` in env, calls `POST /api/login` itself when needed, caches the JWT in memory until ~5 min before the `exp` claim, then auto-renews. See [`lib/server/infrastructure/serviceAuth.cjs`](../lib/server/infrastructure/serviceAuth.cjs).

This avoids introducing a separate "service token" that has to be rotated manually. Same creds the frontend uses, same `/api/login` endpoint, same JWT, just managed server-side with cache + auto-renew.

---

## Audio chunk size

**Question:** What's the right buffer size for the mic AudioWorklet?

**Research:** Google's Live API best-practices guide recommends **20–40 ms chunks**. The original code used 2048 samples = **128 ms** at 16 kHz — 3× the upper bound, hurting first-token latency.

**Decision:** 640 samples = **40 ms** at 16 kHz. Plus zero-copy `postMessage` (transferable `ArrayBuffer`) so we don't pay for serialisation between worklet and main thread.

Net latency saving: ~88 ms per chunk on the mic→Gemini path.

---

## Production logging

**Question:** What's the minimum level of structured logging we need for production debugging?

**Decision:** Pino-based NDJSON with three layers of instrumentation:

1. **HTTP Route Handlers** wrapped in `withLogging(routeName, handler)` — logs `request:in` / `request:out` / `request:error` with full method, URL, headers (sensitive ones redacted), request body, response status, duration, response body. Each request gets a `reqId` echoed as `X-Request-Id` response header for client correlation.
2. **Upstream proxy calls** (`lib/server/proxy.js`) — logs `proxy:upstream:out` / `proxy:upstream:in` with full payloads + timings. Pair with HTTP request logs by reqId.
3. **WebSocket frames** (`lib/server/voiceServer.cjs`) — logs `ws:connect:in`, `ws:auth:*`, `ws:recv`, `ws:send`, `ws:transcript`, `ws:tool_call:start/done/error`, `ws:close`. Audio frames are summarised to byte-count only (never the full base64).

Auto-redaction:
- Headers: `Authorization`, `Cookie`, `X-API-Key`, `Proxy-Authorization`.
- Body fields named `password`, `pass`, `token`, `access_token`, `refresh_token` (anywhere in the JSON tree).

See [06-logging.md](06-logging.md) for the full schema + jq recipes.

---

## Sources cited
- [Next.js 16 custom-server docs](https://nextjs.org/docs/app/guides/custom-server)
- [Next.js 16 release blog](https://nextjs.org/blog/next-16)
- [Next.js Upgrading to v16](https://nextjs.org/docs/app/guides/upgrading/version-16)
- [Gemini Live API capabilities](https://ai.google.dev/gemini-api/docs/live-api/capabilities)
- [Gemini Live API best practices](https://ai.google.dev/gemini-api/docs/live-api/best-practices)
- [Gemini Live API WS reference](https://ai.google.dev/api/live)
- [GitHub: vercel/next.js#58698 — native WS in route handlers](https://github.com/vercel/next.js/discussions/58698)
- [Fly.io: WebSockets with Next.js](https://fly.io/javascript-journal/websockets-with-nextjs/)
- [Forum: WS-1008 during function calling](https://discuss.ai.google.dev/t/websocket-1008-error-operation-is-not-implemented-during-function-calling-in-live-api-gemini-2-5-flash-native-audio-preview-12-2025/115182)
- [LiveKit agents #4414 — retired models 404 on v1beta](https://github.com/livekit/agents/issues/4414)

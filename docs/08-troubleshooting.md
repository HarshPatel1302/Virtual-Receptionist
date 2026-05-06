# 08 — Troubleshooting & operations

> *If something looks broken, look here before assuming it is a new bug.
> Many "bugs" are documented behaviours.*

**Type:** How-to · **Audience:** Anyone debugging

---

## Diagnostic order of operations

When a kiosk misbehaves, run this checklist top-to-bottom. The order is
deliberate — each step rules out a class of problems for the next.

1. **Open DevTools** on the kiosk (`F12` or `Cmd+Opt+I`) and look at the
   **Console**. Almost every problem leaves a `[useAssistant]` line.
2. Check **Network → WS** for the two WebSocket connections:
   - `…/BidiGenerateContent?key=…` to Gemini.
   - `ws://<host>:3001/?token=…` to the Node backend.
3. Hit `GET /health` and confirm `totalMembers > 0`.
4. Check the Node service logs for the most recent line.
5. Check Redis is reachable: `redis-cli -u $REDIS_URL PING` returns
   `PONG`.

If any of these is unhappy, the issue is most likely listed below.

---

## Symptom catalogue

### "0 searchable entries" on boot

**Cause:** the member registry didn't load. Either the file is missing
where the registry expects it, or Redis was empty at the time of boot.

**Fix:**

- **Local dev:** ensure `member_details.json` exists at the **project
  root**. The default `memberRegistry` path is
  `backend/src/member_details.json`, which is **not** the canonical
  location. If the root file is present, `app.js` is configured to read
  it. If you moved files, mirror the JSON.
- **Docker:** the file is excluded by `.dockerignore`. Either:
  - Mount it as a volume in `docker-compose.yml`:
    ```yaml
    volumes:
      - ./member_details.json:/usr/src/app/member_details.json:ro
    ```
  - Or `POST /reload-data` with the JSON body after boot.
- **Redis-first:** if you pre-seed `registry:members:final` in Redis,
  the registry will use that.

### Microphone permission prompt never appears

**Cause:** the user previously denied permission, or the page is on
plain HTTP.

**Fix:**

- Chrome: `chrome://settings/content/microphone` → remove the entry for
  your kiosk URL → reload.
- Production: the page **must** be HTTPS (or `localhost`). Without TLS,
  Chrome silently ignores `getUserMedia`.

### Avatar doesn't lip-sync to the audio

**Cause:** the TalkingHead `streamAudio` call is not receiving 24 kHz
PCM, or the AudioContext has not been resumed.

**Fix:**

- Confirm the bot's audio is actually playing through speakers. If yes
  but the avatar doesn't move, check `[Avatar]` logs — TalkingHead may
  have failed to load the model.
- The first user gesture after page load must `resume()` the
  AudioContext. The "Tap to begin" button is the gesture; if you skip it
  in code, lip-sync silently fails.

### Caption shows tool-call JSON ("`functionCall`", "`{ visitor_name`…")

**Cause:** captions came from `parts[].text` instead of
`outputTranscription`. Should not happen in current code.

**Fix:** verify `useAssistant.js` is on the latest revision —
`appendBotCaption` should only be called from `outputTranscription` /
`outputAudioTranscription`, gated by `isHumanReadable()`. If the leakage
persists, the secondary filter in `CaptionStream.jsx` (`isCleanCaption`)
is your safety net.

### Caption text duplicated ("you with your visitor you with your visitor…")

**Cause:** two WebSockets to Gemini opened concurrently, doubling every
delta. This was the pre-redesign behaviour when the user tapped both
"Begin" and "Tap to speak".

**Fix:** `start()` is idempotent in current code (`isStartingRef`
guard). If you see this on a fresh build, look for:

- A `useEffect` accidentally calling `start()` on every render.
- React StrictMode in dev firing effects twice (not a real bug, but the
  guard makes it harmless).

### Disambiguation picker stays on screen after the visitor picked

**Cause:** `update_visitor_info` arrived with `resident_name` but
neither the ordinal-from-speech nor the name-match path resolved a
candidate. The fallback (first candidate) should have triggered.

**Fix:**

- Check the browser console for the `[useAssistant]` log around the
  tool call.
- Confirm `assistant.userUtterance` actually contains the visitor's
  speech. If empty, `inputTranscription` may not be enabled in the
  Gemini setup — verify `inputAudioTranscription: {}` is in the setup
  payload.

### Avatar speaks the unit number out loud

**Cause:** the system prompt's "NEVER say unit numbers" rule was either
removed, or the model hallucinated.

**Fix:**

- Reload the page so the prompt is re-sent.
- If reproducible, the system prompt may need re-tuning. Check
  `useAssistant.js` for the IDENTITY/STYLE block and verify it matches
  [05 — Voice & AI](./05-voice-and-ai.md#the-system-prompt) verbatim.

### Login page says "Cannot reach the auth server"

**Cause:** the Node API isn't running, or the proxy isn't routing.

**Fix:**

- Verify `node server.js` is up on port 3000.
- Verify `frontend/.env` has `VITE_AUTH_API_BASE=/auth-api`.
- In dev, the Vite dev server (`npm run dev --prefix frontend`)
  proxies `/auth-api` to `localhost:3000` automatically.
- In prod, the same path is served by Express on the same origin.

### `WS Authentication required` close (code 1008)

**Cause:** the JWT in `localStorage.authToken` is missing or expired.

**Fix:**

- Sign in again. The login flow stores a fresh token.
- The frontend automatically dispatches `auth:expired` on token rejection
  and falls back to the login screen — if this isn't happening, the
  WebSocket close code may be obscured by an upstream proxy.

### Gemini WS closes with code 1008

**Cause:** API key invalid, model not enabled for the project, or the
key is on a project that can't access `gemini-2.5-flash-native-audio-preview-12-2025`.

**Fix:**

- Re-check `VITE_GEMINI_API_KEY` (frontend `.env`).
- In Google AI Studio, confirm the key has access to the Generative
  Language API and the specific model.
- Test the key with `curl`:
  ```bash
  curl "https://generativelanguage.googleapis.com/v1beta/models?key=$VITE_GEMINI_API_KEY"
  ```

### `[VisitorLog] Redis not connected`

**Cause:** Redis is unreachable.

**Fix:**

- Verify `REDIS_URL` in `.env` is correct.
- `redis-cli -u $REDIS_URL PING` from the same host.
- For local dev only, set `DISABLE_REDIS=true` to use the in-memory
  fallback. `/api/visitor/logs` will return empty in that mode.

### Photo upload returns 412 / `fallback_visitor.jpg`

**Cause:** the CubeOne upload endpoint refused the file. Could be the
JWT, the field name, or the file format.

**Fix:**

- Inspect the upload network call in DevTools. Look at the response
  body — CubeOne returns a JSON error with the specific reason.
- Common causes: token expired, image too large, wrong field name
  (`cover_image` vs `file`).

### Subtitles overflow into a third line

**Cause:** the inner-div max-height enforcement in `CaptionStream.jsx`
or `shell.css` was removed.

**Fix:** the 2-line cap is implemented as:

```css
.caption-line__text {
  max-height: calc(var(--cap-fz) * var(--cap-lh) * 2);
  overflow: hidden;
}
```

If a 3rd line peeks through, that rule has likely been changed or the
HTML structure (outer `.caption-line` + inner `.caption-line__text`) was
flattened. Restore it.

### Dock animation stutters on screen change

**Cause:** the `slideUp` animation is back on `.action-dock`. The dock
is a fresh DOM node on every screen swap, so a slide-up animation
**replays** every time and feels janky on lower-end kiosks.

**Fix:** `shell.css` should have:

```css
.action-dock { animation: dockFadeIn 180ms var(--ease-linear); }
@keyframes dockFadeIn { from { opacity: 0; } to { opacity: 1; } }
```

Not `kioskSlideUp`.

---

## Operational tasks

### Log out from the kiosk (admin)

Triple-tap the brand mark in the top-left. The Admin overlay opens
with a Log out button.

### End a conversation early

Click the red **End conversation** button in the dock. This calls
`assistant.stop()` and dispatches `RESET`.

### Force a full reset

Triple-tap brand → Admin overlay → Log out, then sign in again. Or
hit `localhost:3000/api/login` with `MOCK_LOGIN=true` to get a fresh
JWT.

### Inspect a visitor session

```bash
redis-cli -u $REDIS_URL GET session:<sessionId>
```

Returns the JSON scratchpad: visitor name, mobile, purpose,
`pendingList`, `member_details`.

### Hot-reload the resident directory

```bash
curl -X POST http://localhost:3000/reload-data \
  -H "Authorization: Bearer $ADMIN_JWT" \
  -H "Content-Type: application/json" \
  -d @member_details.json
```

Returns `{ totalMembers }`. No restart needed.

### Clear today's visitor log (Redis)

```bash
redis-cli -u $REDIS_URL DEL logs:visitors:today
```

Note: this only clears the **set**. Individual `logs:visitor:<id>` keys
will TTL out within 24 hours but persist until then.

### Read the live caption from outside the browser

Captions are not exposed via API. They're a UI-only artifact. If you
need to log them server-side, capture the `tool_call` /
`tool_result` traffic on the WebSocket — the resident-resolution
events are visible there.

---

## When to call for help

If you've been through this page and the issue still doesn't reproduce
locally with a fresh `git pull && npm run install:all`:

1. Capture browser DevTools Console + Network as a HAR file.
2. Capture `node server.js` stdout for the same time window.
3. Note the `member_details.json` size and `totalMembers` from `/health`.

Open an issue with that bundle attached. Almost every "weird" bug we've
hit was diagnosed from those three artefacts.

# 03 — Getting started

> *Your first 15 minutes with the project. Run it on your machine and have
> a real voice conversation with Priya.*

**Type:** Tutorial · **Audience:** New contributors · **Reading time:** ~15 minutes (mostly waiting for `npm install`)

---

## What you'll achieve

By the end of this tutorial you will:

1. Have the backend running on `:3000` and the WebSocket on `:3001`.
2. Have the Vite dev server running on `:5173` with hot reload.
3. Be able to log in to the kiosk UI.
4. Have a real voice conversation with the avatar and see the
   "Visiting: …" tag fill in as you talk.

If anything below fails, jump to [08 — Troubleshooting](./08-troubleshooting.md).

---

## Prerequisites

| Tool | Version | Why |
|---|---|---|
| Node.js | 18 LTS or newer | Required by both backend and Vite |
| npm | 9+ (bundled with Node 18+) | Package management |
| Redis | 7.x | Optional — you can skip it with a flag |
| Docker (optional) | 24+ | Easiest way to get Redis running |
| A modern browser | Chrome 122+ recommended | Microphone + WebSocket support |
| A microphone | any working one | the visitor side of the conversation |

You also need:

- A **Google Gemini API key** — get one at
  <https://aistudio.google.com/apikey>. The free tier is plenty for local
  development.

If you don't want to set up Redis, **skip step 3 below** and use the
`DISABLE_REDIS=true` flag instead.

---

## Step 1 — Clone and install

```bash
git clone <repo-url>
cd cyberone-virtual-receptionist
npm run install:all
```

`install:all` runs `npm install` in the project root **and** in
`frontend/`. It is defined in the root `package.json`.

Expect ~2-3 minutes the first time. You'll see warnings about peer deps
and the deprecated `talisman` packaging — these are not fatal.

---

## Step 2 — Configure environment files

There are **two** `.env` files: one for the backend, one for the frontend.
Copy the examples and fill in the keys.

```bash
cp .env.example .env
cp frontend/.env.example frontend/.env
```

### Backend `.env`

The minimal happy-path config:

```env
# the same secret used by jwt.sign and jwt.verify in dev
JWT_SECRET=any-long-random-string

# accepts any login on POST /api/login (dev only)
MOCK_LOGIN=true

# only needed if you keep the optional /chat text-mode polish
GEMINI_API_KEY=your-key-here

# uncomment one of these:
# (A) you HAVE redis: keep this
REDIS_URL=redis://localhost:6379
# (B) you DON'T have redis: set this instead
# DISABLE_REDIS=true
```

Full reference: [07 — Deployment & configuration](./07-deployment.md#environment-variables).

### Frontend `frontend/.env`

```env
# REQUIRED — same key, used by the browser for the direct Gemini WebSocket
VITE_GEMINI_API_KEY=your-key-here

# leave these as-is for local dev; they route through the local proxy
VITE_AUTH_API_BASE=/auth-api
VITE_VISITOR_API_BASE=/visitor-api

# optional — leave empty for same-origin
VITE_API_BASE=
```

> **Why does the browser get its own Gemini key?**
> Because audio goes from the browser **directly** to Gemini for latency.
> The key is treated like a public key — scope it tight, rate-limit at the
> Google project level, and rotate it on a schedule. See
> [02 — Architecture](./02-architecture.md#why-is-the-audio-path-direct-to-google).

---

## Step 3 — Start Redis (optional)

Easiest with Docker:

```bash
docker run --name kiosk-redis -p 6379:6379 -d redis:7-alpine
```

Or use `docker compose` (which boots the full stack — see step 5b below).

If you skip this step, set `DISABLE_REDIS=true` in `.env` and continue.

---

## Step 4 — Run it

You have two choices: **dev mode** (hot reload, two terminals) or
**production mode** (single process, no hot reload).

### 4a — Dev mode (recommended for active development)

Terminal 1 — backend:

```bash
node server.js
```

You should see:

```
[INFO] Virtual Assistant index built: <N> searchable entries
[INFO] HTTP listening on 0.0.0.0:3000
[INFO] WS listening on 127.0.0.1:3001
```

If `<N>` is `0`, the resident directory didn't load. See
[08 — Troubleshooting](./08-troubleshooting.md#0-searchable-entries-on-boot).

Terminal 2 — frontend:

```bash
npm run dev --prefix frontend
```

Open <http://localhost:5173>. Vite proxies `/auth-api`, `/visitor-api`,
`/tool-execute`, etc., to `localhost:3000` for you.

### 4b — Production-style (single process)

```bash
npm run build           # builds the frontend into frontend/dist
npm start               # boots Express on :3000 + WS on :3001 serving dist/
```

Open <http://localhost:3000>. No hot reload — every UI change requires a
fresh `npm run build`.

---

## Step 5 — Sign in to the kiosk

Two paths exist:

### 5a — Mock login (quick)

If `MOCK_LOGIN=true` is set in `.env`, type **anything** for username and
password and click sign in. The backend issues a real JWT against the dev
secret.

### 5b — CubeOne login (real)

If you have CubeOne staging credentials, leave `MOCK_LOGIN` unset and use
the real username/password. Login goes through the `/auth-api/login` proxy
to the CubeOne society backend, and the returned token is stored as
`localStorage.authToken`.

Either way you should land on the **idle attract** screen with the avatar
saying *"Hi, I'm Priya — tap below to begin."*

---

## Step 6 — Have a conversation

1. Click **Tap to begin**. The dock animates to the listening state. The
   eyebrow says *"Connecting…"* for a fraction of a second, then
   *"Listening"*.
2. Speak: *"I'm here to visit Tanaji."* (Or any name from
   `member_details.json`.)
3. Priya replies:
   - If exactly one match → confirms and asks for your name.
   - If multiple matches → reads them as *"Option one… option two…"*.
4. Try saying *"second one"* — the matching row briefly flashes terracotta
   and the picker dismisses. The dock now shows a `Visiting: <Name>` tag.
5. Continue: name, mobile, purpose. Watch the tags fill in as you speak.
6. After Priya says *"Please wait in the lobby…"* the kiosk takes a quick
   photo (you'll see the camera frame appear), uploads it, and resets to
   the idle screen after a few seconds.

If anything fails, the **browser DevTools console** is your single best
diagnostic. Look for `[useAssistant]` lines — every state change is logged.

---

## Step 7 — Run the tests

```bash
npm test
```

Runs Jest against `backend/tests/`. Suites cover:

- The Fuse.js search index.
- The chat response builder.
- The Express routes (without a real Redis).
- The visitor tool flow end-to-end through `createApp({ data })`.

The frontend currently has no unit tests; the safety net is the Vite
production build (`npm run build --prefix frontend`).

---

## Common first-day questions

**Q: The microphone permission prompt never appears.**
You probably hit "Block" on a previous run. In Chrome:
`chrome://settings/content/microphone` → remove the entry for
`localhost:5173`, refresh.

**Q: Where do photos get saved?**
Two places: locally to `backend/src/public/uploads/`, and (on success)
uploaded to CubeOne. The local copy is mostly a fallback / debugging aid.

**Q: How do I hot-reload backend code?**
There is no `nodemon` script committed. Add one if you like:
`npx nodemon server.js`. Hot reload is intentional only on the frontend.

**Q: My screen is hidden. The redesign assumes a 1080×1920 portrait kiosk?**
The shell is responsive down to phone widths and across to landscape
monitors. Use Chrome DevTools' device toolbar (`Cmd+Shift+M`) and pick
"iPhone 14 Pro" or set a custom 1080×1920 to match the deployment target.

**Q: How do I exit the conversation cleanly?**
Click the red **End conversation** button in the dock. That calls
`assistant.stop()` and dispatches `RESET` to the state machine, which
returns to idle attract.

---

## Where to next

- Build a feature → [04 — Frontend](./04-frontend.md) or [06 — Backend](./06-backend.md)
- Understand the voice pipeline → [05 — Voice & AI](./05-voice-and-ai.md)
- Deploy this thing → [07 — Deployment](./07-deployment.md)
- Something broke → [08 — Troubleshooting](./08-troubleshooting.md)

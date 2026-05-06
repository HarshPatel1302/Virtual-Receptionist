# 02 — Architecture & data flow

**Type:** Explanation · **Audience:** Engineers + AI agents · **Reading time:** ~10 minutes

---

## The two-server, two-channel design

The system is intentionally split into:

- **One backend Node process**, exposing **two listeners**:
  - HTTP server on port `3000` (default)
  - WebSocket server on port `3001` (default), separate `ws.Server` instance
- **One browser tab**, holding **two outbound connections**:
  - Direct WebSocket to **Google Gemini Live** (low-latency audio I/O)
  - WebSocket to **our backend** on `:3001` (tool calls + audio mirror + session bookkeeping)
- **Plus** ordinary HTTP calls to `:3000` for login, visitor registration,
  and CubeOne proxy traffic.

This is not a quirk — it is deliberate. The browser sends audio **directly**
to Gemini so that a single network hop, not three, decides the perceived
latency. The backend stays in the loop only for things it actually owns
(the resident directory, the visitor record, secrets that must not be in the
browser).

---

## Top-level diagram

```mermaid
flowchart TB
    subgraph Browser["Browser (React + Vite)"]
        UI["App.jsx"]
        UA["features/assistant/useAssistant.js"]
        AV["components/Avatar.jsx<br/>(TalkingHead vendor)"]
        APIcli["api/{client,chat,visitor}.js"]
    end

    subgraph Node["Node backend (backend/src)"]
        APP["app.js (Express orchestrator)"]
        HTTP["http/routes + middleware"]
        DOMAIN["domain/<br/>members, chat, tools, visitor"]
        INFRA["infrastructure/<br/>sessionStore, visitorLogStore,<br/>memberRegistry, uploads"]
        WSS["ws/voiceServer.js"]
        PROXY["http/proxy.js<br/>(CubeOne reverse proxy)"]
    end

    subgraph External["External services"]
        GEM["Gemini Live API"]
        REDIS[("Redis")]
        CUBE["CubeOne society + visitor APIs"]
    end

    UI --> UA --> WSS
    UA --> GEM
    UI --> APIcli --> HTTP
    APIcli -->|"/auth-api, /visitor-api"| PROXY --> CUBE
    HTTP --> DOMAIN --> INFRA --> REDIS
    WSS --> DOMAIN
```

Read this diagram from the visitor's perspective:

1. They speak. Audio packets fly from `useAssistant.js` straight to **Gemini**.
2. Gemini decides "I need to look up a resident" and emits a **tool call**
   back to the browser.
3. The browser **forwards** the tool call to **our** WebSocket (`WSS`),
   which runs the search through the **domain** layer.
4. The result comes back over the same WebSocket → the browser → Gemini.
5. Gemini speaks the answer; the avatar lip-syncs it.
6. When all details are gathered, the browser also issues a **visitor
   registration** chain over plain HTTPS (login, photo upload, FCM
   notification). Some of those endpoints live on our Node, others are
   proxied straight to CubeOne.

---

## Layered architecture (backend)

The backend follows a strict **clean-architecture** layering:

```
backend/src/
├── app.js                   # Wiring only. No logic.
├── config/                  # env vars
├── http/
│   ├── proxy.js             # Reverse proxy to CubeOne
│   ├── middleware/          # auth, cors
│   └── routes/              # auth, visitor, chat, admin
├── domain/                  # Pure business logic
│   ├── members/             # search index, name normalisation
│   ├── chat/                # response formatter for /chat
│   ├── tools/               # registry + executor + handlers
│   └── visitor/             # validators
├── infrastructure/          # The only place that talks to the outside world
│   ├── sessionStore.js      # Redis (or in-memory) session cache
│   ├── visitorLogStore.js   # File-backed visitor log
│   ├── memberRegistry.js    # Loads member_details.json into Redis
│   └── uploads.js           # Multer disk storage
└── ws/voiceServer.js        # WebSocket relay
```

**The rules:**

- `domain/` knows nothing about Express, Redis, `fetch`, or the file system.
  It is pure JavaScript and is unit-testable in isolation.
- `infrastructure/` is the **only** place that may talk to Redis, disk, or
  external HTTP services.
- `http/` is plumbing: parse a request → call domain → return a response.
  Each route file is short and boring on purpose.
- `app.js` does no logic itself — it just wires layers together.

Why this matters: when an AI agent is asked to add a feature, it can answer
*"where does this go?"* by checking the rules instead of guessing.

---

## Layered architecture (frontend)

The frontend is split along similar lines:

```
frontend/src/
├── App.jsx                  # Top-level orchestrator
├── main.jsx                 # ReactDOM bootstrap (with StrictMode)
├── api/                     # Thin HTTP wrappers (no UI)
├── features/
│   ├── assistant/           # The voice pipeline (mic → Gemini → avatar)
│   └── auth/                # Login form
├── design/
│   ├── tokens.css           # All design tokens (colours, type, spacing)
│   ├── globals.css          # Resets + kiosk rules
│   ├── theme.jsx            # KioskThemeProvider (day/night, contrast, mode)
│   └── icons.js             # HugeIcons re-exports
├── state/
│   └── kioskMachine.js      # The xstate-shaped FSM
├── components/
│   ├── Avatar.jsx           # Existing 3D avatar (DO NOT MODIFY)
│   ├── Waveform.jsx         # Existing audio visualiser (DO NOT MODIFY)
│   ├── shell/               # Top-level frame (rail, dock, footer, caption)
│   ├── ui/                  # Primitives (Button, Card, Choice, Tag, ...)
│   └── screens/             # One file per logical group of screens
└── talkinghead/             # Vendored 3D avatar lib (DO NOT MODIFY)
```

The same separation-of-concerns rule applies:

- `state/` is **pure**. It is a reducer (`kioskReducer`) plus constants
  (`STATES`, `initialState`, `idleTimeoutFor`).
- `features/assistant/useAssistant.js` is the **only** place that touches
  the microphone, the AudioWorklet, and the Gemini WebSocket. Everything
  else consumes the hook's return value.
- `components/screens/*` are **stateless** with respect to the FSM — they
  receive props and call back to App via `onApproach`, `onPick`, `onStop`,
  etc.
- `App.jsx` is the orchestrator: it owns the state machine, wires the
  assistant to the FSM via `handleToolResult`, and chooses which screen to
  render.

---

## How a real visit flows through the layers

This sequence is the most important picture in the project. It shows how a
single visitor "I'm here to visit Tanaji" turns into a CubeOne record:

```mermaid
sequenceDiagram
    participant V as Visitor (voice)
    participant U as Browser UI
    participant G as Gemini Live
    participant N as Node backend
    participant R as Redis
    participant C as CubeOne APIs

    V->>U: "I'm here to visit Tanaji"
    U->>G: streamed audio chunks
    G-->>U: tool_call find_member("Tanaji")
    U->>N: tool_call (over WebSocket)
    N->>R: lookup index
    N-->>U: member result (1 or many)
    U-->>G: tool_response
    G-->>V: spoken disambiguation OR confirmation
    V->>U: "second one"
    Note over U,G: Browser detects ordinal in inputTranscription
    G-->>U: tool_call update_visitor_info(resident_name=...)
    U->>U: auto-pick disambiguation candidate
    G-->>V: "Could I have your name and mobile number?"
    V->>U: "Harsh Patel, 9876543210"
    G-->>U: tool_call update_visitor_info(visitor_name=..., visitor_mobile=...)
    G-->>V: "And your purpose?"
    V->>U: "Meeting"
    G-->>U: tool_call register_visitor(...)
    U->>N: tool_call register_visitor
    N->>R: persist visit (24h TTL)
    N-->>U: success + trigger_flow="register_visitor"
    U->>U: open camera, capture photo
    U->>C: uploadVisitorImage / createVisitorEntry / addVisitorLog / sendFcmNotification
    G-->>V: "Please wait in the lobby..."
```

A couple of subtle points worth highlighting:

- The **disambiguation auto-pick** is driven by the visitor's own speech,
  not by what Gemini says. The browser scans `inputTranscription` for
  ordinal words ("second", "the second one", "option 2") and pre-records
  which candidate index was meant. When `update_visitor_info` lands the
  state machine uses that index instead of trying to match the bot's
  string. This is the only reliable way to disambiguate identical-name
  candidates ("Tanaji" × 2). See [05 — Voice & AI](./05-voice-and-ai.md)
  and [09 — Context for agents](./09-context-for-agents.md) for the full
  story.
- The **photo capture** happens **after** `register_visitor` succeeds,
  driven by the `trigger_flow` field returned by the tool result. It is
  done with `getUserMedia` + a hidden canvas, not by uploading the camera
  stream.
- The **CubeOne calls** are issued from the browser via the proxy paths
  `/auth-api/*` and `/visitor-api/*` to bypass CORS.

---

## Why is the audio path direct to Google?

Two answers — one technical, one practical.

**Technical:** Gemini Live exposes a `BidiGenerateContent` WebSocket that
accepts 16-kHz PCM and returns 24-kHz PCM. Round-trip latency is dominated
by network hops. Going *browser → backend → Gemini → backend → browser*
adds two network hops compared to *browser → Gemini → browser*. On a real
office Wi-Fi, that is the difference between an avatar that feels
"present" and one that feels "laggy".

**Practical:** the API key in the browser is scoped to the Generative
Language API only. Treat it like a public key — rotate it, rate-limit it
at the Google project level, but do not pretend it can be hidden. If you
need to hide the key, you must accept the higher latency and proxy through
the backend; that is a future evolution, not the current design.

---

## Where Redis fits

Redis plays **three** roles:

| Key | What's in it | TTL | Owner |
|---|---|---|---|
| `registry:members:final` | Full `member_details.json` payload | none | `infrastructure/memberRegistry.js` |
| `session:<sessionId>` | Per-conversation scratchpad (visitor name, mobile, purpose, pendingList of disambiguation matches, picked member) | 1 hour | `infrastructure/sessionStore.js` |
| `logs:visitor:<id>` + `logs:visitors:today` (set) | Recent visitor entries for `/api/visitor/logs` | 24 hours | `domain/tools/handlers/handleRegisterVisitor.js` |

You can run the kiosk **without** Redis by setting `DISABLE_REDIS=true`.
Sessions then live in process memory and are lost on restart. The visitor
log endpoint becomes useless in that mode (it requires Redis), but the
voice flow itself works end-to-end. This is intentional — the kiosk must
boot even if Redis is down for a few seconds during deployment.

---

## Where CubeOne fits

CubeOne is the building's society-management platform — the thing that
holds the **real** record of who entered the building, who notified whom,
and what time. Our kiosk is a thin client that:

- **Reads** the resident directory from a snapshot we deploy with the
  kiosk (`member_details.json`). This is intentional: we cannot have the
  conversation block on a flaky external API every time someone says a
  name.
- **Writes** the finished visit through the CubeOne visitor APIs at the
  end (photo upload, entry creation, log row, FCM push to the host).

The two CubeOne hosts are reached through reverse proxies:

| Browser path | Forwards to |
|---|---|
| `/auth-api/*` | `https://societybackend.cubeone.in/api/*` |
| `/visitor-api/*` | `https://stggateapi.cubeone.in/api/*` |

The proxies live in `backend/src/http/proxy.js` and exist purely so the
browser can call CubeOne without CORS errors during local development.
In production they are still in the path because the browser's own
`Origin` header doesn't match CubeOne's allow-list.

---

## Where to next

- Run it on your machine → [03 — Getting started](./03-getting-started.md)
- Read the voice pipeline in detail → [05 — Voice & AI](./05-voice-and-ai.md)
- Frontend file-by-file → [04 — Frontend](./04-frontend.md)
- Backend file-by-file → [06 — Backend](./06-backend.md)

# CyberOne Virtual Receptionist

> A friendly, talking 3D avatar named **Priya** who greets visitors at the gate, finds the resident they want to meet, captures their details, takes a photo, and notifies the resident — all by voice, in real time.

This README is written for everyone — whether you write code for a living or you just want to know what this project is and how to run it.

---

## 📚 Full documentation

The complete knowledge base lives in **[`docs/`](./docs/README.md)**, organised
[Diátaxis-style](https://diataxis.fr/). Start there for anything beyond the
quick-start; the docs cover the whole project end-to-end and are written for
both humans and AI coding agents.

**Agents (Claude, Cursor, Composer):** also read **[`claude.md`](./claude.md)** at
the repo root for a condensed orientation, mandatory rules, and where to edit.

| | Document | When to read |
|---|---|---|
| 01 | [Overview](./docs/01-overview.md) | First time hearing about the project |
| 02 | [Architecture & data flow](./docs/02-architecture.md) | Want the whole picture in one go |
| 03 | [Getting started](./docs/03-getting-started.md) | Run it on your own machine |
| 04 | [Frontend reference](./docs/04-frontend.md) | Working on the UI |
| 05 | [Voice pipeline & AI](./docs/05-voice-and-ai.md) | Working on the assistant / Gemini Live |
| 06 | [Backend reference](./docs/06-backend.md) | Working on the Node service / API |
| 07 | [Deployment & configuration](./docs/07-deployment.md) | Shipping to a real building |
| 08 | [Troubleshooting](./docs/08-troubleshooting.md) | Something looks broken |
| 09 | [Context for AI agents](./docs/09-context-for-agents.md) | **Read this first if you are an AI agent or future maintainer** |

The rest of this file is the project's quick reference.

---

## Table of contents

1. [What is this?](#1-what-is-this)
2. [How it works in 30 seconds](#2-how-it-works-in-30-seconds)
3. [Tech stack](#3-tech-stack)
4. [Project structure](#4-project-structure)
5. [Quick start (5 minutes)](#5-quick-start-5-minutes)
6. [Configuration](#6-configuration)
7. [Running the project](#7-running-the-project)
8. [How a visit actually flows](#8-how-a-visit-actually-flows)
9. [Architecture deep-dive](#9-architecture-deep-dive)
10. [API reference](#10-api-reference)
11. [Tests](#11-tests)
12. [Troubleshooting](#12-troubleshooting)
13. [Glossary](#13-glossary)

---

## 1. What is this?

Imagine the **lobby of a residential society**. Instead of a human receptionist, there is a screen showing a 3D avatar. A delivery person or a guest walks up and says:

> *“Hi, I’m here to meet Mr. Sharma in flat A-101.”*

The avatar replies in a natural voice, asks for the visitor’s name and phone number, takes a quick photo, sends a notification to Mr. Sharma’s app, and tells the visitor to wait in the lobby.

This repository contains everything that makes that experience work — the avatar, the voice conversation, the resident lookup, the photo capture and the integration with CubeOne’s society backend.

**One-line summary:** *a voice-first, AI-powered virtual receptionist for residential societies.*

---

## 2. How it works in 30 seconds

```mermaid
flowchart LR
    V["Visitor speaks"] --> Mic["Browser microphone"]
    Mic --> Gemini["Google Gemini Live<br/>(voice + tools)"]
    Gemini -- "tool calls" --> API["Local Node API<br/>(member search + visitor flow)"]
    API --> Redis[("Redis<br/>members + sessions")]
    API --> CubeOne["CubeOne society APIs<br/>(real visitor record + notification)"]
    Gemini --> Avatar["3D avatar speaks back<br/>(lip-synced)"]
    Mic -.->|"camera frame"| Photo["Visitor photo"]
    Photo --> CubeOne
```

- The **browser** captures voice and sends it straight to Google’s Gemini Live model.
- Gemini decides what to do and **calls our backend** to look up residents or save the visit.
- The **avatar** speaks Gemini’s reply with natural lip-sync.
- When all details are gathered, the camera **takes a photo** and the visit is registered with CubeOne.

You don’t need to know the details to use the app — just open the page, click *Start Assistance*, and talk.

---

## 3. Tech stack

| Layer | Technology | Why it’s here |
|---|---|---|
| Voice + brains | Google Gemini 2.5 Flash Native Audio | Realtime speech-to-speech with tool calling |
| 3D avatar | Three.js + a vendored TalkingHead module | Lip-synced character on screen |
| Frontend | React (Vite) | Modern, fast UI |
| Backend | Node.js + Express | API + tool execution + WebSocket relay |
| Realtime channel | WebSockets (`ws`) | Audio + tool messages between browser and server |
| Search | Fuse.js + Double Metaphone | Fuzzy + phonetic resident name lookup |
| Cache & sessions | Redis | Resident registry + per-visitor conversation state |
| Auth | JWT (with optional opaque-token pass-through) | Secure API calls |
| Container | Docker + Docker Compose | One-command deploy |

---

## 4. Project structure

```text
cyberone-virtual-receptionist/
├── server.js                        # Process entry — boots Express + WebSocket
├── package.json                     # Backend deps + npm scripts
├── jest.config.js                   # Test runner config
├── member_details.json              # Resident directory (seeds Redis on startup)
├── docker-compose.yml               # API + Redis services
├── Dockerfile                       # Production image
│
├── backend/
│   ├── src/
│   │   ├── index.js                 # Public barrel: { createApp, createVoiceWss }
│   │   ├── app.js                   # Express orchestrator (wiring only)
│   │   ├── config/env.js            # JWT_SECRET, allowed origins, opaque-token flag
│   │   ├── http/
│   │   │   ├── proxy.js             # CubeOne reverse proxy (CORS bypass)
│   │   │   ├── middleware/          # auth, cors
│   │   │   └── routes/              # auth, visitor, chat, admin
│   │   ├── domain/                  # Pure business logic (no Express, no Redis)
│   │   │   ├── members/memberIndex.js
│   │   │   ├── chat/responseBuilder.js
│   │   │   ├── tools/{registry,executor}.js + handlers/
│   │   │   └── visitor/validators.js
│   │   ├── infrastructure/          # Real-world side-effects
│   │   │   ├── sessionStore.js
│   │   │   ├── visitorLogStore.js
│   │   │   ├── memberRegistry.js
│   │   │   └── uploads.js
│   │   └── ws/voiceServer.js        # WebSocket voice + tool relay
│   └── tests/                       # Jest behavior tests
│
├── frontend/
│   ├── index.html, vite.config.js
│   └── src/
│       ├── App.jsx, main.jsx        # App shell
│       ├── api/                     # client.js, chat.js, visitor.js
│       ├── features/
│       │   ├── auth/Login.jsx
│       │   └── assistant/useAssistant.js
│       ├── components/              # Avatar, Waveform
│       └── talkinghead/             # Vendored 3D avatar lib
│
├── scripts/                         # Smoke-test scripts (HTTP only)
└── public/uploads/                  # Static-served visitor photos
```

> **Reading guide:** business logic lives in `backend/src/domain`. Anything that touches the network, disk, or Redis lives in `backend/src/infrastructure`. The `http/` folder is just plumbing.

---

## 5. Quick start (5 minutes)

### Prerequisites

- **Node.js 18+** and **npm**
- **Redis** running locally or accessible at a URL
- A **Google Gemini API key** — [get one here](https://aistudio.google.com/apikey)

### 1. Install

```bash
git clone <repo-url>
cd cyberone-virtual-receptionist
npm run install:all      # installs root + frontend deps
```

### 2. Add environment files

Copy the examples and fill in the secrets:

```bash
cp .env.example .env
cp frontend/.env.example frontend/.env
```

Edit both files (see [Configuration](#6-configuration) below).

### 3. Run it

```bash
npm run build            # build the frontend once
npm start                # boots Express on :3000 + WebSocket on :3001
```

Open [http://localhost:3000](http://localhost:3000), log in, click **Start Assistance**, and speak.

> **No Redis?** Set `DISABLE_REDIS=true` in `.env` and the app will fall back to in-memory storage (good for trying it out, not for production).

---

## 6. Configuration

### Backend (`./.env`)

| Variable | Required | Default | What it does |
|---|---|---|---|
| `PORT` | no | `3000` | HTTP port for the API and the built UI |
| `WS_PORT` | no | `3001` | WebSocket port for voice + tool relay |
| `HOST` | no | `0.0.0.0` | Bind address (keep `0.0.0.0` inside Docker) |
| `JWT_SECRET` | yes (prod) | dev fallback | Signing key for login tokens |
| `ACCEPT_OPAQUE_TOKENS` | no | `true` | Allow CubeOne tokens we can’t verify locally |
| `ALLOWED_ORIGINS` | no | localhost + virtualrp | Comma-separated CORS allow-list |
| `GEMINI_API_KEY` | yes (chat polish) | — | Used only for the optional text reply polish |
| `REDIS_URL` | no | `redis://localhost:6379` | Where to find Redis |
| `DISABLE_REDIS` | no | `false` | Skip Redis entirely (local dev) |
| `MOCK_LOGIN` | no | `false` | Accept any username/password against `/api/login` |

### Frontend (`./frontend/.env`)

| Variable | What it does |
|---|---|
| `VITE_GEMINI_API_KEY` | Browser-side key used to open the Gemini Live WebSocket |
| `VITE_AUTH_API_BASE` | Auth API base — leave as `/auth-api` to use the local proxy |
| `VITE_VISITOR_API_BASE` | Visitor API base — leave as `/visitor-api` for the proxy |
| `VITE_API_BASE` | Local Node API base (leave empty for same-origin) |
| `VITE_WS_URL` | Optional override for the assistant WebSocket URL |

> **Why a key in the browser?** Gemini Live uses a direct WebSocket from the browser for the lowest possible audio latency. Treat this key like a public key, scope it to the Generative Language API, and rotate it on a schedule.

---

## 7. Running the project

### Development (hot-reload UI)

```bash
# Terminal 1 — API + WebSocket
node server.js

# Terminal 2 — Vite dev server with proxy to :3000
npm run dev --prefix frontend
```

UI: [http://localhost:5173](http://localhost:5173)

### Production (single build, single process)

```bash
npm run build
npm start
```

UI is served from the same Express on `:3000`.

### Docker Compose (API + Redis)

```bash
docker compose up --build
```

Compose starts the Node service on `:3000`/`:3001` and Redis on `:6379` with a persistent volume.

---

## 8. How a visit actually flows

A real conversation, as it travels through the system:

```mermaid
sequenceDiagram
    participant V as Visitor (voice)
    participant U as Browser UI
    participant G as Gemini Live
    participant N as Node backend
    participant R as Redis
    participant C as CubeOne APIs

    V->>U: "I'm here to meet Mr. Sharma"
    U->>G: streamed audio
    G-->>U: tool_call find_member("Sharma")
    U->>N: tool_call (over WebSocket)
    N->>R: lookup index
    N-->>U: member result
    U-->>G: tool_response
    G-->>V: spoken confirmation, asks for visitor name
    V->>U: gives name + mobile
    G-->>U: tool_call register_visitor(...)
    U->>N: tool_call
    N->>R: persist visit record (24h TTL)
    N-->>U: success + trigger_flow="register_visitor"
    U->>U: open camera, capture frame
    U->>C: upload photo, create entry, log visit, send FCM
    G-->>V: "Please wait in the lobby..."
```

### State machine on the UI side

```mermaid
stateDiagram-v2
    [*] --> SignedOut
    SignedOut --> SignedIn: login success
    SignedIn --> Listening: Start Assistance
    Listening --> Identifying: visitor speaks
    Identifying --> Confirming: find_member result
    Confirming --> Capturing: register_visitor success
    Capturing --> Notifying: photo + CubeOne calls
    Notifying --> SignedIn: registration complete (auto reload)
    Listening --> SignedIn: Stop Assistance
```

---

## 9. Architecture deep-dive

```mermaid
flowchart TB
    subgraph Browser["Browser (React + Vite)"]
        UI["App.jsx"]
        UA["features/assistant/useAssistant.js"]
        AV["components/Avatar.jsx<br/>(TalkingHead vendor)"]
        API["api/{client,chat,visitor}.js"]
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
    UI --> API --> HTTP
    API -->|"/auth-api, /visitor-api"| PROXY --> CUBE
    HTTP --> DOMAIN --> INFRA --> REDIS
    WSS --> DOMAIN
```

**Layering rules** (the “clean” bit):

- `domain/` knows nothing about Express, Redis, or `fetch`. It is pure logic and is unit-testable in isolation.
- `infrastructure/` is the *only* place that talks to Redis, the file system, or external HTTP services.
- `http/` is glue: parse a request → call domain → return a response. Each route file is short and boring on purpose.
- `app.js` does no logic itself — it wires everything together.

---

## 10. API reference

> All paths are relative to the Node server (default `http://localhost:3000`).

### Public

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/health` | Liveness probe + indexed-member count |
| `POST` | `/chat` | Text chat fallback (no audio) |
| `GET` | `/tools` | Tool schemas advertised to Gemini |

### Auth-protected (`Authorization: Bearer <jwt>`)

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/login` | Returns a JWT (mock-friendly via `MOCK_LOGIN=true`) |
| `POST` | `/tool-execute` | Run a tool (`find_member`, `register_visitor`, `update_visitor_info`) |
| `POST` | `/api/visitor/uploadFile` | Upload visitor photo (multer field `file`) |
| `POST` | `/api/visitor/entry` | Create a visitor entry id |
| `POST` | `/api/visitor/log` | Persist a visit log row |
| `POST` | `/api/visitor/sendFcmNotification` | Notify the resident |
| `GET`  | `/api/visitor/logs` | Last 24 h of visits (Redis-backed) |
| `POST` | `/reload-data` | Re-seed the member registry |
| `POST` | `/session/cleanup` | Evict a single voice session |
| `POST` | `/api/v1/upload-cover` | Frontend-friendly photo upload (field `cover_image`) |

### CORS-bypass proxies (dev convenience)

| Path prefix | Target |
|---|---|
| `/auth-api/*` | `https://societybackend.cubeone.in/api/*` |
| `/visitor-api/*` | `https://stggateapi.cubeone.in/api/*` |

### WebSocket (`ws://<host>:WS_PORT/?token=<jwt>`)

| Direction | `type` | Meaning |
|---|---|---|
| client → server | `audio` | Base64 PCM/Opus audio chunk |
| client → server | `tool_call` | Forwarded from Gemini |
| client → server | `selection` | Disambiguation pick (1–9) |
| server → client | `speaker_status` | Diarization status (always primary today) |
| server → client | `tool_result` | Result for a previous `tool_call` |
| server → client | `selection_result` | Detailed picked record |

---

## 11. Tests

```bash
npm test
```

Runs Jest against `backend/tests/`. Suites cover the search index, response formatting, the Express routes, and the visitor tool flow end-to-end through `createApp({ data })` (no real Redis required).

The frontend ships with no unit tests today; the safety net is the Vite production build (`npm run build --prefix frontend`).

---

## 12. Troubleshooting

| Symptom | Likely cause | Fix |
|---|---|---|
| `0 searchable entries` on boot | `member_details.json` missing or Redis empty | Drop the file at the project root and restart, or `POST /reload-data` with a JSON body |
| `WS Authentication required` in console | Missing/expired `authToken` in localStorage | Log in again; the UI auto-clears bad tokens |
| `Cannot reach the auth server` on the login page | API not running, or CORS blocked the direct CubeOne call | Use the proxy: leave `VITE_AUTH_API_BASE=/auth-api` and start the Node API on `:3000` |
| Gemini WS closes with code 1008 | API key invalid or model not enabled for the project | Re-check `VITE_GEMINI_API_KEY` and Gemini API access |
| `[VisitorLog] Redis not connected` | Redis unreachable | Start Redis, set `REDIS_URL`, or `DISABLE_REDIS=true` for local-only |
| Photo upload returns `412/fallback_visitor.jpg` | CubeOne upload endpoint refused the file | Inspect the upload service response in the browser network tab — token or cover image issue |

---

## 13. Glossary

- **Avatar** — the 3D character on the screen (Priya). Rendered with Three.js, lip-synced to Gemini’s audio.
- **Gemini Live** — Google’s realtime speech-to-speech model. We use the `BidiGenerateContent` WebSocket.
- **Tool call** — when the model decides it needs data and asks our backend, e.g. `find_member("Sharma")`.
- **Member registry** — the searchable list of residents loaded from `member_details.json` and cached in Redis.
- **Session** — a per-visitor scratchpad used by the conversation (visitor name, mobile, pending list, etc.).
- **CubeOne** — the society management platform we hand the visit off to (real entry creation, FCM notification).
- **Proxy routes** — `/auth-api/*` and `/visitor-api/*`. They exist so the browser can call CubeOne without CORS errors during local development.

---

That’s the whole thing. Code lives in `backend/` and `frontend/`; configuration lives in `.env` files; behavior is verified by `npm test`. Everything else is documentation, scripts, or vendor code.

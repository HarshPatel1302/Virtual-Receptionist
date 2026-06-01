# CyberOne Virtual Receptionist — Stakeholder Project Overview

**Document version:** 1.0  
**Project:** CyberOne Virtual Receptionist (lobby kiosk)  
**Audience:** Senior stakeholders, project reviewers, deployment administrators  
**Last updated:** May 2026

---

## Table of Contents

1. [Executive Summary](#1-executive-summary)
2. [Part A — Technical & API Reference](#2-part-a--technical--api-reference)
3. [Part B — Visitor / Client Experience Guide](#3-part-b--visitor--client-experience-guide)
4. [Part C — Admin & Office Deployment Guide](#4-part-c--admin--office-deployment-guide)
5. [Appendix](#5-appendix)

---

## 1. Executive Summary

### 1.1 What This Product Is

The **CyberOne Virtual Receptionist** is a voice-first lobby kiosk deployed at the CyberOne IT-park entrance. Visitors walk up to a touchscreen panel, tap once to begin, and speak with **Priya** — an on-screen AI concierge who guides them through visitor registration in a natural conversation.

The kiosk handles the full check-in journey without requiring a human receptionist at the desk:

- Identifies which resident or tenant the visitor is here to see
- Captures the visitor's name, mobile number, and purpose of visit
- Confirms all details in a single recap
- Takes a visitor photo for the pass
- Registers the visit with the building's gate system and notifies the host

The experience is designed for a premium commercial building: calm, professional, brief, and efficient — like a five-star hotel doorman rather than a chatbot.

### 1.2 Who It Serves

| Role | How they interact |
|------|-------------------|
| **Visitor** | Walks up to the kiosk, taps "Tap to begin", speaks with Priya, looks at the camera for a photo, waits in the lobby |
| **Kiosk attendant** | Logs in at the start of a shift using society credentials; the kiosk is then ready for visitors |
| **Building admin / IT** | Deploys the application, maintains the member roster, configures environment variables, monitors health |
| **Resident / host** | Receives a push notification (FCM) or SMS when a visitor checks in — no direct kiosk interaction |

### 1.3 High-Level Architecture

The application is a **single Next.js 16 process** — there is no separate frontend and backend. One Node.js server (`node server.js`) serves the web UI, all HTTP API routes, and a dedicated WebSocket relay for voice-tool execution.

```mermaid
flowchart TB
  subgraph kiosk [Kiosk Browser — Chrome/Chromium]
    UI[React UI + Avatar]
    Mic[Microphone AudioWorklet]
    Cam[Camera]
    UI --> Mic
    UI --> Cam
  end

  subgraph google [Google Cloud]
    Gemini[Gemini Live API — Voice AI]
  end

  subgraph app [Single Node.js Process — server.js]
    HTTP[Next.js HTTP — Port 3000]
    WS[Voice WebSocket Relay — Port 3001]
    Redis[(Redis)]
    HTTP --> Redis
    WS --> Redis
  end

  subgraph upstream [CubeOne Upstream Services]
    Auth[societybackend.cubeone.in — Auth]
    Gate[gateapi.cubeone.in — Visitor/Gate]
    Meet[meetservice.cubeone.in — Photo Upload]
  end

  Mic -->|"WSS direct — voice audio"| Gemini
  Gemini -->|"tool calls + TTS audio"| UI
  UI -->|"WSS tool_call / tool_result"| WS
  UI -->|"HTTPS page + API"| HTTP
  HTTP -->|"proxy /auth-api/*"| Auth
  HTTP -->|"proxy /visitor-api/*"| Gate
  HTTP -->|"proxy /api/meet-service/upload-cover"| Meet
```

**Key architectural decisions:**

- **Voice goes direct to Google.** The browser opens a WebSocket directly to Gemini Live for low-latency speech. This traffic does not pass through our server.
- **Tool execution goes through our server.** When Priya needs to look up a resident or register a visitor, the browser forwards the tool call to our WebSocket relay on port 3001, which runs the logic server-side and returns the result.
- **Registration APIs go through our HTTP proxy.** After photo capture, the browser calls visitor entry, logging, and notification APIs via same-origin proxies that forward to CubeOne's gate backend.

### 1.4 Technology Stack Summary

| Layer | Technology |
|-------|------------|
| Application framework | Next.js 16 (App Router, Turbopack) |
| Runtime | Node.js 20.9+ |
| Voice AI | Google Gemini Live (native audio) |
| Avatar | TalkingHead (WebGL lipsync) or animated orb |
| Member search | Fuse.js + phonetic matching (Double Metaphone) |
| Session/cache store | Redis 7+ |
| Logging | Pino (structured NDJSON in production) |
| Deployment | Self-hosted VM or Docker (not Vercel — custom server required) |

### 1.5 Production URLs (Current Deployment)

| Service | URL |
|---------|-----|
| Kiosk (production) | `https://virtualrp.cubeone.in` |
| Society auth backend | `https://societybackend.cubeone.in/api` |
| Gate / visitor backend | `https://gateapi.cubeone.in/api` |
| Meet-service (photo upload) | `https://meetservice.cubeone.in/api/v1/upload-cover` |

---

## 2. Part A — Technical & API Reference

This section describes every integration point in the system: when each API is called, what data flows through it, and why it exists. It is organized by **session lifecycle phase** so the timing is clear.

### 2.1 Ports and Processes

| Port | Protocol | Role |
|------|----------|------|
| **3000** | HTTP/HTTPS | Next.js — serves the kiosk UI and all Route Handlers under `/api/*` |
| **3001** | WebSocket | Voice/tool relay — executes `find_member`, `register_visitor`, etc. |
| **6379** | TCP | Redis — sessions, member roster cache, visitor logs |

The application must **not** be started with `next start`. It must use `npm start` (which runs `node server.js`) because the custom server also binds the WebSocket relay.

### 2.2 External Services

| Service | Base URL | Purpose in this project |
|---------|----------|-------------------------|
| **Google Gemini Live** | `wss://generativelanguage.googleapis.com/...` | Real-time voice conversation with Priya (speech in, TTS audio out, tool call detection) |
| **Society backend** | `https://societybackend.cubeone.in/api` | Kiosk attendant login (Keycloak JWT); optional upstream member roster fetch |
| **Gate API** | `https://gateapi.cubeone.in/api` | Visitor entry creation, check-in log, FCM/SMS host notification |
| **Meet-service** | `https://meetservice.cubeone.in/api/v1/upload-cover` | Visitor photo upload to S3 |
| **Redis** | Configurable (`REDIS_URL`) | Session state, member roster cache, visitor log set |

### 2.3 API Call Timeline — Full Session Lifecycle

The table below lists every network call in chronological order from server boot through visitor session completion.

#### Phase 0 — Server Boot & Operations

| When | API / Connection | Method | Auth | Purpose |
|------|------------------|--------|------|---------|
| Server starts | Internal: load `data/member_details.json` → Redis → Fuse.js index | — | — | Build searchable member roster (~330 entries) |
| Ops healthcheck | `GET /health` (alias `/api/health`) | GET | None | Returns `{ status: "ok", totalMembers: N }` — confirms roster is loaded |
| Periodic refresh (optional) | Internal: `reloadMemberData()` | — | — | Re-reads roster if `MEMBERS_REFRESH_INTERVAL_MS` is set (recommended: 600000 ms = 10 min) |
| Admin roster update | `POST /reload-data` | POST | Bearer JWT | Push new roster JSON or force re-read from disk |
| Admin cache clear | `POST /admin/clear-member-cache` | POST | Bearer JWT | Drop Redis member cache keys |

**Health check example:**

```bash
curl -s https://virtualrp.cubeone.in/health
# → {"status":"ok","totalMembers":330}
```

#### Phase 1 — Kiosk Attendant Login (Before Visitors Can Use the Kiosk)

| When | API | Method | Auth | Request | Response |
|------|-----|--------|------|---------|----------|
| Attendant opens kiosk, enters credentials | `POST /auth-api/login` → proxied to `societybackend.cubeone.in/api/login` | POST | None | `{ username, password }` | `{ data: { access_token, company_id } }` |

The access token is stored in the browser's `localStorage` as `authToken`. All subsequent authenticated calls (visitor registration, WebSocket connection) include `Authorization: Bearer <token>`.

**Note:** In development, `MOCK_LOGIN=true` bypasses real auth and returns a mock JWT. This must be `false` in production.

#### Phase 2 — Visitor Session Start (Visitor Taps "Tap to Begin")

Three connections open simultaneously when the visitor begins:

| When | API / Connection | Method | Auth | Purpose |
|------|------------------|--------|------|---------|
| Session start | `GET /tools` | GET | None | Fetches tool schema definitions (`find_member`, `update_visitor_info`, `register_visitor`) for Gemini function calling |
| Session start | **WSS → Gemini Live** (`generativelanguage.googleapis.com`) | WebSocket | API key in URL | Opens bidirectional voice channel — mic audio in, TTS audio + transcriptions + tool calls out |
| Session start | **WSS → App relay** (`ws://host:3001?token=<JWT>`) | WebSocket | JWT query param | Opens tool execution relay — browser forwards Gemini tool calls here for server-side execution |

**Gemini Live setup payload includes:**
- Model (tries in order: `gemini-3.1-flash-live-preview`, `gemini-live-2.5-flash-native-audio`, `gemini-2.5-flash-live-preview`)
- System instruction (Priya persona + 6-step flow rules)
- Tool function declarations from `/tools`
- Audio generation config (voice: Laomedeia)
- Input/output audio transcription enabled

**App WebSocket on connect sends:**
```json
{ "type": "speaker_status", "is_primary": true, "speaker": "ALWAYS_PRIMARY" }
```

#### Phase 3 — Steps 1–4: Conversation & Data Capture (WebSocket Tool Calls)

During the voice conversation, Priya calls server-side tools via the WebSocket relay. The browser receives a `toolCall` from Gemini, forwards it to port 3001, receives a `tool_result`, and sends it back to Gemini as a `toolResponse`.

##### Step 1 — Resident Lookup

| When | Message | Params | Server action | Result |
|------|---------|--------|---------------|--------|
| Visitor says a resident name | WS `tool_call: find_member` | `{ name: "Tanaji" }` | Fuse.js search on member index (min 3 chars) | Single match, multiple matches, or no match |

**Possible `find_member` results:**

| Outcome | Response shape | What happens next |
|---------|----------------|-------------------|
| Single match | `{ success: true, data: { name, unit_id, member_ids, building_unit, mobile_number }, confidence }` | Priya acknowledges and moves to Step 2 — no extra confirmation |
| Multiple matches | `{ success: true, multiple: true, count: N, data: [...] }` | Priya reads numbered options by tower; UI shows disambiguation screen |
| No match | `{ success: false, message: "..." }` | Priya asks to spell name or give tower; one retry; then directs to human desk |

Immediately after resolving the resident:
| When | Message | Params | Purpose |
|------|---------|--------|---------|
| Resident resolved | WS `tool_call: update_visitor_info` | `{ resident_name: "Tanaji Kadam" }` | Locks resident field; UI shows "Visiting: Tanaji Kadam" tag |

##### Steps 2–4 — Visitor Details

| Step | When | Message | Params | UI effect |
|------|------|---------|--------|-----------|
| 2 — Name | Visitor gives real name | WS `tool_call: update_visitor_info` | `{ visitor_name: "Rohan" }` | "Name: Rohan" tag appears |
| 3 — Mobile | Visitor gives 10-digit number | WS `tool_call: update_visitor_info` | `{ visitor_mobile: "9876543210" }` | "Phone: 9876543210" tag appears |
| 4 — Purpose | Visitor states reason | WS `tool_call: update_visitor_info` | `{ purpose: "Meeting" }` | "Purpose: Meeting" tag appears |

**Mobile validation rules (server-side):**
- Must be exactly 10 digits
- Must start with 6, 7, 8, or 9 (Indian mobile)
- Dummy numbers like `1111111111` are rejected

**Purpose values accepted by `register_visitor` tool schema:** `Meeting` or `Delivery` (Priya may phrase purpose freely in conversation, but the tool enum is restricted).

##### Disambiguation (if multiple residents match)

| When | Message | Params | Purpose |
|------|---------|--------|---------|
| Visitor picks an option (voice or tap) | WS `tool_call: update_visitor_info` | `{ resident_name: "chosen name" }` | Resolves disambiguation |
| Visitor taps option on screen | WS `selection` | `{ number: 2 }` | Server picks from `session.pendingList` by index |

The UI also detects ordinal speech ("option two", "the second one", "2") client-side while on the disambiguation screen.

#### Phase 4 — Step 5: Verbal Confirmation

No API calls during Step 5. Priya recaps verbally:

> "Just to confirm — you're Rohan, here to see Tanaji from Tower B, for a meeting. Sound right?"

If the visitor corrects one field, Priya calls `update_visitor_info` with only that field and re-confirms briefly. This is the **only** point where captured data can be corrected.

#### Phase 5 — Step 6: Photo Announcement & Registration Trigger

| When | Message | Params | Server action |
|------|---------|--------|---------------|
| After visitor confirms recap; Priya speaks photo line | WS `tool_call: register_visitor` | `{ visitor_name, visitor_mobile, purpose, member_id, coming_from? }` | Validates all fields; writes Redis visitor log; **waits 5.5 seconds** before returning result (so Priya's closing line doesn't talk over the countdown) |

**Server response:**
```json
{
  "success": true,
  "trigger_flow": "register_visitor",
  "visitor_info": { "visitor_name", "visitor_mobile", "purpose" },
  "member_info": { "name", "member_ids", "building_unit", ... },
  "message": "Registration initiated"
}
```

This triggers the client-side photo capture flow (see Part B).

#### Phase 6 — Post-Photo Registration Chain (HTTP APIs)

After the 5-second on-screen countdown and camera capture, four HTTP calls execute **sequentially**:

```mermaid
sequenceDiagram
  participant Browser
  participant Next as Next.js :3000
  participant Meet as meetservice.cubeone.in
  participant Gate as gateapi.cubeone.in

  Browser->>Next: POST /api/meet-service/upload-cover
  Note over Browser,Next: multipart FormData — cover_image (JPEG blob)
  Next->>Meet: Forward with Bearer token
  Meet-->>Next: { data: { s3_link: "https://..." } }
  Next-->>Browser: S3 URL

  Browser->>Next: POST /visitor-api/visitor/entry
  Note over Browser,Next: FormData — name, mobile_number, visitor_image (S3 URL), coming_from
  Next->>Gate: Proxy to gateapi.cubeone.in/api/visitor/entry
  Gate-->>Browser: { data: { visitor_id } }

  Browser->>Next: POST /visitor-api/visitor/log
  Note over Browser,Next: JSON — visitor_id, member_details, check-in time, purpose_category
  Next->>Gate: Proxy to gateapi.cubeone.in/api/visitor/log
  Gate-->>Browser: { data: { visitor_log_id, in_time, user_id, purpose_category } }

  Browser->>Next: POST /visitor-api/visitor/sendFcmNotification
  Note over Browser,Next: JSON — visitor + member IDs, mobiles, purpose
  Next->>Gate: Proxy to gateapi.cubeone.in/api/visitor/sendFcmNotification
  Gate-->>Browser: { success: true }
```

##### 6a. Photo Upload

| Field | Value |
|-------|-------|
| **Endpoint** | `POST /api/meet-service/upload-cover` (same-origin proxy) |
| **Upstream** | `https://meetservice.cubeone.in/api/v1/upload-cover` |
| **Auth** | Bearer JWT |
| **Body** | `multipart/form-data` — field `cover_image` (JPEG/PNG/WebP file) |
| **Response** | `{ data: { s3_link: "https://...", file_path: "..." } }` |
| **Fallback** | On upload failure, uses `"412/fallback_visitor.jpg"` so registration can continue |

##### 6b. Visitor Entry

| Field | Value |
|-------|-------|
| **Endpoint** | `POST /visitor-api/visitor/entry` → `gateapi.cubeone.in/api/visitor/entry` |
| **Auth** | Bearer JWT |
| **Body** | `FormData`: `name`, `mobile_number`, `visitor_image` (S3 URL), `coming_from` ("Guest" or "Delivery") |
| **Response** | `{ data: { visitor_id } }` |

##### 6c. Visitor Log

| Field | Value |
|-------|-------|
| **Endpoint** | `POST /visitor-api/visitor/log` → `gateapi.cubeone.in/api/visitor/log` |
| **Auth** | Bearer JWT |
| **Body** | JSON: `visitor_id`, `visitor_count`, `visitor_check_in`, `company_id`, `company_name`, `mobile_number`, `name`, `visitor_purpose_category_id` (1=Meeting, 2=Delivery), `member_details[]` |
| **Response** | `{ success: true, data: { visitor_log_id, in_time, user_id, purpose_category } }` |

##### 6d. Host Notification

| Field | Value |
|-------|-------|
| **Endpoint** | `POST /visitor-api/visitor/sendFcmNotification` → `gateapi.cubeone.in/api/visitor/sendFcmNotification` |
| **Auth** | Bearer JWT |
| **Body** | JSON: `name`, `mobile`, `user_id`, `member_id`, `visitor_id`, `visitor_log_id`, `purpose_category`, `member_mobile_number`, `company_id`, `in_time`, `visitor_count`, `self_check_in: "0"` |
| **Response** | `{ success: true }` — triggers FCM push / SMS to resident's mobile app |

#### Phase 7 — Session End

No API calls. The kiosk shows a thank-you splash for 5 seconds, then reloads the page for the next visitor.

### 2.4 WebSocket Message Reference (Port 3001)

#### Inbound (Browser → Server)

| `type` | Fields | When used |
|--------|--------|-----------|
| `tool_call` | `toolName`, `params`, `callId`, `sessionId?` | Gemini emitted a tool call; browser forwards for server execution |
| `selection` | `number`, `sessionId?` | Visitor tapped an option on the disambiguation screen |
| `audio` | `audio` (base64), `mimeType`, `sessionId?` | Legacy audio relay (diarization bypassed in current build) |
| `transcript` | `role`, `text` | Logged for debugging; not relayed |
| `reset_filter` | — | Legacy filter reset |

#### Outbound (Server → Browser)

| `type` | Fields | When sent |
|--------|--------|-----------|
| `speaker_status` | `is_primary`, `speaker` | Immediately on WebSocket connect |
| `tool_result` | `toolName`, `callId`, `result` | After executing a `tool_call` |
| `selection_result` | `result` (JSON string) | After processing a `selection` |

**WebSocket close codes:**
- `1000` — clean disconnect
- `1008` — auth failure (missing/invalid token when `ACCEPT_OPAQUE_TOKENS=false`)

### 2.5 Complete HTTP Route Inventory

#### Public (No Authentication Required)

| Method | Path | Alias | Purpose |
|--------|------|-------|---------|
| GET | `/api/health` | `/health` | Health check + member count |
| GET | `/api/tools` | `/tools` | Tool registry for Gemini |
| POST | `/api/chat` | `/chat` | Legacy text chat helper |
| POST | `/api/auth-api/[...path]` | `/auth-api/*` | Proxy → society backend |
| POST | `/api/visitor-api/[...path]` | `/visitor-api/*` | Proxy → gate backend |
| POST | `/api/v1/upload-cover` | — | Local disk upload (legacy/dev) |

#### Authenticated (Bearer JWT Required)

| Method | Path | Alias | Purpose |
|--------|------|-------|---------|
| POST | `/api/tool-execute` | `/tool-execute` | Execute tool via HTTP (scripts/testing; voice uses WS) |
| POST | `/api/reload-data` | `/reload-data` | Reload member roster |
| POST | `/api/admin/clear-member-cache` | `/admin/clear-member-cache` | Clear Redis member cache |
| POST | `/api/session/cleanup` | `/session/cleanup` | Destroy a voice session |
| POST | `/api/meet-service/upload-cover` | — | Proxy visitor photo to meet-service |
| POST | `/api/visitor/entry` | — | Local stub (dev only; production uses `/visitor-api/*`) |
| POST | `/api/visitor/log` | — | Local stub (dev only) |
| POST | `/api/visitor/sendFcmNotification` | — | Local stub (dev only) |
| GET | `/api/visitor/logs` | — | Today's visitor logs from Redis |
| POST | `/api/visitor/uploadFile` | — | Local file upload to `public/uploads/` |

### 2.6 Server-Side Tool Handlers

| Tool | Handler | Input | Output |
|------|---------|-------|--------|
| `find_member` | `lib/server/domain/tools/handlers/findMember.cjs` | `{ name: string }` (min 3 chars) | Single record, multiple matches array, or failure |
| `update_visitor_info` | `lib/server/domain/tools/handlers/updateVisitorInfo.cjs` | `{ visitor_name?, visitor_mobile?, purpose?, resident_name? }` | `{ success: true, data: params }` — UI sync only |
| `register_visitor` | `lib/server/domain/tools/handlers/registerVisitor.cjs` | `{ visitor_name, visitor_mobile, purpose, member_id, coming_from? }` | Triggers photo flow after 5.5s delay; writes Redis log |

### 2.7 Environment Variables

Environment variables fall into two categories based on when they take effect.

#### Server Variables (Runtime — Restart Required After Change)

| Variable | Default | Purpose |
|----------|---------|---------|
| `NODE_ENV` | — | `production` or development |
| `PORT` | `3000` | HTTP port |
| `HOST` | `0.0.0.0` | HTTP bind address |
| `WS_PORT` | `3001` | WebSocket relay port |
| `WS_HOST` | `0.0.0.0` | WebSocket bind address |
| `JWT_SECRET` | — | **Required in production.** Signs/verifies JWTs |
| `ACCEPT_OPAQUE_TOKENS` | `true` | Accept upstream Keycloak tokens without local verification |
| `ALLOWED_ORIGINS` | localhost + production domain | CORS allowlist |
| `MOCK_LOGIN` | `false` | Dev-only mock login bypass |
| `REDIS_URL` | `redis://localhost:6379` | Redis connection string |
| `REDIS_CONNECT_TIMEOUT_MS` | `500` | Redis connect timeout |
| `DISABLE_REDIS` | `false` | Skip Redis entirely |
| `MEMBERS_CACHE_TTL_SECONDS` | `86400` | Member roster Redis TTL (24 hours) |
| `MEMBERS_CLEAR_CACHE_ON_BOOT` | `false` | Flush member cache on every boot |
| `MEMBERS_FORCE_RELOAD` | `false` | Always re-read JSON, skip cache |
| `MEMBERS_REFRESH_INTERVAL_MS` | `0` | Periodic roster refresh (recommend `600000` in prod) |
| `MEMBERS_UPSTREAM_URL` | — | Optional HTTP API for live member fetch |
| `MEMBERS_UPSTREAM_METHOD` | `GET` | Upstream HTTP method |
| `MEMBERS_UPSTREAM_TIMEOUT_MS` | `15000` | Upstream fetch timeout |
| `MEMBERS_UPSTREAM_TOKEN` | — | Static Bearer token for upstream |
| `AUTH_BASE` | `https://societybackend.cubeone.in/api` | Society auth API base |
| `KIOSK_AUTH_USER` | — | Service account username for upstream member fetch |
| `KIOSK_AUTH_PASS` | — | Service account password |
| `AUTH_RENEW_BEFORE_MS` | `300000` | Re-login before JWT expiry |
| `MEET_SERVICE_UPLOAD_COVER_URL` | `https://meetservice.cubeone.in/api/v1/upload-cover` | Photo upload upstream target |
| `GEMINI_API_KEY` | — | Server-side text chat LLM (not Live voice) |
| `GEMINI_MODEL` | `gemini-2.5-flash` | Text model name |
| `LOG_LEVEL` | `info` (prod) / `debug` (dev) | Pino log level |
| `LOG_BODIES` | `true` | Log request/response bodies |

#### Client Variables (Build Time — Rebuild Required After Change)

These are prefixed with `NEXT_PUBLIC_` and are inlined into the JavaScript bundle at `npm run build`.

| Variable | Default | Purpose |
|----------|---------|---------|
| `NEXT_PUBLIC_GEMINI_API_KEY` | — | **Required.** Browser → Gemini Live WebSocket |
| `NEXT_PUBLIC_WS_URL` | localhost → `:3001`; else `wss://host/ws/` | App WebSocket relay URL override |
| `NEXT_PUBLIC_API_BASE` | `""` (same-origin) | Prefix for `/chat`, `/tools`, `/tool-execute` |
| `NEXT_PUBLIC_AUTH_API_BASE` | `/auth-api` | Login proxy base |
| `NEXT_PUBLIC_VISITOR_API_BASE` | `/visitor-api` | Gate API proxy base |
| `NEXT_PUBLIC_VISITOR_COVER_UPLOAD_URL` | — | Optional direct browser → meet-service upload |

### 2.8 Security Model

| Concern | Implementation |
|---------|----------------|
| **Gemini API key exposure** | Intentionally in client bundle (`NEXT_PUBLIC_GEMINI_API_KEY`). Mitigated by HTTP referrer restriction in Google Cloud Console — only allowed domains can use the key. Moving server-side would add 50–150 ms latency per audio chunk. |
| **Authentication** | Kiosk attendant logs in via society backend; JWT stored in `localStorage`. All visitor registration and WebSocket calls require Bearer token. |
| **Opaque token acceptance** | `ACCEPT_OPAQUE_TOKENS=true` allows upstream Keycloak tokens that don't verify against local `JWT_SECRET`. |
| **CORS** | `ALLOWED_ORIGINS` restricts which browser origins can call the API. |
| **HTTPS** | Required in production. HSTS header enabled in `next.config.js`. |
| **Security headers** | `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Permissions-Policy: camera=(self), microphone=(self)`. |
| **Data redaction** | Structured logs redact tokens, passwords, and base64 audio payloads. |
| **Unit ID privacy** | Internal `unit_id` values are never spoken aloud or shown in the UI — only tower/building names and "Option one / two" phrasing. |

### 2.9 Logging

All HTTP requests and WebSocket messages are logged as structured NDJSON via Pino.

- **Development:** Pretty-printed colored output
- **Production:** One JSON object per line to stdout (suitable for log aggregation)

Each request gets a unique `reqId` for correlation. See `docs/06-logging.md` for the full schema.

---

## 3. Part B — Visitor / Client Experience Guide

This section describes the visitor's journey from arrival at the kiosk through check-in completion — written from the visitor's perspective.

### 3.1 First Impressions — The Attract Screen

When no visitor is using the kiosk, the screen shows the **Attract** state:

- The CyberOne branding and Priya's avatar (or animated orb, depending on admin settings)
- Rotating welcome taglines
- A prominent **"Tap to begin"** button

The visitor taps once. There are no consent screens, language pickers, or mode selectors in the live product flow — one tap starts the conversation immediately.

**Prerequisite the visitor does not see:** A kiosk attendant must have logged in with society credentials before the attract screen appears. If not logged in, the attendant sees a login form instead.

### 3.2 The Voice Conversation — Priya's 6-Step Flow

After tapping, the screen transitions to the **Live Conversation** view:

- Left side: Priya's avatar (lipsynced to her speech)
- Right side: A waveform visualizer and captured-field tags
- Bottom overlay: Live captions of what Priya is saying (visitor speech is never shown on screen)

Priya opens with a time-appropriate greeting based on India Standard Time:

| Time of day | Greeting |
|-------------|----------|
| Morning (5 AM – 12 PM) | "Good morning" |
| Afternoon (12 PM – 5 PM) | "Good afternoon" |
| Evening (5 PM – 9 PM) | "Good evening" |
| Late hours (9 PM – 5 AM) | "Hello" (softer tone) |

Then she asks how she can help, and the structured flow begins.

```mermaid
flowchart TD
  Start[Tap to begin] --> Greet[Priya greets — IST time-aware]
  Greet --> Step1[Step 1: Who are you here to see?]
  Step1 --> Lookup{find_member result}
  Lookup -->|Single match| Step2
  Lookup -->|Multiple matches| Disambig[Disambiguation screen — pick option]
  Lookup -->|No match| NotFound[Not found — retry or call concierge]
  Disambig --> Step2
  NotFound -->|Retry| Step1
  NotFound -->|Concierge| Exit[Directed to human front desk]
  Step2[Step 2: Your name?] --> Step3[Step 3: Mobile number?]
  Step3 --> Step4[Step 4: Purpose of visit?]
  Step4 --> Step5[Step 5: Recap confirmation]
  Step5 -->|Correct| Step6
  Step5 -->|Correction| FixField[Update one field] --> Step5
  Step6[Step 6: Photo announcement] --> Photo[Camera opens — 5s countdown]
  Photo --> Upload[Upload photo + register with gate system]
  Upload --> Notify[Host notified via push/SMS]
  Notify --> Splash[Thank you splash — 5 seconds]
  Splash --> Reload[Page reloads for next visitor]
```

#### Step 1 — Resident / Host Name

**Priya asks:** "Who are you here to see today?"

**Visitor says:** A name, e.g., "Tanaji" or "I'm here to see Pradeep Misal."

**What happens behind the scenes:** Priya searches the member roster. Three outcomes:

| Outcome | What Priya says | What the visitor sees |
|---------|-----------------|----------------------|
| **One match found** | "Visiting Tanaji from Tower B — and your name?" | A "Visiting: Tanaji Kadam" tag appears; conversation continues |
| **Multiple matches** | "I have a few by that name. Option one is Tanaji from Tower B. Option two is Tanaji from Tower C. Which option works?" | Disambiguation screen with numbered options (tower labels, no flat numbers) |
| **No match** | "I'm sorry, I couldn't find that name. Could you spell it, or tell me which tower they're in?" | "Not found" screen with "Say the name again" or "Call concierge" buttons |

**Important:** Priya never reads out unit numbers, flat numbers, or internal IDs. She refers to residents by name plus building/tower only.

#### Step 2 — Visitor's Name

**Priya asks:** "And your name, please?"

**Visitor says:** Their first name or full name.

**Rules:**
- A **real name is required**. Placeholder names are rejected:
  - "unknown", "guest", "anonymous", "sir", "madam", "test", "n/a", single letters, or digits
- First refusal: Priya asks warmly once more — "I do need a name for the pass — your first name is fine."
- Second refusal: Flow stops entirely — "I'm not able to issue a pass without a name. The front desk just behind me can help you check in — please head over."

#### Step 3 — Mobile Number

**Priya asks:** "Your mobile number, in case we need to reach you?"

**Visitor says:** A 10-digit Indian mobile number.

**Validation:**
- Must be exactly 10 digits
- Must start with 6, 7, 8, or 9
- Dummy numbers (e.g., all ones) are rejected

#### Step 4 — Purpose of Visit

**Priya asks:** "And what brings you in today?"

**Visitor says:** Their reason — meeting, delivery, interview, site visit, etc.

Priya accepts natural language. The system categorizes as "Meeting" or "Delivery" internally.

#### Step 5 — Confirmation (The Only Check Point)

**Priya recaps in one sentence:**

> "Just to confirm — you're Rohan, here to see Tanaji from Tower B, for a meeting. Sound right?"

**Visitor responses:**

| Response | What happens |
|----------|--------------|
| "Yes" / "Correct" / "Right" | Proceed to Step 6 |
| Corrects one field ("Actually, my name is Rohan Sharma") | Priya updates that field only and re-confirms briefly |
| Ambiguous | Priya asks once: "Did I get that right?" |

This is the **only** point in the entire flow where the visitor can correct previously captured information. After confirmation, all fields are locked.

#### Step 6 — Photo & Registration

**Priya says:**

> "One last step — I'll take a quick photo for your visitor pass. Please look at the camera, I'll count down from five."

**What the visitor sees:**

1. The right panel switches to a camera view with a reticle
2. A large countdown appears: **5 → 4 → 3 → 2 → 1** (one second per number, pulsing animation)
3. Priya does **not** narrate the numbers — the screen handles the visual countdown
4. At zero, the photo is captured automatically
5. Text changes to "Got it — saving your details…"
6. Priya says: "Thank you — please wait in the lobby. We're notifying your host and you'll receive a confirmation on your device shortly."

**What happens behind the scenes (invisible to visitor):**
- Photo uploaded to cloud storage
- Visitor record created in gate system
- Check-in log written
- Push notification / SMS sent to the host's mobile

### 3.3 Disambiguation Experience

When multiple residents share a name, the visitor can resolve it by:

- **Voice:** "Option two", "the second one", "Tower C Tanaji", or restating the full name
- **Touch:** Tapping the desired option on the disambiguation screen

Each option is displayed as:

> **Option 1 · Tower B · Floor 12**

Unit/flat numbers are never shown. A "None of these" button returns to the conversation.

### 3.4 What Visitors Can Ask Priya

#### In-Scope (Check-In Related)

| Topic | Example | Priya's behavior |
|-------|---------|------------------|
| Resident name | "I'm here to see Tanaji" | Starts member lookup |
| Their own details | "My name is Rohan" / "9876543210" | Captures for registration |
| Purpose | "I have a meeting" / "Delivery for floor 5" | Captures purpose |
| Time / date / day | "What time is it?" | Answers using IST values injected at session start |
| Building developer | "Who built this building?" | One brief sentence about Greenscape Group, then back to check-in |
| Other Greenscape projects | "What other projects do they have?" | Lists projects briefly if asked, then steers back |

#### Greenscape Group Q&A (Only When Asked)

If a visitor asks about Greenscape Group, CyberOne, or related projects, Priya gives **one short sentence** from these facts, then immediately returns to the current check-in step:

- Greenscape Group is a premium real-estate developer based in Vashi, Navi Mumbai
- Focus on sustainability, luxury, and modern design
- Projects include: Cyber One (this building), Cyber Works, Cyber Code, Cyber Square, Meraki Life, The Residence, CBD 614, Eternia

If the visitor keeps asking follow-ups, Priya gives one more brief answer then firmly redirects: "Happy to chat more later — for now, who are you here to see?"

#### Out-of-Scope Requests

| Category | Examples | Priya's response |
|----------|----------|------------------|
| **Normal off-topic** | Water, restroom, directions, parking, complaints, lost items, package drop-off, "can you call someone" | "I only handle visitor check-in here. The front desk just behind me will be happy to help with that — would you still like to register a visit?" |
| **Urgent / safety / distress** | Medical emergency, fire, threats, self-harm, "emergency" | Drops check-in immediately: "I'm only the visitor kiosk and I can't call anyone from here — please walk to the front desk right behind me, the staff there will help you straight away. If it's urgent, you can also dial 112 from your phone." Does not collect any visitor info. |
| **After redirect, wants to register** | Visitor returns to check-in | Resumes Step 1 cleanly without referencing earlier exchange |

### 3.5 What Visitors Cannot Do via the Kiosk

| Limitation | Explanation |
|------------|-------------|
| Call security or concierge | The kiosk has no phone capability |
| Contact the host directly | Notification is one-way (push/SMS to host's app) |
| Get building access without a valid name | Placeholder names block registration entirely |
| Skip steps or go back | Linear 6-step flow; no revisiting captured fields until Step 5 recap |
| See their own speech on screen | Only Priya's captions are displayed |
| Retake their photo | Happy path has no retake gate — capture is automatic after countdown |
| Receive a QR pass | Standard flow ends at lobby splash; no QR code screen |

### 3.6 UI States the Visitor Sees

| State | Screen content | Idle timeout | Transitions to |
|-------|---------------|--------------|----------------|
| **Attract** | Taglines + "Tap to begin" | None | Live (on tap) |
| **Live** | Waveform, "I'm listening", field tags | 180 seconds | Disambiguation, Not Found, Biometric, or Reset |
| **Disambiguation** | Numbered resident options | 120 seconds | Live (after selection or cancel) |
| **Not Found** | "Say the name again" / "Call concierge" | 120 seconds | Live or Polite Exit |
| **Biometric Capture** | Camera reticle + countdown 5→1 | — | Sending Notification |
| **Lobby Splash** | "Thank you, {name}" + 5s countdown ring | — | Page reload → Attract |
| **Polite Exit** | Directed to human front desk | 20 seconds | Reset |

If idle timeouts expire, the session resets automatically and returns to the Attract screen.

### 3.7 Session End

After successful registration:

1. **Lobby Handoff Splash** appears: "Thank you, Rohan. We've notified Tanaji. Please wait in the lobby…"
2. An animated checkmark and a 5-second countdown ring play
3. The page automatically reloads
4. The next visitor sees the Attract screen ready for a new session

Safety nets ensure the session always ends even if something stalls:
- 15-second grace timer if photo flow doesn't complete
- 6-second belt-and-suspenders reload timer
- A "Preparing for the next visitor" mask during reset

### 3.8 Footer Controls (Visitor-Accessible)

| Button | Behavior |
|--------|----------|
| **Help** | Informational overlay |
| **Panic** | Shows "Calling security…" animation — **presentational only**; does not actually call anyone. Visitor should go to the staffed front desk. |
| **End conversation** | Stops the voice session and resets to Attract |

### 3.9 Accessibility & Design Notes

- Voice is the primary input method — no keyboard required for the standard flow
- Captions display Priya's speech for hearing accessibility
- The avatar provides visual engagement and lip-sync feedback
- Touch is available as a fallback for disambiguation option selection
- The interface uses high-contrast design tokens suitable for lobby lighting conditions

---

## 4. Part C — Admin & Office Deployment Guide

This section is for the person responsible for deploying and operating the virtual receptionist at an office or building.

### 4.1 Pre-Deployment Checklist

Before deploying the kiosk, gather and configure the following:

#### Credentials & Access

- [ ] **Society backend credentials** for kiosk attendant login (`username` / `password` for `/auth-api/login`)
- [ ] **Service account credentials** (`KIOSK_AUTH_USER` / `KIOSK_AUTH_PASS`) if using upstream member fetch
- [ ] **Google Gemini API key** with HTTP referrer restrictions configured
- [ ] **JWT secret** — generate with `openssl rand -hex 32` (unique per deployment)

#### Data

- [ ] **Member/resident roster** — either:
  - Ship `data/member_details.json` with the deployment (~330 entries for CyberOne), OR
  - Configure `MEMBERS_UPSTREAM_URL` to fetch live from an API
- [ ] Verify roster format matches the schema (see Section 4.5)

#### Infrastructure

- [ ] **Production domain** with valid HTTPS certificate (e.g., `https://virtualrp.cubeone.in`)
- [ ] **Redis 7+** instance on a private network
- [ ] **Node.js 20.9+** on the deployment host
- [ ] **Network access** to upstream CubeOne APIs (society backend, gate API, meet-service, Google Gemini)
- [ ] **Reverse proxy** routing:
  - Port 3000 → HTTP/HTTPS (UI + API)
  - Port 3001 → WebSocket (tool relay), OR set `NEXT_PUBLIC_WS_URL` at build time

#### Hardware

- [ ] Lobby kiosk with touchscreen display
- [ ] Working microphone (USB or built-in)
- [ ] Working camera (640×480 minimum)
- [ ] Stable wired or Wi-Fi network connection
- [ ] Kiosk-class PC (see Section 4.3)

### 4.2 Hardware Requirements

| Component | Requirement | Notes |
|-----------|-------------|-------|
| **Display** | Touchscreen kiosk panel | Landscape orientation; lobby-grade brightness |
| **Browser** | Chrome or Chromium | Full-screen kiosk mode; auto-start on boot recommended |
| **Microphone** | Required | USB headset mic or built-in array; tested before deployment |
| **Camera** | Required | 640×480 minimum; front-facing; tested before deployment |
| **Network** | Stable outbound HTTPS + WSS | Must reach Google, CubeOne upstreams, and local Redis |
| **Compute** | Kiosk-class PC (e.g., Intel i5 equivalent) | WebGL required for avatar rendering; 8 GB RAM recommended |
| **Storage** | 20 GB+ free | Application, node_modules, logs, uploaded photos |

**Browser permissions:** The kiosk browser must grant camera and microphone permissions permanently (kiosk policy or `--use-fake-ui-for-media-stream` in controlled environments).

### 4.3 Software Setup — Step by Step

#### Step 1: Clone and Install

```bash
git clone https://gitrepo.futurescapetech.com/app-team/cyberone-virtual-receptionist.git
cd cyberone-virtual-receptionist
npm install
```

#### Step 2: Configure Environment

```bash
cp .env.production.example .env.production
```

Edit `.env.production` and fill in all required values:

```bash
# Required — generate unique secret
JWT_SECRET=<output of: openssl rand -hex 32>

# Required — Gemini key (restrict referrers in Google Cloud Console)
NEXT_PUBLIC_GEMINI_API_KEY=AIza...

# Required — Redis
REDIS_URL=redis://your-redis-host:6379

# Required — production domain
ALLOWED_ORIGINS=https://your-kiosk-domain.com

# Required — society credentials for upstream member fetch
KIOSK_AUTH_USER=your-service-account
KIOSK_AUTH_PASS=your-service-password

# Recommended
MEMBERS_REFRESH_INTERVAL_MS=600000
LOG_LEVEL=info
MOCK_LOGIN=false
```

**Critical:** Variables prefixed with `NEXT_PUBLIC_` are baked into the JavaScript bundle at build time. You must rebuild after changing them.

#### Step 3: Prepare Member Roster

**Option A — Static JSON file (default):**

Ensure `data/member_details.json` is present and valid. The server loads it at boot.

**Option B — Upstream API:**

Set `MEMBERS_UPSTREAM_URL` to your member list API endpoint. The server fetches and caches to Redis.

#### Step 4: Build

```bash
NODE_ENV=production npm run build
```

This compiles Next.js, inlines `NEXT_PUBLIC_*` variables, and emits the `.next/` directory.

#### Step 5: Start

```bash
NODE_ENV=production npm start
```

This runs `node server.js`, which:
- Binds HTTP on port 3000
- Binds WebSocket on port 3001
- Pre-warms Redis and member registry
- Handles graceful shutdown on SIGTERM/SIGINT

**Do not use `next start`** — it does not start the WebSocket relay.

#### Step 6: Verify

```bash
# Health check — totalMembers must be > 0
curl -s https://your-kiosk-domain.com/health
# Expected: {"status":"ok","totalMembers":330}

# WebSocket port
nc -z your-kiosk-host 3001 && echo "WS relay up"
```

#### Step 7: Kiosk Browser Setup

1. Open Chrome/Chromium on the kiosk PC
2. Navigate to `https://your-kiosk-domain.com`
3. Log in with society credentials (kiosk attendant account)
4. Grant camera and microphone permissions
5. Enter full-screen / kiosk mode
6. Run a test visitor check-in end-to-end

### 4.4 Google Gemini API Key Setup

The Gemini API key is intentionally exposed in the browser bundle for low-latency voice. Security is enforced at Google's side.

#### Google Cloud Console Steps

1. Go to **APIs & Services → Credentials**
2. Create or select your Gemini API key
3. Under **Application restrictions**, select **HTTP referrers**
4. Add allowed referrers:
   - `https://your-kiosk-domain.com/*` (production)
   - `http://localhost:3000/*` (local development/testing)
5. Under **API restrictions**, select **Generative Language API** only
6. Copy the key to `NEXT_PUBLIC_GEMINI_API_KEY` in `.env.production`
7. Rebuild and redeploy

#### Key Rotation

When rotating the key:
1. Create a new key in Google Cloud Console with the same restrictions
2. Update `NEXT_PUBLIC_GEMINI_API_KEY` in `.env.production`
3. Rebuild: `npm run build`
4. Redeploy and restart
5. Delete the old key in Google Cloud Console

### 4.5 Member Roster Management

#### JSON Schema

Each entry in `data/member_details.json`:

```json
{
  "member_details": [
    {
      "name": "Pradeep Misal",
      "unit_id": 7777,
      "member_ids": 50,
      "email": "pradeepmisal@example.com",
      "mobile_number": "8605576258",
      "building_unit": "Pradeep",
      "member_old_sso_id": null
    }
  ]
}
```

| Field | Type | Purpose |
|-------|------|---------|
| `name` | string | Searchable resident name (comma-separated aliases are expanded) |
| `unit_id` | number | Internal unit identifier (never shown to visitors) |
| `member_ids` | number | Member ID used for gate API registration |
| `email` | string | Resident email |
| `mobile_number` | string | Resident mobile (used for host notification) |
| `building_unit` | string | Tower/building label shown in disambiguation |
| `member_old_sso_id` | number/null | Legacy SSO ID |

#### How the Roster Is Loaded

Priority order at server boot:

1. `MEMBERS_UPSTREAM_URL` (if configured) → fetch from API, cache to Redis
2. Redis cache (if file modification time ≤ cached time)
3. `data/member_details.json` (if file is newer than cache or cache miss)
4. Empty index → wait for admin `POST /reload-data`

#### Refreshing the Roster

**Manual refresh via API:**

```bash
# Login first to get token
TOKEN=$(curl -s -X POST https://your-domain/auth-api/login \
  -H "Content-Type: application/json" \
  -d '{"username":"...","password":"..."}' | jq -r '.data.access_token')

# Reload from disk
curl -X POST https://your-domain/reload-data \
  -H "Authorization: Bearer $TOKEN"

# Or push new JSON directly
curl -X POST https://your-domain/reload-data \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d @data/member_details.json

# Force clear cache first
curl -X POST "https://your-domain/reload-data?force=true" \
  -H "Authorization: Bearer $TOKEN"
```

**Automated refresh script:**

```bash
KIOSK_USER=... KIOSK_PASS=... ./scripts/seed_members.sh
```

**Periodic auto-refresh:**

Set in `.env.production`:
```
MEMBERS_REFRESH_INTERVAL_MS=600000
```
This re-evaluates the roster every 10 minutes.

### 4.6 WebSocket Production Configuration

In development, the browser connects to `ws://127.0.0.1:3001`. In production, you must ensure the WebSocket relay is reachable.

**Option A — Reverse proxy (recommended):**

Configure your reverse proxy (nginx, Caddy, etc.) to route WebSocket upgrades:

```nginx
# HTTP + API
location / {
    proxy_pass http://127.0.0.1:3000;
}

# WebSocket relay
location /ws/ {
    proxy_pass http://127.0.0.1:3001;
    proxy_http_version 1.1;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
}
```

**Option B — Direct port exposure:**

Set at build time:
```
NEXT_PUBLIC_WS_URL=wss://your-kiosk-domain.com:3001
```

Ensure port 3001 is open in the firewall and bound to `0.0.0.0`.

### 4.7 Day-to-Day Operations

#### Start of Shift

1. Kiosk attendant opens the browser (or it auto-starts in kiosk mode)
2. If session expired, log in with society credentials
3. Verify the Attract screen is showing "Tap to begin"
4. Quick health check: `curl /health` should return `totalMembers > 0`

#### During Operation

| Task | How |
|------|-----|
| **Monitor sessions** | Watch the kiosk screen; sessions auto-reset after completion or idle timeout |
| **Handle stuck sessions** | Tap "End conversation" on the live screen, or reload the browser |
| **Switch display mode** | Footer → Settings → re-authenticate → toggle Avatar vs Orb |
| **Admin overlay** | Triple-tap the "CyberOne" wordmark in the status rail |
| **Sign out** | Admin overlay → Sign out |

#### Admin Overlay (Triple-Tap "CyberOne")

Provides:
- End current session
- Re-print pass (legacy)
- Mute/unmute
- Sign out

#### Secret Admin Login (Five-Tap Wordmark)

Opens an admin login flow for advanced settings access.

#### Panic Button

The footer "Panic" button shows a "Calling security…" animation. **It does not actually call anyone.** It is presentational — visitors should be directed to the staffed front desk behind the kiosk.

### 4.8 Production Hardening Checklist

- [ ] `JWT_SECRET` is unique and at least 32 bytes (not the dev default)
- [ ] `MOCK_LOGIN=false`
- [ ] `ALLOWED_ORIGINS` lists only production domain(s)
- [ ] HTTPS enabled at reverse proxy with valid certificate
- [ ] Gemini API key restricted to production domain referrer + Generative Language API only
- [ ] Redis on private network (not exposed to internet)
- [ ] Both ports 3001 (WS) and 3000 (HTTP) reachable from kiosk browser
- [ ] `LOG_BODIES=true` is acceptable for single-kiosk traffic; set `false` if log volume is a concern
- [ ] `data/member_details.json` shipped with deploy OR `MEMBERS_UPSTREAM_URL` configured
- [ ] Camera and microphone permissions granted in kiosk browser policy
- [ ] Browser set to auto-start in full-screen kiosk mode on boot
- [ ] Process manager configured (PM2, systemd, or Docker) for auto-restart

### 4.9 Process Management

#### PM2

```bash
pm2 start server.js --name kiosk --env production
pm2 save
pm2 startup
```

#### systemd

```ini
[Unit]
Description=CyberOne Virtual Receptionist
After=network.target redis.service

[Service]
Type=simple
WorkingDirectory=/opt/cyberone-virtual-receptionist
Environment=NODE_ENV=production
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=5

[Install]
WantedBy=multi-user.target
```

#### Docker

The repo includes `Dockerfile` and `docker-compose.yml`, but note:
- The Dockerfile may reference Node 18 (docs require 20.9+) — verify before use
- Service name in compose may differ from docs — check the actual file

```bash
docker compose up -d
docker compose logs -f kiosk
```

### 4.10 Branding & Customization

Currently, the following are **hardcoded** and not configurable via environment variables:

| Element | Current value | Location |
|---------|---------------|----------|
| App title | "CyberOne · Reception" | `app/layout.jsx` |
| Brand wordmark | "CyberOne" | `components/shell/StatusRail.jsx` |
| Concierge persona | Priya | System prompt in `lib/hooks/useAssistant.js` |
| Location context | CyberOne IT-park lobby | System prompt |
| Developer Q&A | Greenscape Group facts | System prompt |
| Company name in API calls | `"cyberone"` | `lib/api/client.js` |
| Default company ID | `"412"` | `lib/api/client.js` |

To customize for a different building or brand, the system prompt and UI copy would need code changes. This is a known single-tenant limitation.

### 4.11 Known Limitations

| Limitation | Detail |
|------------|--------|
| Single-tenant branding | CyberOne/Priya/Greenscape are hardcoded — not env-configurable |
| No automated CI/CD | Deployment is manual; no GitHub/GitLab CI pipeline in repo |
| Docker files may be stale | Dockerfile references Node 18; app requires Node 20.9+ |
| Panic button is presentational | Does not actually contact security |
| No photo retake in happy path | Capture is automatic; no accept/retake gate |
| Voice-only primary path | Keyboard/progressive capture screens exist in code but are not wired in the live flow |
| Gemini key in client bundle | Intentional for latency; mitigated by referrer restriction |

### 4.12 Troubleshooting Quick Reference

| Symptom | Likely cause | Fix |
|---------|-------------|-----|
| `totalMembers: 0` on `/health` | Roster not loaded | Check `data/member_details.json` exists; run `POST /reload-data` |
| Voice session won't start | Missing Gemini key | Verify `NEXT_PUBLIC_GEMINI_API_KEY` was set before build |
| WS close code 1008 | Auth failure | Re-login attendant; check `JWT_SECRET` and `ACCEPT_OPAQUE_TOKENS` |
| WS close code 1007 | Invalid API key | Rebuild with valid `NEXT_PUBLIC_GEMINI_API_KEY` |
| Photo upload fails | Meet-service unreachable | Check `MEET_SERVICE_UPLOAD_COVER_URL`; verify network access |
| "Session expired" during registration | JWT expired | Attendant must re-login |
| Kiosk stuck on a screen | Idle timeout not firing | Tap "End conversation" or reload browser |
| No host notification | Gate API issue | Check `/visitor-api/visitor/sendFcmNotification` logs |

For detailed troubleshooting, see `docs/08-troubleshooting.md`.

---

## 5. Appendix

### 5.1 Glossary

| Term | Definition |
|------|------------|
| **Priya** | The AI concierge persona — voice, tone, and behavior defined in the system prompt |
| **Gemini Live** | Google's real-time bidirectional voice API used for speech recognition and TTS |
| **Tool call** | A structured function invocation emitted by Gemini (e.g., `find_member`) executed server-side |
| **Tool relay** | The WebSocket server on port 3001 that receives tool calls from the browser and returns results |
| **Member roster** | The searchable index of residents/tenants loaded from JSON or upstream API |
| **Fuse.js** | Fuzzy search library used for resident name matching with phonetic fallback |
| **Disambiguation** | When multiple residents match a name, the visitor picks from numbered options |
| **FCM** | Firebase Cloud Messaging — used to send push notifications to the host's mobile app |
| **Gate API** | CubeOne's visitor management backend (`gateapi.cubeone.in`) |
| **Society backend** | CubeOne's authentication backend (`societybackend.cubeone.in`) |
| **Meet-service** | CubeOne's file upload service for visitor photos (`meetservice.cubeone.in`) |
| **Kiosk attendant** | Staff member who logs in at the start of a shift to activate the kiosk |
| **Attract screen** | Idle state showing "Tap to begin" when no visitor is active |
| **Lobby splash** | Thank-you screen shown after successful registration before page reload |

### 5.2 Smoke Test Commands

Run these after deployment to verify the system is operational:

```bash
# 1. Health check — member roster loaded
curl -s https://your-domain/health | jq .
# Expected: { "status": "ok", "totalMembers": > 0 }

# 2. WebSocket port open
nc -z your-domain 3001 && echo "WS relay: UP"

# 3. Tool registry accessible
curl -s https://your-domain/tools | jq '.tools | length'
# Expected: 3 (find_member, update_visitor_info, register_visitor)

# 4. Auth proxy reachable
curl -s -o /dev/null -w "%{http_code}" -X POST https://your-domain/auth-api/login \
  -H "Content-Type: application/json" \
  -d '{"username":"test","password":"test"}'
# Expected: 401 or 200 (not 502/503)

# 5. Full end-to-end (manual)
# Open kiosk in Chrome → login → tap "Tap to begin" → complete a test check-in
```

### 5.3 Key Source Files

| Topic | File path |
|-------|-----------|
| Custom server entry | `server.js` |
| Voice AI + system prompt | `lib/hooks/useAssistant.js` |
| UI state machine | `lib/state/kioskMachine.js` |
| Flow orchestration | `components/KioskApp.jsx` |
| Visitor API client | `lib/api/visitor.js` |
| API client helpers | `lib/api/client.js` |
| Tool registry | `lib/server/domain/tools/registry.cjs` |
| Tool executor | `lib/server/domain/tools/executor.cjs` |
| Member search | `lib/server/domain/tools/handlers/findMember.cjs` |
| Member index (Fuse.js) | `lib/server/domain/members/memberIndex.cjs` |
| Member registry loader | `lib/server/infrastructure/memberRegistry.cjs` |
| WebSocket relay | `lib/server/voiceServer.cjs` |
| HTTP proxy helper | `lib/server/proxy.js` |
| Environment config | `lib/server/env.cjs` |
| Member seed data | `data/member_details.json` |
| Production env template | `.env.production.example` |
| Screen components | `components/screens/*.jsx` |
| Shell/layout | `components/shell/*.jsx` |

### 5.4 Related Internal Documentation

| Document | Purpose |
|----------|---------|
| `docs/01-architecture.md` | Architecture overview and file layout |
| `docs/02-getting-started.md` | Local development setup |
| `docs/03-deployment.md` | Production deployment guide |
| `docs/04-voice-pipeline.md` | Gemini Live + audio worklet details |
| `docs/05-api-reference.md` | Complete API route and WS message reference |
| `docs/06-logging.md` | Structured logging schema |
| `docs/07-research-decisions.md` | Architectural decisions and rationale |
| `docs/08-troubleshooting.md` | Common issues and fixes |
| `docs/09-ops-runbook.md` | Operator commands for roster refresh and cache management |

---

*End of document.*

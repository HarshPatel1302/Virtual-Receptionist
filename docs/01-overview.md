# 01 — Overview

> *Read this first if you have never seen the project before.*

**Type:** Explanation · **Audience:** Everyone · **Reading time:** ~5 minutes

---

## What is the CyberOne Virtual Receptionist?

It is a **kiosk** — a tall touchscreen at the lobby of a premium IT park —
that replaces the human receptionist for routine visitor sign-ins.

When somebody walks up to it, the screen shows a 3D animated avatar named
**Priya**. Priya talks to the visitor in natural English, asks who they are
visiting, takes a quick photo, and sends a notification to the host inside
the building. The whole conversation is voice-driven; nobody has to type
anything.

A typical interaction looks like this:

> **Visitor:** *"Hi, I'm here to visit Tanaji."*
> **Priya:** *"I have a few people by that name. Option one is Tanaji from
> Tower B, option two is Tanaji from Tower C. Which option works?"*
> **Visitor:** *"Second one, please."*
> **Priya:** *"Got it. Could I have your name and mobile number?"*
> *...visitor gives details, kiosk takes a photo...*
> **Priya:** *"Please wait in the lobby — we're notifying your host and
> you'll receive a confirmation on your device."*

That's the whole product, in one paragraph.

---

## Who uses it?

Three groups of people interact with the kiosk in different ways:

| Persona | Where they sit | What they do |
|---|---|---|
| **Visitor** | In front of the kiosk | Talks to Priya, gets photographed, waits for the host |
| **Resident / Host** | Inside the building, on their phone | Receives a push notification asking to approve the visit |
| **Front-desk staff / Admin** | Behind the kiosk or in an office | Logs in once at boot, oversees the system, can intervene through hidden admin gestures (triple-tap on the brand mark) |

There are also **non-human users**: the AI assistant (Google Gemini) and the
existing CubeOne society-management platform. They are described in
[02 — Architecture](./02-architecture.md).

---

## Why does this exist?

A premium IT park has **hundreds of guests every day**. A human receptionist
can handle only one at a time and spends most of the day on tedious data
entry. The kiosk:

1. **Scales** — a building with five entrances can run five identical
   kiosks for the cost of one receptionist's salary.
2. **Is consistent** — every visitor is greeted the same way, in the same
   tone, with the same compliance steps.
3. **Captures cleaner data** — name, mobile, purpose, photo, host — all in
   one place, ready for audit.
4. **Frees human staff for actual exceptions** (panic events, VIP greeting,
   delivery overflow), instead of routine sign-ins.

The product replaces a paper register, not a security guard. Real security
decisions stay with the host (who must approve the visit) and the building
operations team.

---

## What it is *not*

To set expectations clearly:

- It is **not a face-recognition system**. The photo is captured for the
  host's records, not for biometric matching.
- It is **not a generic chatbot**. Priya is intentionally narrow:
  she greets, finds residents, captures visitor details, and notifies the
  host — that's it.
- It is **not a replacement for human security**. Panic / SOS button on the
  footer is a pass-through to building security, not an alternative.
- It is **not multi-tenant** in this codebase. One installation per
  building. The member directory (residents) is loaded from a JSON file
  scoped to that building.

---

## Where does the data live?

| What | Where |
|---|---|
| Resident directory (names, units, building) | `member_details.json` at the project root, mirrored into Redis on boot |
| Active conversation state (per kiosk session) | Redis (`session:<id>`, 1-hour TTL), or in-memory if `DISABLE_REDIS=true` |
| Visitor photos | `public/uploads/` on disk; uploaded to CubeOne for permanent storage |
| Visit history (last 24h) | Redis (`logs:visitor:<id>` keys, 24-hour TTL) |
| Login users (admin) | `users.json` (bcrypt hashed) — small, manual file |

Everything except the resident JSON is ephemeral. CubeOne is the system of
record for the **finished** visit.

---

## What does the screen actually look like?

From top to bottom:

1. **Status rail** — branding, time, accessibility toggles, online indicator.
2. **Avatar stage** — Priya, lit by a warm halo over a fixed background
   image (`/public/New_bg.png`).
3. **Caption strip** — movie-subtitle style. Shows what Priya is saying
   right now, near-full-width, capped at two lines.
4. **Action dock** — the contextual area underneath. Different content
   depending on what the kiosk is doing (idle invitation, listening,
   showing a list of matching residents, etc.).
5. **Trust footer** — "Encrypted end-to-end" + Help and SOS buttons.

The whole UI is designed for a **portrait 1080×1920 kiosk** but
gracefully responds down to phones (used by ops staff for previews) and
across to landscape monitors.

---

## How "smart" is the assistant, really?

Priya is powered by **Google Gemini 2.5 Flash with Native Audio** — a
real-time speech-to-speech model. She doesn't transcribe-then-think-then-
speak in stages; she listens to audio and produces audio directly, which is
what makes the interaction feel responsive.

What keeps her on-script is a tightly-scoped **system prompt** that defines
her identity ("Priya, the CyberOne front-desk concierge"), her tone (calm,
warm, never robotic), and a **small set of tools** she can call:

- `find_member(name)` — search for a resident
- `update_visitor_info(name?, mobile?, purpose?, resident_name?)` —
  stream incremental details to the UI
- `register_visitor(...)` — finalise the visit

She cannot do anything else. She cannot order a pizza, write code, or
discuss the weather. The system prompt makes that crystal clear, and the
tools constrain what actions affect the real world.

For the full prompt, exact tool schemas, and the reasoning behind each
constraint, see [05 — Voice pipeline & AI](./05-voice-and-ai.md).

---

## Tech stack at a glance

| Layer | Technology | Why |
|---|---|---|
| Voice + brains | Google Gemini 2.5 Flash Native Audio | Realtime speech-to-speech with tool calling |
| 3D avatar | Three.js + a vendored TalkingHead module | Lip-synced character on screen |
| Frontend | React 18 + Vite 6 | Modern, fast UI |
| Backend | Node.js 18 + Express | API + tool execution + WebSocket relay |
| Realtime channel | WebSockets (`ws`) | Audio + tool messages between browser and server |
| Search | Fuse.js + Double Metaphone | Fuzzy + phonetic resident name lookup |
| Cache & sessions | Redis 7 | Resident registry + per-visitor state |
| Auth | JWT (with optional opaque-token pass-through) | Secure API calls |
| Container | Docker + Docker Compose | One-command deploy |
| Iconography | HugeIcons (free) | Consistent kiosk-grade icons |

For a deeper look at how these pieces fit together, continue to
[02 — Architecture](./02-architecture.md).

---

## Where to next

- **Want to run it?** → [03 — Getting started](./03-getting-started.md)
- **Want to understand the voice flow?** → [05 — Voice pipeline & AI](./05-voice-and-ai.md)
- **Want the file-by-file map?** → [04 — Frontend](./04-frontend.md), [06 — Backend](./06-backend.md)

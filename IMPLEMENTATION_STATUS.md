# Implementation Status

Last updated: 2026-04-03

## Implemented

- Data loading: `member_details.json` loaded at startup (`server.js`)
- Indexing: expanded + indexed once at startup (`memberIndex.js`)
- Search flow:
  - Exact match (`memberMap`)
  - Token combination match (3-word → 1-word)
  - Last-name match
  - Fuzzy match (Fuse.js, score < 0.4, limit 5)
- Session state: in-memory `sessionStore` keyed by `sessionId` (`server.js`)
- Number selection: reply `1`–`9` selects from the last list (`responseBuilder.js`)
- UI: single-file chat app with typing indicator and camera capture (`public/index.html`)
- Endpoints:
  - `POST /chat` → `{ reply: string }`
  - `GET /health` → `{ status: "ok", totalMembers: number }`
  - `/visitor/*` → Full visitor registration suite (Upload, Entry, Log, FCM)
- LLM Integration: Google Gemini API (gemini-1.5-flash) used for natural conversational replies.
- Voice/Multimodal: Real-time voice interaction with Gemini Live and local tool-calling.

## In Progress / Next

- Visitor History Query
- UI/UX Polish (Waveforms, Camera effects)

## Notes / Known Behavior

- Very short input (`< 3` chars) returns: `Please enter at least 3 characters.`
- Empty message returns the greeting message.
- If a user sends a number without a prior list: `Please search for a member name first.`


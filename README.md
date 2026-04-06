# Virtual Assistant

A conversational Virtual Assistant that finds member details by name using a local JSON file (no LLM calls for search).

## Tech

- Node.js + Express
- Vanilla HTML/JS UI (single file)
- Fuzzy search: Fuse.js

## Project Structure

```text
root/
├── member_details.json
├── server.js
├── memberIndex.js
├── responseBuilder.js
├── .env
└── public/
    └── index.html
```

## Setup

1. Install dependencies:
   - `npm install`
2. Configure env:
   - Edit `.env` and set `PORT=3000`
3. Ensure `member_details.json` exists in the project root.

## Run

- `node server.js`
- Open `http://localhost:3000`

## API

- `POST /chat`
  - Body: `{ "message": "string", "sessionId": "string" }`
  - Response: `{ "reply": "string" }`
- `GET /health`
  - Response: `{ "status": "ok", "totalMembers": number }`

## Status

See `IMPLEMENTATION_STATUS.md`.


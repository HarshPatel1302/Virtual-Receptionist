# Virtual Assistant (Enhanced Audio Edition)

A conversational Virtual Assistant that registers visitors and identifies residents using advanced AI diarization and the Gemini Live API.

## Tech Stack
- **AI Core:** Gemini 2.5 Flash Native Audio (via WebSockets)
- **Audio Analysis:** `pyannote/speaker-diarization-3.1` (Python/HuggingFace)
- **Backend:** Node.js + Express
- **Frontend:** Vanilla HTML/JS with Opus compression (WASM)

## Project Structure
```text
root/
├── backend/            # Server-side logic and search
├── frontend/           # 3D Avatar React HUD
├── docs/               # Technical documentation
├── scripts/            # Admin and test scripts
├── public/uploads      # Biometric scan storage
└── server.js           # Main entry point
```

## Setup & Prerequisites

### 1. Requirements
- Node.js (v18+)
- **Redis Server** (Local or Cloud)
- **Gemini API Key** (for voice interaction).

### 2. Installation
```bash
# Install all dependencies (Backend + Frontend)
npm run install:all
```

### 3. Environment Setup
Create a `.env` file in the root:
```env
GEMINI_API_KEY=your_gemini_key
REDIS_URL=redis://localhost:6379
WS_PORT=3001
PORT=3000
```

## Running the Project
This system is now unified. You only need to run one command to start the entire assistant:

**Option 1: Production Mode (Recommended)**
```bash
# Build the UI
npm run build

# Start the server
npm start
```
*The assistant will be available at http://localhost:3000*

**Option 2: Development Mode**
If you are editing the 3D Avatar UI and want to see changes live:
```bash
# Start backend
npm start

# In a second terminal, start Vite
npm run dev
```

## Project Structure
- `backend/src`: Core logic, search index, and server orchestration.
- `backend/apiHandlers`: Tool execution logic for AI-assisted check-ins.
- `frontend/`: The React-based 3D Avatar HUD.
- `docs/`: Technical documentation and pipeline details.
- `scripts/`: Verification and testing scripts.
- `public/uploads`: Storage for visitor biometric scans.

## Documentation
For a deep dive into the audio processing logic, see [AUDIO_PIPELINE.md](./AUDIO_PIPELINE.md).


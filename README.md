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
├── AUDIO_PIPELINE.md         # Detailed audio architecture
├── IMPLEMENTATION_STATUS.md   # Current project progress
├── diarization_filter.py      # Python AI speaker filter
├── server.js                  # Main entry point
├── public/                    # Frontend client
└── ...
```

## Setup & Prerequisites

### 1. Requirements
- Node.js (v18+)
- Python (v3.10+)
- **Hugging Face Token** (`HF_TOKEN`) with access to `pyannote/speaker-diarization-3.1` and `pyannote/segmentation-3.0`.
- **Gemini API Key** (for voice interaction).

### 2. Installation
```bash
# Install Node dependencies
npm install

# Install Python dependencies
pip install -r requirements_audio.txt
```

### 3. Environment Setup
Create a `.env` file in the root:
```env
HF_TOKEN=your_huggingface_token
GEMINI_API_KEY=your_gemini_key
WS_PORT=3001
PORT=3000
```

### 4. Running the Project
This project requires **two** server processes to run concurrently:

**Terminal 1 (Node.js API & WebSocket Relay):**
```bash
npm start
```

**Terminal 2 (Python Audio Filter):**
```bash
python diarization_filter.py
```

## Documentation
For a deep dive into the audio processing logic, see [AUDIO_PIPELINE.md](./AUDIO_PIPELINE.md).


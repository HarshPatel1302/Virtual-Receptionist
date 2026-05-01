# Audio Pipeline Reference

This document provides a technical description of the 4-stage real-time audio processing pipeline used in the Virtual Assistant project.

## 1. Client-Side Capture & VAD
The pipeline starts in the browser using the Web Audio API.
## 1. Frontend Audio Capture
- **Component:** `public/audioProcessor.js`
- **Technology:** `AudioWorkletProcessor`
- **Voice Activity Detection (VAD):**
    - **Continuous Streaming:** Always transmits audio (including silence) to Gemini to enable instant server-side endpointing.
    - **Buffering:** 2048-sample `Int16` buffers (128ms latency at 16kHz).
    - **Adaptive Volume:** Tracks RMS for visual UI feedback.

## 2. Dual-Path Audio Routing
The system uses a parallel routing strategy to minimize latency:
1. **Primary Path (Direct-to-AI):** `voiceClient.js` streams audio directly to Gemini (Google Cloud).
2. **Analysis Path (Background Diarization):** `voiceClient.js` simultaneously sends audio (Opus-encoded) to the Node server for diarization.

## 3. Server-Side Diarization (Node & Python)
- **Node Gateway (`serverApp.js`):** Receives Opus audio, decodes it, and forwards raw PCM to Python.
- **Python Filter (`diarization_filter.py`):** Uses `pyannote/speaker-diarization-3.1` to lock onto the primary speaker.
- **Feedback Loop:** Node sends tiny `speaker_status` JSON messages back to the browser.
- **Client-Side Muting:** The browser uses these status messages to pause/resume the Primary Path to Gemini, filtering out background noise without adding network delay.

## 4. Gemini Live API Integration
The browser manages the Gemini Live WebSocket, sending immediate PCM audio and receiving real-time multimodal responses.

- **Component:** `public/voiceClient.js`
- **API:** `GenerativeService.BidiGenerateContent` (WebSocket)
- **Context Management:**
    - **Turn Limit:** The session is automatically refreshed every 8 turns (`MAX_TURNS`) to prevent context bloat and response slowdown.
    - **State Persistence:** Key visitor data (name, mobile, resident name) is persisted in `this.sessionData` across session refreshes.

---

### Data Flow Diagram
`Mic` -> `audioProcessor.js (VAD)` -> `Node Server (Opus)` -> `Python Filter (Diarization)` -> `Node Server` -> `voiceClient.js` -> `Gemini API`

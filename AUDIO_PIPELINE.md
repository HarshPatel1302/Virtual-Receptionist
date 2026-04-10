# Audio Pipeline Reference

This document provides a technical description of the 4-stage real-time audio processing pipeline used in the Virtual Assistant project.

## 1. Client-Side Capture & VAD
The pipeline starts in the browser using the Web Audio API.

- **Component:** `public/audioProcessor.js`
- **Technology:** `AudioWorkletProcessor`
- **Voice Activity Detection (VAD):**
    - **Adaptive Noise Floor:** Continuously tracks background noise RMS using an alpha-filter (`rms < floor * 1.5`).
    - **Dynamic Threshold:** Calculated as `max(0.003, noiseFloor * 1.2)`.
    - **VAD Hangover:** A 400ms (15 chunks) hangover period is applied after sound stops to prevent clipping the ends of words.
    - **Buffering:** Audio is accumulated into 4096-sample `Int16` buffers for transmission.

## 2. Server-Side Relay (Node.js)
The Node.js server acts as the central hub for audio routing.

- **Component:** `serverApp.js`
- **Protocol:** WebSocket (Port 3001)
- **Decoding:** Opus-encoded audio from the client is decoded back to raw PCM using `OpusScript` for analysis.
- **Fail-Safe Relay:** If the Python Diarization Filter is disconnected, the server automatically bypasses filtering and relays audio directly back to the browser as `filtered_audio` to ensure basic functionality.

## 3. Python Diarization Filter
A dedicated AI service that mutes background noise by locking onto a primary speaker.

- **Component:** `diarization_filter.py`
- **Model:** `pyannote/speaker-diarization-3.1` (running via `pyannote.audio`)
- **Optimization Strategy (Sliding Window):**
    - **Window Size:** 1.5 seconds.
    - **Overlap:** 1.0 second.
    - **Frequency:** The AI analyzes the voice every 0.5 seconds.
- **Muting Logic:** If the analysis identifies only background speakers, the `should_mute` flag is set, suppressing the audio stream until the primary speaker returns.
- **Memory Safety:** A 10-second hard limit on the audio buffer prevents memory leaks or processing backlogs.

## 4. Gemini Live API Integration
The final destination for the "cleaned" audio stream.

- **Component:** `public/voiceClient.js`
- **API:** `GenerativeService.BidiGenerateContent` (WebSocket)
- **Context Management:**
    - **Turn Limit:** The session is automatically refreshed every 8 turns (`MAX_TURNS`) to prevent context bloat and response slowdown.
    - **State Persistence:** Key visitor data (name, mobile, resident name) is persisted in `this.sessionData` across session refreshes.

---

### Data Flow Diagram
`Mic` -> `audioProcessor.js (VAD)` -> `Node Server (Opus)` -> `Python Filter (Diarization)` -> `Node Server` -> `voiceClient.js` -> `Gemini API`

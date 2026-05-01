import warnings
import os

# 1. Absolute silence for third-party library noise (torchcodec, ffmpeg, etc.)
warnings.filterwarnings("ignore")
os.environ["KMP_DUPLICATE_LIB_OK"] = "TRUE" # Prevent potential crash on some CPUs

import time
import asyncio
import json
import numpy as np
import torch
import websockets
from pyannote.audio import Pipeline
import os
import io
import base64
from scipy.io import wavfile
from dotenv import load_dotenv

# Load the .env file where HF_TOKEN is stored
load_dotenv()

HF_TOKEN = os.getenv("HF_TOKEN", "")

# --- GLOBAL MODELS (Load Once) ---
print("Loading GLOBAL models (Silero VAD & Pyannote)...")
device = torch.device("cpu")
if torch.cuda.is_available():
    device = torch.device("cuda")
elif torch.backends.mps.is_available():
    device = torch.device("mps")

# Load Silero VAD model globally
VAD_MODEL, VAD_UTILS = torch.hub.load(
    repo_or_dir='snakers4/silero-vad',
    model='silero_vad',
    force_reload=False,
    onnx=True,
    trust_repo=True # Critical fix for Docker
)

GET_SPEECH_TIMESTAMPS = VAD_UTILS[0]

# Load Pyannote globally
PIPELINE = Pipeline.from_pretrained(
    "pyannote/speaker-diarization-3.1",
    token=HF_TOKEN
)
PIPELINE.to(device)

print(f"Global models loaded on device: {device}")

class SmartAudioFilter:
    def __init__(self):
        self.primary_speaker_label = None
        self.audio_buffer = np.array([], dtype=np.int16)
        self.sample_rate = 16000
        self.window_size = 2.0 
        self.step_size = 1.5
        self.should_mute = False 
        self.lock_frames = 0 # Frames to skip diarization if locked

    def is_speech(self, audio_data):
        """Quickly check if audio contains human speech."""
        if len(audio_data) == 0:
            return False
            
        waveform = torch.from_numpy(audio_data).float() / 32768.0
        
        with torch.no_grad():
            # Use global model and utils
            timestamps = GET_SPEECH_TIMESTAMPS(waveform, VAD_MODEL, sampling_rate=self.sample_rate)
            return len(timestamps) > 0

    def diarize_chunk(self, audio_data):
        if audio_data is None or len(audio_data) == 0:
            return None
            
        # 1. PRE-FILTER: Only run Pyannote if Silero confirms speech
        if not self.is_speech(audio_data):
            return None

        # 2. OPTIMIZATION: If we are 'locked' onto a primary speaker and they are still talking,
        # we can skip the heavy diarization for a few frames to save CPU.
        if self.primary_speaker_label is not None and self.lock_frames > 0:
            self.lock_frames -= 1
            return "SKIP_LOCKED"

        # 3. DIARIZATION: Run heavy model
        waveform = torch.from_numpy(audio_data).float().unsqueeze(0) / 32768.0
        
        try:
            # Use global pipeline
            diarization = PIPELINE({"waveform": waveform, "sample_rate": self.sample_rate})
            return diarization
        except Exception as e:
            print(f"Diarization internal error: {e}")
            return None

    async def process_audio(self, websocket):
        print("New session connected to filter.")
        async for message in websocket:
            try:
                # Handle binary audio data
                if isinstance(message, bytes):
                    new_chunk = np.frombuffer(message, dtype=np.int16)
                    self.audio_buffer = np.concatenate([self.audio_buffer, new_chunk])
                    
                    # Status is sent based on current lock
                    is_primary = (self.primary_speaker_label is None or not self.should_mute)
                    await websocket.send(json.dumps({
                        "type": "speaker_status",
                        "is_primary": is_primary,
                        "speaker": self.primary_speaker_label or "WARMUP"
                    }))

                    # Buffer management
                    MAX_BUFFER = self.sample_rate * 10 
                    if len(self.audio_buffer) > MAX_BUFFER:
                        self.audio_buffer = self.audio_buffer[-int(self.sample_rate * self.window_size):]

                    # Process window
                    if len(self.audio_buffer) >= self.sample_rate * self.window_size:
                        start_time = time.perf_counter()
                        diarization = await asyncio.to_thread(self.diarize_chunk, self.audio_buffer)
                        duration = time.perf_counter() - start_time
                        
                        if diarization:
                            if diarization == "SKIP_LOCKED":
                                # Primary speaker is confirmed via VAD, no change to status
                                pass
                            else:
                                if duration > 0.05:
                                    print(f"[PERF] Diarization took {duration:.3f}s (Speech Detected)")
                                
                                annotation = diarization
                                if hasattr(diarization, 'speaker_diarization'):
                                    annotation = diarization.speaker_diarization
                                
                                found_speakers = []
                                is_primary_still_here = False
                                for turn, _, speaker in annotation.itertracks(yield_label=True):
                                    if speaker not in found_speakers:
                                        found_speakers.append(speaker)
                                    if self.primary_speaker_label is None:
                                        self.primary_speaker_label = speaker
                                        print(f"--- [LOCK] Primary Speaker: {speaker} ---")
                                    if speaker == self.primary_speaker_label:
                                        is_primary_still_here = True
                                
                                if len(found_speakers) > 0:
                                    self.should_mute = not is_primary_still_here
                                    if not self.should_mute and is_primary_still_here:
                                        # We are locked on primary, we can skip next few frames
                                        self.lock_frames = 3 # Skip diarization for next ~4.5 seconds of speech
                                    if self.should_mute:
                                        print(f"[MUTE] Background speaker: {found_speakers}")
                                        self.lock_frames = 0 # Stop skipping if we hit background noise
                        
                        # Sliding window overlap
                        overlap_samples = int(self.sample_rate * (self.window_size - self.step_size))
                        self.audio_buffer = self.audio_buffer[-overlap_samples:]

                # Handle JSON commands
                elif isinstance(message, str):
                    data = json.loads(message)
                    if data.get("type") == "reset_filter":
                        print(f"--- RESETTING FILTER ---")
                        self.primary_speaker_label = None
                        self.audio_buffer = np.array([], dtype=np.int16)
                        self.should_mute = False
                        self.lock_frames = 0

            except Exception as e:
                if "ConnectionClosed" not in str(type(e)):
                    print(f"Filter Error: {e}")

async def main():
    async def handler(websocket):
        filter_service = SmartAudioFilter()
        await filter_service.process_audio(websocket)

    async with websockets.serve(
        handler, 
        "0.0.0.0", 
        5001,
        ping_timeout=30,
        ping_interval=10
    ):
        print("Smart Audio Filter (Binary + VAD + Global Models) started on port 5001")
        await asyncio.Future()

if __name__ == "__main__":
    asyncio.run(main())

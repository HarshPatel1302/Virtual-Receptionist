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

# Load the diarization pipeline (Requires HF_TOKEN env var)
# Acceptance of terms on HuggingFace is required for:
# 1. pyannote/speaker-diarization-3.1
# 2. pyannote/segmentation-3.0
HF_TOKEN = os.getenv("HF_TOKEN", "")

class SmartAudioFilter:
    def __init__(self):
        print("Initializing pyannote/speaker-diarization-3.1...")
        self.pipeline = Pipeline.from_pretrained(
            "pyannote/speaker-diarization-3.1",
            token=HF_TOKEN
        )
        # Move to GPU if available
        self.device = torch.device("cpu")
        if torch.cuda.is_available():
            self.device = torch.device("cuda")
        elif torch.backends.mps.is_available():
            self.device = torch.device("mps")
        
        self.pipeline.to(self.device)
        print(f"Running on device: {self.device}")
        
        self.primary_speaker_label = None
        self.audio_buffer = np.array([], dtype=np.int16)
        self.sample_rate = 16000
        self.window_size = 1.5 # Reduced from 2.0 for faster response
        self.should_mute = False 

    def diarize_chunk(self, audio_data):
        if audio_data is None or len(audio_data) == 0:
            return None
            
        # Quick energy check to skip silence and avoid internal pyannote warnings
        # Using a small epsilon to avoid division by zero or empty slice issues
        try:
            energy = np.sqrt(np.mean(audio_data.astype(np.float32)**2))
            if energy < 5.0:  # Threshold for "absolute" silence in 16-bit PCM
                return None
        except Exception:
            return None

        # Convert to torch tensor and normalize to [-1, 1]
        waveform = torch.from_numpy(audio_data).float().unsqueeze(0) / 32768.0
        
        try:
            # Run diarization
            diarization = self.pipeline({"waveform": waveform, "sample_rate": self.sample_rate})
            return diarization
        except Exception as e:
            print(f"Diarization internal error: {e}")
            return None

    async def process_audio(self, websocket):
        print("Filter connected and listening...")
        async for message in websocket:
            try:
                data = json.loads(message)
                
                # Handle filter reset command
                if data.get("type") == "reset_filter":
                    print(f"--- RESETTING PRIMARY SPEAKER (Was: {self.primary_speaker_label}) ---")
                    self.primary_speaker_label = None
                    self.audio_buffer = np.array([], dtype=np.int16)
                    self.should_mute = False
                    continue

                if data.get("type") == "audio":
                    # DECODE BASE64 FIRST (Critical Fix)
                    try:
                        audio_base64 = data["audio"]
                        audio_binary = base64.b64decode(audio_base64)
                        new_chunk = np.frombuffer(audio_binary, dtype=np.int16)
                        self.audio_buffer = np.concatenate([self.audio_buffer, new_chunk])
                    except Exception as e:
                        print(f"Decoding Error: {e}")
                        continue

                    # --- IMMEDIATE PASS-THROUGH LOGIC ---
                    # Only send if not explicitly muted by the last diarization check
                    if not self.should_mute:
                        await websocket.send(json.dumps({
                            "type": "filtered_audio",
                            "audio": audio_base64,
                            "speaker": self.primary_speaker_label or "INITIAL_WAVE"
                        }))
                    elif self.primary_speaker_label is None:
                        # Warmup always sends
                        await websocket.send(json.dumps({
                            "type": "filtered_audio",
                            "audio": audio_base64,
                            "speaker": "WARMUP"
                        }))

                    # Prevent buffer from growing infinitely if diarization is slow
                    MAX_BUFFER = self.sample_rate * 10 # 10 seconds max
                    if len(self.audio_buffer) > MAX_BUFFER:
                        print(f"[WARN] Buffer overflow ({len(self.audio_buffer)} samples), clearing...")
                        self.audio_buffer = self.audio_buffer[-int(self.sample_rate * self.window_size):]

                    # Only run diarization when we have enough audio for the window
                    if len(self.audio_buffer) >= self.sample_rate * self.window_size:
                        start_time = time.perf_counter()
                        diarization = await asyncio.to_thread(self.diarize_chunk, self.audio_buffer)
                        duration = time.perf_counter() - start_time
                        
                        if duration > 0.05: # Log every diarization call that happens
                             print(f"[PERF] Diarization took {duration:.3f}s")
                        
                        annotation = None
                        if diarization and hasattr(diarization, 'speaker_diarization'):
                            annotation = diarization.speaker_diarization
                        elif diarization and hasattr(diarization, 'itertracks'):
                            annotation = diarization
                        
                        # Find the labels
                        if annotation:
                            found_speakers = []
                            is_primary_still_here = False
                            for turn, _, speaker in annotation.itertracks(yield_label=True):
                                if speaker not in found_speakers:
                                    found_speakers.append(speaker)
                                    
                                if self.primary_speaker_label is None:
                                    self.primary_speaker_label = speaker
                                    print(f"\n--- [NEW SESSION] LOCKING ON PRIMARY SPEAKER: {speaker} ---")
                                
                                if speaker == self.primary_speaker_label:
                                    is_primary_still_here = True
                            
                            # Update mute status: if we only found speakers who are NOT primary, mute.
                            # If no speakers found (silence), don't mute (let noise floor handle it)
                            if len(found_speakers) > 0:
                                self.should_mute = not is_primary_still_here
                                if self.should_mute:
                                    print(f"[MUTE] Background speaker detected: {found_speakers}. Muting until primary returns.")
                                else:
                                    # print(f"[LIVE] Primary speaker {self.primary_speaker_label} active.")
                                    pass
                            else:
                                self.should_mute = False # Default to open on silence
                        
                        # Keep 1.0s overlap for the next window to perform 'sliding window' diarization
                        # This means we re-run the check every 0.5s (1.5s window - 1.0s overlap)
                        overlap_samples = int(self.sample_rate * 1.0)
                        if len(self.audio_buffer) > overlap_samples:
                            self.audio_buffer = self.audio_buffer[len(self.audio_buffer) - overlap_samples:]
                        else:
                            self.audio_buffer = np.array([], dtype=np.int16)

            except Exception as e:
                if "ConnectionClosed" not in str(type(e)):
                    print(f"Filter Error: {e}")

async def main():
    filter_service = SmartAudioFilter()
    # Increase ping_timeout and ping_interval to prevent disconnects during heavy GPU processing
    async with websockets.serve(
        filter_service.process_audio, 
        "localhost", 
        5001,
        ping_timeout=30,
        ping_interval=10
    ):
        print("Smart Audio Filter Service started on port 5001")
        await asyncio.Future()  # run forever

if __name__ == "__main__":
    asyncio.run(main())

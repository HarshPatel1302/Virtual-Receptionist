import asyncio
import json
import numpy as np
import torch
import websockets
from pyannote.audio import Pipeline
import os
import io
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
        self.window_size = 2.0 # 2 seconds window for diarization

    def diarize_chunk(self, audio_data):
        # Convert to torch tensor and normalize to [-1, 1]
        waveform = torch.from_numpy(audio_data).float().unsqueeze(0) / 32768.0
        
        # Run diarization
        diarization = self.pipeline({"waveform": waveform, "sample_rate": self.sample_rate})
        return diarization

    async def process_audio(self, websocket):
        print("Filter connected and listening...")
        async for message in websocket:
            try:
                data = json.loads(message)
                if data["type"] == "audio":
                    # Convert base64 PCM back to numpy array
                    audio_bytes = bytes(data["audio"], "utf-8")
                    new_chunk = np.frombuffer(audio_bytes, dtype=np.int16)
                    self.audio_buffer = np.concatenate([self.audio_buffer, new_chunk])

                    # Only run diarization when we have enough audio for the window
                    if len(self.audio_buffer) >= self.sample_rate * self.window_size:
                        diarization = self.diarize_chunk(self.audio_buffer)
                        
                        annotation = None
                        if hasattr(diarization, 'speaker_diarization'):
                            annotation = diarization.speaker_diarization
                        elif hasattr(diarization, 'itertracks'):
                            annotation = diarization
                        
                        if annotation is None:
                            # Clear buffer to avoid getting stuck
                            self.audio_buffer = self.audio_buffer[int(self.sample_rate * 0.5):]
                            continue

                        is_primary = False
                        found_speakers = []
                        
                        # Find the labels
                        for turn, _, speaker in annotation.itertracks(yield_label=True):
                            if speaker not in found_speakers:
                                found_speakers.append(speaker)
                                
                            if self.primary_speaker_label is None:
                                self.primary_speaker_label = speaker
                                print(f"--- LOCKING ON PRIMARY SPEAKER: {speaker} ---")
                            
                            if speaker == self.primary_speaker_label:
                                is_primary = True
                        
                        if is_primary:
                            # If primary is talking, send the audio through
                            await websocket.send(json.dumps({
                                "type": "filtered_audio",
                                "audio": data["audio"],
                                "speaker": self.primary_speaker_label
                            }))
                        else:
                            if len(found_speakers) > 0:
                                print(f"Filtering out background noise (Speakers found: {found_speakers}, Primary is: {self.primary_speaker_label})")
                            # If silence (no speakers found), we don't send audio to Gemini to save bandwidth/noise
                        
                        # Keep a small overlap for the next window
                        self.audio_buffer = self.audio_buffer[int(self.sample_rate * 0.5):]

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

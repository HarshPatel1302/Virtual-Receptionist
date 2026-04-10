class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bufferSize = 4096;
    this.buffer = new Float32Array(this.bufferSize);
    this.bufferIndex = 0;
    this.noiseFloor = 0.002;
    this.alpha = 0.001;
    this.sensitivityScale = 1.2;
    
    // VAD Hangover: Keep sending for N chunks after sound stops
    this.hangoverChunks = 0;
    this.MAX_HANGOVER = 15; // ~200-400ms depending on buffer size
    this.bufferHasSound = false;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const samples = input[0];
    
    // Calculate current RMS for this chunk (usually 128 samples)
    let sumSquares = 0;
    for (let i = 0; i < samples.length; i++) {
      sumSquares += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sumSquares / samples.length);

    // Adaptively update noise floor
    if (rms < this.noiseFloor * 1.5 && rms > 0.0001) {
      this.noiseFloor = (this.alpha * rms) + (1 - this.alpha) * this.noiseFloor;
    }
    this.noiseFloor = Math.min(this.noiseFloor, 0.01);

    // Dynamic threshold 
    const dynamicThreshold = Math.max(0.003, this.noiseFloor * this.sensitivityScale);
    let chunkHasSound = rms > dynamicThreshold;
    
    if (chunkHasSound) {
        this.hangoverChunks = this.MAX_HANGOVER;
        this.bufferHasSound = true;
    } else if (this.hangoverChunks > 0) {
        this.hangoverChunks--;
        chunkHasSound = true;
    }

    this.port.postMessage({ type: "volume", volume: rms, threshold: dynamicThreshold });

    for (let i = 0; i < samples.length; i++) {
      this.buffer[this.bufferIndex++] = samples[i];

      if (this.bufferIndex >= this.bufferSize) {
        // If ANY chunk within this 4096-sample buffer had sound, send it
        if (this.bufferHasSound || this.hangoverChunks > 0) {
          const int16Buffer = new Int16Array(this.bufferSize);
          for (let j = 0; j < this.bufferSize; j++) {
            int16Buffer[j] = Math.max(
              -32768,
              Math.min(32767, Math.floor(this.buffer[j] * 32768))
            );
          }
          this.port.postMessage({ type: "audio", buffer: int16Buffer }, [int16Buffer.buffer]);
        }
        
        // Reset for next large buffer
        this.bufferIndex = 0;
        this.bufferHasSound = false;
      }
    }
    return true;
  }
}

registerProcessor("audio-processor", AudioProcessor);


class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bufferSize = 2048; // Latency: 128ms at 16kHz
    this.buffer = new Float32Array(this.bufferSize);
    this.bufferIndex = 0;
    this.noiseFloor = 0.002;
    this.alpha = 0.001;
    this.sensitivityScale = 1.2;
    
    // VAD UI: Track sound for visual feedback only
    this.hasSoundUI = false;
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
    if (chunkHasSound) this.hasSoundUI = true;

    // Send volume event for UI indicators
    this.port.postMessage({ type: "volume", volume: rms, threshold: dynamicThreshold });

    for (let i = 0; i < samples.length; i++) {
      this.buffer[this.bufferIndex++] = samples[i];

      if (this.bufferIndex >= this.bufferSize) {
        // CONTINUOUS STREAMING: Always send audio (including silence)
        // This is critical for Gemini's server-side endpointing.
        const int16Buffer = new Int16Array(this.bufferSize);
        for (let j = 0; j < this.bufferSize; j++) {
          int16Buffer[j] = Math.max(
            -32768,
            Math.min(32767, Math.floor(this.buffer[j] * 32768))
          );
        }
        
        // Send the complete buffer regardless of sound level
        this.port.postMessage({ type: "audio", buffer: int16Buffer }, [int16Buffer.buffer]);
        
        // Reset for next large buffer
        this.bufferIndex = 0;
        this.hasSoundUI = false;
      }
    }
    return true;
  }
}

registerProcessor("audio-processor", AudioProcessor);


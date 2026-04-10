class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bufferSize = 4096;
    this.buffer = new Float32Array(this.bufferSize);
    this.bufferIndex = 0;
    this.noiseFloor = 0.005; // Initial estimate
    this.alpha = 0.01; // Smoothing factor for noise floor tracking
    this.sensitivityScale = 1.5; // Trigger at 1.5x noise floor
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const samples = input[0];
    
    // Calculate current RMS for this chunk
    let sumSquares = 0;
    for (let i = 0; i < samples.length; i++) {
      sumSquares += samples[i] * samples[i];
    }
    const rms = Math.sqrt(sumSquares / samples.length);

    // Adaptively update noise floor if the sound is "steady" (likely background)
    if (rms < this.noiseFloor * 2) {
      this.noiseFloor = (this.alpha * rms) + (1 - this.alpha) * this.noiseFloor;
    }

    // Dynamic threshold based on current noise environment
    const dynamicThreshold = Math.max(0.005, this.noiseFloor * this.sensitivityScale);
    let hasSound = rms > dynamicThreshold;

    this.port.postMessage({ type: "volume", volume: rms, threshold: dynamicThreshold });

    for (let i = 0; i < samples.length; i++) {
      this.buffer[this.bufferIndex++] = samples[i];

      if (this.bufferIndex >= this.bufferSize) {
        if (hasSound) {
          const int16Buffer = new Int16Array(this.bufferSize);
          for (let j = 0; j < this.bufferSize; j++) {
            int16Buffer[j] = Math.max(
              -32768,
              Math.min(32767, Math.floor(this.buffer[j] * 32768))
            );
          }
          this.port.postMessage({ type: "audio", buffer: int16Buffer }, [int16Buffer.buffer]);
        }
        this.bufferIndex = 0;
      }
    }
    return true;
  }
}

registerProcessor("audio-processor", AudioProcessor);


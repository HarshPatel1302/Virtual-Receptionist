class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bufferSize = 4096;
    this.buffer = new Float32Array(this.bufferSize);
    this.bufferIndex = 0;
    this.silenceThreshold = 0.005; // Adjust this to sensitivity needs
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || !input[0]) return true;

    const samples = input[0];
    
    // Check if there is any significant sound in this chunk
    let hasSound = false;
    let sumSquares = 0;
    for (let i = 0; i < samples.length; i++) {
      const val = samples[i];
      if (Math.abs(val) > this.silenceThreshold) {
        hasSound = true;
      }
      sumSquares += val * val;
    }

    // Calculate root mean square for volume feedback
    const rms = Math.sqrt(sumSquares / samples.length);
    this.port.postMessage({ type: "volume", volume: rms });

    for (let i = 0; i < samples.length; i++) {
      this.buffer[this.bufferIndex++] = samples[i];

      if (this.bufferIndex >= this.bufferSize) {
        // Only process and send if we heard something in this window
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


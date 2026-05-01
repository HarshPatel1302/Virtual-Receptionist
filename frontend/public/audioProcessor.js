class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.bufferSize = 2048;
    this.buffer = new Float32Array(this.bufferSize);
    this.bufferIndex = 0;
  }

  process(inputs, outputs, parameters) {
    const input = inputs[0];
    if (input.length > 0) {
      const channelData = input[0];
      
      // Calculate RMS (Volume)
      let sum = 0;
      for (let i = 0; i < channelData.length; i++) {
        sum += channelData[i] * channelData[i];
        
        // Accumulate for buffer
        this.buffer[this.bufferIndex++] = channelData[i];
        
        // When buffer is full, send to main thread
        if (this.bufferIndex >= this.bufferSize) {
          const pcmBuffer = new Int16Array(this.bufferSize);
          for (let j = 0; j < this.bufferSize; j++) {
            // Convert Float32 to Int16 PCM
            const s = Math.max(-1, Math.min(1, this.buffer[j]));
            pcmBuffer[j] = s < 0 ? s * 0x8000 : s * 0x7FFF;
          }
          
          this.port.postMessage({
            type: "audio",
            buffer: pcmBuffer
          });
          
          this.bufferIndex = 0;
        }
      }
      
      const rms = Math.sqrt(sum / channelData.length);
      this.port.postMessage({
        type: "volume",
        volume: rms
      });
    }
    return true;
  }
}

registerProcessor("audio-processor", AudioProcessor);

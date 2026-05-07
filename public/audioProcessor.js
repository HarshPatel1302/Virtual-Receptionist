/**
 * AudioWorklet — captures the visitor mic at 16 kHz, aggregates 40 ms PCM
 * frames, and tracks an adaptive noise-floor so the main thread can reject
 * audio coming from anyone NOT standing close to the kiosk.
 *
 * Why 40 ms (640 samples)? Google's Live API guidance recommends 20–40 ms
 * chunks; the previous 128 ms (2048-sample) buffer was 3x the upper bound
 * and added measurable first-token latency.
 *
 * Why an adaptive noise floor? In a public lobby the visitor stands ~30–60 cm
 * from the mic; bystanders / chatter are 2 m+ away. With AGC OFF, that's a
 * 12–30 dB amplitude gap. We track the rolling-quietest RMS as ambient and
 * require visitor speech to exceed it by a margin — this is what gives us
 * "only the user's voice" without speaker-embedding ML.
 *
 * postMessage uses a transferable ArrayBuffer (zero copy).
 */

const FRAME_SAMPLES = 640;            // 40 ms at 16 kHz
const NOISE_FLOOR_MIN = 0.0008;       // never gate when room is genuinely silent
const NOISE_FLOOR_INIT = 0.005;
const ALPHA_DOWN = 0.4;               // fast decay  -> catch a sudden quiet room
const ALPHA_UP = 0.05;                // slow rise   -> bystander voice can't lift the floor

class AudioProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buf = new Float32Array(FRAME_SAMPLES);
    this.bufIdx = 0;
    this.noiseFloor = NOISE_FLOOR_INIT;
  }

  process(inputs) {
    const input = inputs[0];
    if (!input || input.length === 0) return true;
    const channel = input[0];
    if (!channel) return true;

    let qSum = 0;
    for (let i = 0; i < channel.length; i++) {
      const s = channel[i];
      qSum += s * s;
      this.buf[this.bufIdx++] = s;

      if (this.bufIdx >= FRAME_SAMPLES) {
        // Compute frame RMS over the just-completed 40 ms window.
        let fSum = 0;
        for (let j = 0; j < FRAME_SAMPLES; j++) fSum += this.buf[j] * this.buf[j];
        const frameRms = Math.sqrt(fSum / FRAME_SAMPLES);

        // Adaptive noise floor: snap downward, drift upward. The floor tracks
        // the *quietest* recent moment, so a loud bystander can't raise the
        // bar for the visitor.
        const alpha = frameRms < this.noiseFloor ? ALPHA_DOWN : ALPHA_UP;
        this.noiseFloor += alpha * (frameRms - this.noiseFloor);
        const floor = Math.max(this.noiseFloor, NOISE_FLOOR_MIN);

        // Float32 -> Int16 PCM
        const pcm = new Int16Array(FRAME_SAMPLES);
        for (let j = 0; j < FRAME_SAMPLES; j++) {
          const x = Math.max(-1, Math.min(1, this.buf[j]));
          pcm[j] = x < 0 ? x * 0x8000 : x * 0x7FFF;
        }

        // Transferable: hands the underlying buffer to the main thread,
        // avoiding a copy. Cannot reuse `pcm` after this — we allocate a
        // fresh Int16Array next iteration anyway.
        this.port.postMessage(
          { type: 'audio', pcm: pcm.buffer, rms: frameRms, floor },
          [pcm.buffer]
        );

        this.bufIdx = 0;
      }
    }

    // Per-quantum volume (~3 ms cadence). Main thread rate-limits to rAF
    // so this firehose never drives a React re-render.
    const qRms = Math.sqrt(qSum / channel.length);
    this.port.postMessage({ type: 'volume', volume: qRms });

    return true;
  }
}

registerProcessor('audio-processor', AudioProcessor);

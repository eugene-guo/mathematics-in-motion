/**
 * AudioWorkletProcessor that downsamples browser microphone Float32 audio
 * (typically 48kHz or 44.1kHz) to 16kHz signed 16-bit little-endian PCM
 * in ~40ms (640-sample) frames with RMS amplitude metering.
 */

declare abstract class AudioWorkletProcessor {
  readonly port: MessagePort;
  process(
    inputs: Float32Array[][],
    outputs: Float32Array[][],
    parameters: Record<string, Float32Array>,
  ): boolean;
}

declare function registerProcessor(
  name: string,
  processorCtor: new () => AudioWorkletProcessor,
): void;

declare const sampleRate: number;

const TARGET_SAMPLE_RATE = 16000;
const CHUNK_SAMPLES = 640; // 40ms at 16kHz

class Pcm16CaptureProcessor extends AudioWorkletProcessor {
  private readonly outBuffer = new Int16Array(CHUNK_SAMPLES);
  private outIndex = 0;
  private phase = 0;
  private lastSample = 0;
  private energyAcc = 0;

  process(inputs: Float32Array[][]): boolean {
    const channel = inputs[0]?.[0];
    if (!channel || channel.length === 0) {
      return true;
    }

    const ratio = sampleRate / TARGET_SAMPLE_RATE;

    while (this.phase < channel.length) {
      const idx = Math.floor(this.phase);
      const frac = this.phase - idx;
      const s0 = idx === 0 && this.phase < 1 ? this.lastSample : channel[idx];
      const s1 = idx + 1 < channel.length ? channel[idx + 1] : channel[idx];
      const interpolated = s0 + (s1 - s0) * frac;

      const clamped = Math.max(-1, Math.min(1, interpolated));
      this.energyAcc += clamped * clamped;
      this.outBuffer[this.outIndex++] = clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);

      if (this.outIndex >= CHUNK_SAMPLES) {
        const rms = Math.sqrt(this.energyAcc / CHUNK_SAMPLES);
        const copy = new Int16Array(this.outBuffer);
        this.port.postMessage({ pcm16: copy.buffer, rms }, [copy.buffer]);
        this.outIndex = 0;
        this.energyAcc = 0;
      }

      this.phase += ratio;
    }

    this.lastSample = channel[channel.length - 1];
    this.phase -= channel.length;
    return true;
  }
}

registerProcessor('pcm16-capture-processor', Pcm16CaptureProcessor);

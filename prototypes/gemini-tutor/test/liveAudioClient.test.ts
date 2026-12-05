import { describe, expect, it } from 'vitest';
import {
  arrayBufferToBase64,
  base64ToInt16Array,
} from '../client/liveAudioClient.js';

describe('liveAudioClient audio codecs', () => {
  it('round-trips 16-bit signed PCM little-endian frames through base64 accurately', () => {
    const samples = new Int16Array([-32768, -12345, -1, 0, 1, 16384, 32767]);
    const encoded = arrayBufferToBase64(samples.buffer);
    const decoded = base64ToInt16Array(encoded);

    expect(Array.from(decoded)).toEqual(Array.from(samples));
  });
});

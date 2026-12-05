import { describe, expect, it } from 'vitest';
import {
  A4_FREQ_HZ,
  PIANO_OCTAVE_KEYS,
  detectPitchAutocorrelation,
  findRisingZeroCrossing,
  frequencyToMusicalNote,
  generateToneSamples,
  midiToFrequency,
  semitoneToFrequency,
} from './soundEngine';

describe('soundEngine - Equal Temperament & Octave Ratio Law', () => {
  it('follows exponential octave law f_n = f_0 * 2^(n/12) where +12 semitones doubles f and halves T', () => {
    const a4 = frequencyToMusicalNote(A4_FREQ_HZ);
    const a5Freq = semitoneToFrequency(12, A4_FREQ_HZ);
    const a5 = frequencyToMusicalNote(a5Freq);

    expect(a4.noteName).toBe('A4');
    expect(a4.centsError).toBeCloseTo(0, 6);
    expect(a5.noteName).toBe('A5');
    expect(a5.frequencyHz).toBeCloseTo(880, 6);

    // Doubling frequency halves period T = 1/f and doubles angular speed B = 2*pi*f
    expect(a5.periodMs).toBeCloseTo(a4.periodMs / 2, 6);
    expect(a5.angularSpeedRadPerSec).toBeCloseTo(a4.angularSpeedRadPerSec * 2, 6);

    // C4 -> C5 octave spans 12 semitones
    expect(PIANO_OCTAVE_KEYS).toHaveLength(13);
    expect(PIANO_OCTAVE_KEYS[0].noteName).toBe('C4');
    expect(PIANO_OCTAVE_KEYS[12].noteName).toBe('C5');
    expect(PIANO_OCTAVE_KEYS[12].frequencyHz).toBeCloseTo(PIANO_OCTAVE_KEYS[0].frequencyHz * 2, 4);
  });

  it('computes accurate musical note names and cents deviation', () => {
    const sharpA4 = frequencyToMusicalNote(440 * Math.pow(2, 25 / 1200)); // +25 cents sharp
    expect(sharpA4.noteName).toBe('A4');
    expect(sharpA4.centsError).toBeCloseTo(25, 2);

    const c4 = frequencyToMusicalNote(midiToFrequency(60));
    expect(c4.noteName).toBe('C4');
    expect(c4.frequencyHz).toBeCloseTo(261.6256, 3);
  });
});

describe('soundEngine - YIN Autocorrelation Pitch Detection', () => {
  it('accurately detects pure and harmonic-rich tones across musical octaves without octave errors', () => {
    const sampleRate = 44100;
    const testCases = [
      { freq: 220, expectedNote: 'A3', h2: 0.4, h3: 0.2 },
      { freq: 261.63, expectedNote: 'C4', h2: 0.35, h3: 0.15 },
      { freq: 440, expectedNote: 'A4', h2: 0.0, h3: 0.0 },
      { freq: 659.25, expectedNote: 'E5', h2: 0.3, h3: 0.1 },
      { freq: 880, expectedNote: 'A5', h2: 0.25, h3: 0.0 },
    ];

    for (const tc of testCases) {
      const buf = generateToneSamples({
        frequencyHz: tc.freq,
        sampleRate,
        length: 2048,
        amplitude: 0.7,
        harmonic2: tc.h2,
        harmonic3: tc.h3,
      });

      const res = detectPitchAutocorrelation(buf, sampleRate);
      expect(res.frequencyHz).not.toBeNull();
      expect(Math.abs((res.frequencyHz as number) - tc.freq) / tc.freq).toBeLessThan(0.004);
      expect(res.confidence).toBeGreaterThan(0.9);
      expect(res.note?.noteName).toBe(tc.expectedNote);
      expect(Math.abs(res.note?.centsError ?? 99)).toBeLessThan(8);
    }
  });

  it('rejects silence cleanly and locks rising zero crossings', () => {
    const silent = new Float32Array(2048);
    const res = detectPitchAutocorrelation(silent, 44100);
    expect(res.frequencyHz).toBeNull();
    expect(res.confidence).toBe(0);

    const wave = generateToneSamples({
      frequencyHz: 440,
      sampleRate: 44100,
      length: 512,
      phaseRad: -1.1,
    });
    const zc = findRisingZeroCrossing(wave);
    expect(zc).toBeGreaterThan(0);
    expect(wave[zc - 1]).toBeLessThanOrEqual(0);
    expect(wave[zc]).toBeGreaterThan(0);
  });
});

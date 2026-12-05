import { describe, expect, it } from 'vitest';
import {
  createBouncePresetTrial,
  createSimulatedBounceTrial,
  detectBouncePeaks,
  evaluateBounceHeight,
  fitGeometricDecay,
  generateBounceTrajectory,
  interpolateBounceHeight,
  type BouncePresetId,
} from './bounceEngine';

describe('bounceEngine - Peak Detection & Geometric Decay Fitting', () => {
  it('detects exact bounce peaks and recovers r, e = sqrt(r), and energy loss on clean trajectories', () => {
    const h0 = 160;
    const trueR = 0.75;
    const samples = generateBounceTrajectory({
      h0Cm: h0,
      commonRatio: trueR,
      numBounces: 6,
      sampleRateHz: 120,
    });

    const peaks = detectBouncePeaks(samples);
    expect(peaks.length).toBe(7); // h_0 .. h_6
    expect(peaks[0].heightCm).toBeCloseTo(h0, 1);

    for (let n = 1; n < peaks.length; n++) {
      expect(peaks[n].heightCm).toBeCloseTo(h0 * Math.pow(trueR, n), 0);
      expect(peaks[n].ratioFromPrev).toBeCloseTo(trueR, 2);
      expect(peaks[n].energyLostPctFromPrev).toBeCloseTo(25, 0);
    }

    const fit = fitGeometricDecay(peaks);
    expect(fit.source).toBe('fitted');
    expect(fit.h0).toBeCloseTo(h0, 0);
    expect(fit.commonRatio).toBeCloseTo(trueR, 3);
    expect(fit.restitution).toBeCloseTo(Math.sqrt(trueR), 3);
    expect(fit.energyLostPct).toBeCloseTo(25, 1);
    expect(fit.rSquared).toBeGreaterThan(0.999);
    // Infinite GP sum: h0 * (1 + r) / (1 - r) = 160 * 1.75 / 0.25 = 1120 cm
    expect(fit.infiniteTotalDistanceCm).toBeCloseTo(1120, 0);
  });

  it('produces reproducible realistic measured presets for tennis, basketball, and ping_pong', () => {
    const expectations: Array<{ id: BouncePresetId; targetR: number }> = [
      { id: 'tennis', targetR: 0.72 },
      { id: 'basketball', targetR: 0.81 },
      { id: 'ping_pong', targetR: 0.85 },
    ];

    for (const { id, targetR } of expectations) {
      const trialA = createBouncePresetTrial(id);
      const trialB = createBouncePresetTrial(id);

      expect(trialA.source).toBe('measured');
      expect(trialA.decayFit.source).toBe('fitted');
      expect(trialA.peaks.length).toBeGreaterThanOrEqual(7);
      expect(Math.abs(trialA.decayFit.commonRatio - targetR)).toBeLessThan(0.025);
      expect(trialA.decayFit.rSquared).toBeGreaterThan(0.99);
      expect(trialA.decayFit.energyLostPct).toBeCloseTo((1 - trialA.decayFit.commonRatio) * 100, 5);
      expect(trialA.peaks).toEqual(trialB.peaks);
    }
  });

  it('tags simulated trials honestly and evaluates h_n = h_0 * r^n cleanly', () => {
    const sim = createSimulatedBounceTrial({ h0Cm: 200, commonRatio: 0.8, numBounces: 5 });
    expect(sim.source).toBe('simulated');
    expect(sim.decayFit.source).toBe('simulated');
    expect(sim.decayFit.energyLostPct).toBeCloseTo(20, 5);
    expect(evaluateBounceHeight(sim.decayFit, 3)).toBeCloseTo(200 * 0.512, 5);

    // Interpolation sanity
    expect(interpolateBounceHeight(sim.samples, 0)).toBeCloseTo(200, 1);
    expect(interpolateBounceHeight(sim.samples, sim.peaks[1].t)).toBeCloseTo(160, 0);
  });
});

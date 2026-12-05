import { describe, expect, it } from 'vitest';
import type { RawTrackingPoint } from '../../../shared/contracts';
import {
  analyzeStrobeClustering,
  buildCapturedTrialFromPoints,
  createSimulatedModel,
  createSimulatedTrial,
  evaluateSineModel,
  fitCircle,
  fitSineModel,
  reconstructMotion,
  selectStrobeIndices,
} from './mathEngine';
import { createAllDemoTrials, createDemoTrial, type DemoTrialPresetId } from './demoTrials';

function makeCircularRawPoints(params: {
  cx: number;
  cy: number;
  radius: number;
  omega: number;
  phase: number;
  durationSec: number;
  fps: number;
  aspectRatio?: number;
  noiseSigma?: number;
  seed?: number;
}): RawTrackingPoint[] {
  const aspect = params.aspectRatio ?? 1.0;
  const noise = params.noiseSigma ?? 0;
  let state = (params.seed ?? 42) >>> 0;
  const rand = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const randn = () => Math.sqrt(-2 * Math.log(Math.max(1e-12, rand()))) * Math.cos(2 * Math.PI * rand());

  const steps = Math.round(params.durationSec * params.fps);
  const pts: RawTrackingPoint[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / params.fps;
    const theta = params.omega * t + params.phase;
    const nx = params.cx + (params.radius * Math.cos(theta)) / aspect + randn() * noise;
    const ny = params.cy - params.radius * Math.sin(theta) + randn() * noise;
    pts.push({
      t,
      nx,
      ny,
      radiusNorm: 0.03,
      confidence: 0.95,
    });
  }
  return pts;
}

describe('mathEngine - Circle Fitting', () => {
  it('recovers center and radius within <0.5% error on clean and noisy full circles', () => {
    const trueCx = 0.48;
    const trueCy = 0.53;
    const trueR = 0.24;

    const noisyPts = makeCircularRawPoints({
      cx: trueCx,
      cy: trueCy,
      radius: trueR,
      omega: Math.PI * 2,
      phase: 0.3,
      durationSec: 3.0,
      fps: 60,
      noiseSigma: 0.002,
      seed: 1337,
    });

    // Inject occluded low-confidence outliers that must be ignored
    noisyPts.push(
      { t: 1.5, nx: 0.01, ny: 0.01, radiusNorm: 0, confidence: 0.1 },
      { t: 1.52, nx: 0.99, ny: 0.99, radiusNorm: 0, confidence: 0.0 },
    );

    const fit = fitCircle(noisyPts);

    expect(Math.abs(fit.cx - trueCx) / trueR).toBeLessThan(0.005);
    expect(Math.abs(fit.cy - trueCy) / trueR).toBeLessThan(0.005);
    expect(Math.abs(fit.radius - trueR) / trueR).toBeLessThan(0.005);
    expect(fit.rmsResidual).toBeLessThan(0.004);
    expect(fit.quality).toBeGreaterThan(0.95);
  });

  it('accurately fits partial arcs and non-square 4:3 webcam aspect ratios', () => {
    const trueCx = 0.52;
    const trueCy = 0.47;
    const trueR = 0.22;
    const aspect = 4 / 3;

    // Only 150 degrees (~0.42 revolutions) of arc
    const partialPts = makeCircularRawPoints({
      cx: trueCx,
      cy: trueCy,
      radius: trueR,
      omega: 2.6,
      phase: 0.2,
      durationSec: 1.0,
      fps: 60,
      aspectRatio: aspect,
      noiseSigma: 0.0005,
      seed: 9001,
    });

    const fit = fitCircle(partialPts, { aspectRatio: aspect });
    expect(Math.abs(fit.cx - trueCx)).toBeLessThan(0.002);
    expect(Math.abs(fit.cy - trueCy)).toBeLessThan(0.002);
    expect(Math.abs(fit.radius - trueR) / trueR).toBeLessThan(0.005);
    expect(fit.quality).toBeGreaterThan(0.98);
  });
});

describe('mathEngine - Multi-Revolution Unwrapping & Kinematics', () => {
  it('monotonically unwraps angle across 4+ CCW revolutions and distinguishes angle from time', () => {
    const omega = 4.2; // rad/s (distinct from 1 rad/s so angleRad != t)
    const duration = 6.5; // > 4 full revolutions (~27.3 rad)
    const raw = makeCircularRawPoints({
      cx: 0.5,
      cy: 0.5,
      radius: 0.25,
      omega,
      phase: 0,
      durationSec: duration,
      fps: 60,
    });

    const fit = fitCircle(raw);
    const samples = reconstructMotion(raw, fit, { targetRadiusUnits: 10 });

    expect(samples.length).toBe(raw.length);
    // Monotonically increasing across every branch cut (2pi, 4pi, 6pi, 8pi)
    for (let i = 1; i < samples.length; i++) {
      expect(samples[i].angleRad).toBeGreaterThan(samples[i - 1].angleRad);
    }

    const totalAngle = samples[samples.length - 1].angleRad - samples[0].angleRad;
    expect(totalAngle).toBeCloseTo(omega * duration, 3);
    expect(totalAngle).toBeGreaterThan(8 * Math.PI);
    // Distinct from elapsed time
    expect(Math.abs(totalAngle - duration)).toBeGreaterThan(20);

    // Check interior angular velocity & vertical velocity against analytical derivatives
    const mid = samples[Math.floor(samples.length / 2)];
    expect(mid.omegaRadPerSec).toBeCloseTo(omega, 2);
    const expectedVy = 10 * omega * Math.cos(omega * mid.t);
    expect(Math.abs(mid.vy - expectedVy) / Math.abs(expectedVy)).toBeLessThan(0.005);

    // Central-difference mode (windowRadius = 1) achieves even tighter derivative accuracy on clean data
    const cdSamples = reconstructMotion(raw, fit, {
      targetRadiusUnits: 10,
      derivativeWindowRadius: 1,
    });
    const cdMid = cdSamples[Math.floor(cdSamples.length / 2)];
    expect(Math.abs(cdMid.vy - expectedVy) / Math.abs(expectedVy)).toBeLessThan(0.001);
  });

  it('monotonically unwraps clockwise (negative omega) revolutions', () => {
    const omega = -3.5;
    const duration = 5.0;
    const raw = makeCircularRawPoints({
      cx: 0.5,
      cy: 0.5,
      radius: 0.2,
      omega,
      phase: 0.4,
      durationSec: duration,
      fps: 60,
    });

    const fit = fitCircle(raw);
    const samples = reconstructMotion(raw, fit, { targetRadiusUnits: 8 });

    for (let i = 1; i < samples.length; i++) {
      expect(samples[i].angleRad).toBeLessThan(samples[i - 1].angleRad);
    }
    const totalDelta = samples[samples.length - 1].angleRad - samples[0].angleRad;
    expect(totalDelta).toBeCloseTo(omega * duration, 3);
  });
});

describe('mathEngine - Equal-Time Strobe Clustering', () => {
  it('selects strobe indices at equal Δt and proves higher dot density & tighter spacing near extrema than midpoint', () => {
    const raw = makeCircularRawPoints({
      cx: 0.5,
      cy: 0.5,
      radius: 0.25,
      omega: Math.PI, // T = 2.0 s
      phase: 0,
      durationSec: 6.0, // 3 full cycles
      fps: 60,
    });

    const trial = buildCapturedTrialFromPoints(raw, {
      id: 'strobe-test',
      label: 'Strobe Test',
      targetRadiusUnits: 10,
      strobeIntervalSec: 1 / 15, // 15 Hz strobe -> 30 dots per cycle
    });

    const indices = selectStrobeIndices(trial.samples, 1 / 15);
    expect(indices.length).toBeGreaterThanOrEqual(88);

    // Verify timestamps are equally spaced within half a frame
    for (let i = 1; i < indices.length; i++) {
      const dt = trial.samples[indices[i]].t - trial.samples[indices[i - 1]].t;
      expect(dt).toBeCloseTo(1 / 15, 2);
    }

    const stats = analyzeStrobeClustering(trial.samples, trial.fittedModel);
    // Analytic fraction of time spent with |sin(theta)| >= 0.7 is (2*acos(0.7))/pi ~= 50.6%,
    // whereas |sin(theta)| <= 0.3 is (2*asin(0.3))/pi ~= 19.4% -> >2.5x higher dot density at extrema!
    expect(stats.extremaCount).toBeGreaterThan(stats.midpointCount * 2.0);
    expect(stats.extremaDensityFraction).toBeGreaterThan(0.45);
    expect(stats.midpointDensityFraction).toBeLessThan(0.25);

    // Vertical spacing |dy| between consecutive strobe dots must be much smaller at extrema than midpoint
    expect(stats.meanMidpointStepY).toBeGreaterThan(stats.meanExtremaStepY * 2.2);
  });
});

describe('mathEngine - Sine Model Fitter & Simulation Scaling', () => {
  it('recovers A, B, phi, C, T = 2pi/|B| with R^2 > 0.99 on noisy shifted motion', () => {
    const trueA = 12.5;
    const trueB = 3.75;
    const truePhi = -0.65;
    const trueC = 7.2;

    const raw = makeCircularRawPoints({
      cx: 0.5,
      cy: 0.5,
      radius: 0.25,
      omega: trueB,
      phase: truePhi,
      durationSec: 5.0,
      fps: 60,
      noiseSigma: 0.0025,
      seed: 777,
    });

    const fit = fitCircle(raw);
    const samples = reconstructMotion(raw, fit, {
      targetRadiusUnits: trueA,
      verticalShiftUnits: trueC,
    });
    const model = fitSineModel(samples);

    expect(model.source).toBe('fitted');
    expect(model.amplitude).toBeCloseTo(trueA, 1);
    expect(model.angularSpeed).toBeCloseTo(trueB, 2);
    expect(model.phase).toBeCloseTo(truePhi, 1);
    expect(model.verticalShift).toBeCloseTo(trueC, 1);
    expect(model.period).toBeCloseTo((2 * Math.PI) / Math.abs(trueB), 2);
    expect(model.rSquared).toBeGreaterThan(0.995);

    // Verify evaluation matches fitted curve
    const sample0 = evaluateSineModel(model, 0);
    expect(sample0.y).toBeCloseTo(model.amplitude * Math.sin(model.phase) + model.verticalShift, 6);
  });

  it('scales playback speed (2x -> B\'=2B, T\'=T/2 with A and C invariant) and preserves original measured trial', () => {
    const baseTrial = createDemoTrial('shifted_up');
    const origSource = baseTrial.source;
    const origA = baseTrial.fittedModel.amplitude;
    const origB = baseTrial.fittedModel.angularSpeed;
    const origC = baseTrial.fittedModel.verticalShift;
    const origT = baseTrial.fittedModel.period;

    // 2x playback speed
    const sim2x = createSimulatedModel(baseTrial.fittedModel, { playbackSpeed: 2 });
    expect(sim2x.source).toBe('simulated');
    expect(sim2x.angularSpeed).toBeCloseTo(origB * 2, 6);
    expect(sim2x.period).toBeCloseTo(origT / 2, 6);
    expect(sim2x.amplitude).toBeCloseTo(origA, 6);
    expect(sim2x.verticalShift).toBeCloseTo(origC, 6);

    // 0.5x playback speed + amplitude scale + vertical shift
    const simTrial = createSimulatedTrial(baseTrial, {
      playbackSpeed: 0.5,
      amplitudeScale: 1.5,
      verticalShiftOffset: -4,
    });

    expect(simTrial.source).toBe('simulated');
    expect(simTrial.fittedModel.source).toBe('simulated');
    expect(simTrial.fittedModel.angularSpeed).toBeCloseTo(origB * 0.5, 6);
    expect(simTrial.fittedModel.period).toBeCloseTo(origT * 2, 6);
    expect(simTrial.fittedModel.amplitude).toBeCloseTo(origA * 1.5, 6);
    expect(simTrial.fittedModel.verticalShift).toBeCloseTo(origC - 4, 6);

    // Original measured trial must be completely untouched
    expect(baseTrial.source).toBe(origSource);
    expect(baseTrial.fittedModel.source).toBe('fitted');
    expect(baseTrial.fittedModel.amplitude).toBe(origA);
    expect(baseTrial.fittedModel.angularSpeed).toBe(origB);
    expect(baseTrial.fittedModel.verticalShift).toBe(origC);
    expect(baseTrial.fittedModel.period).toBe(origT);
  });
});

describe('demoTrials - 4 Reproducible Presets', () => {
  it('produces reproducible trials with R^2 > 0.99 and expected parameter relationships', () => {
    const trialsA = createAllDemoTrials();
    const trialsB = createAllDemoTrials();

    const ids: DemoTrialPresetId[] = ['standard', 'large_radius', 'shifted_up', 'fast_spin'];
    for (const id of ids) {
      const tA = trialsA[id];
      const tB = trialsB[id];
      expect(tA.source).toBe('measured');
      expect(tA.fittedModel.source).toBe('fitted');
      expect(tA.fittedModel.rSquared).toBeGreaterThan(0.99);
      expect(tA.circleFit.quality).toBeGreaterThan(0.92);
      expect(tA.samples.some((s) => s.isStrobe)).toBe(true);
      // Reproducible across calls
      expect(tA.fittedModel).toEqual(tB.fittedModel);
      expect(tA.samples[42]).toEqual(tB.samples[42]);
    }

    // Pedagogical comparisons across the 4 presets
    expect(trialsA.standard.fittedModel.amplitude).toBeCloseTo(10, 0);
    expect(trialsA.large_radius.fittedModel.amplitude).toBeCloseTo(16, 0);
    expect(trialsA.large_radius.fittedModel.period).toBeCloseTo(trialsA.standard.fittedModel.period, 1);

    expect(trialsA.shifted_up.fittedModel.verticalShift).toBeCloseTo(10, 0);
    expect(trialsA.shifted_up.fittedModel.amplitude).toBeCloseTo(10, 0);

    expect(trialsA.fast_spin.fittedModel.angularSpeed).toBeCloseTo(
      trialsA.standard.fittedModel.angularSpeed * 2,
      1,
    );
    expect(trialsA.fast_spin.fittedModel.period).toBeCloseTo(
      trialsA.standard.fittedModel.period / 2,
      1,
    );
  });

  it('rejects stray radial outlier spikes (>0.35*R) and adapts strobe density to >=12 dots/rev on fast 2 rev/s hand spins', () => {
    // Fast ~2 rev/s real hand spin (T = 0.5s, B = 4*pi rad/s) at 30fps with stray walk-back/glitch outliers
    const raw = makeCircularRawPoints({
      cx: 0.5,
      cy: 0.55,
      radius: 0.24,
      omega: Math.PI * 4, // T = 0.50 s
      phase: 0.1,
      durationSec: 2.0,
      fps: 30,
      noiseSigma: 0.004,
      seed: 2026,
    });

    // Inject high-confidence stray radial spikes (e.g. walk-back / jacket glitch > 0.35*R)
    raw[3] = { ...raw[3], nx: 0.12, ny: 0.15, confidence: 0.85 };
    raw[20] = { ...raw[20], nx: 0.92, ny: 0.88, confidence: 0.82 };
    raw[45] = { ...raw[45], nx: 0.5, ny: 0.55, confidence: 0.78 }; // right at center!

    const trial = buildCapturedTrialFromPoints(raw, {
      id: 'fast-real-spin-outliers',
      label: 'Fast Hand Spin with Outliers',
      targetRadiusUnits: 10,
      strobeIntervalSec: 1 / 12, // Would only give 6 dots/rev without adaptive period/12 scaling!
    });

    // Outliers rejected -> high circle quality, accurate sine recovery, and smooth zero-jump playback!
    expect(trial.circleFit.quality).toBeGreaterThan(0.88);
    expect(trial.fittedModel.period).toBeCloseTo(0.5, 1);
    expect(trial.fittedModel.rSquared).toBeGreaterThan(0.97);
    expect(trial.durationSec).toBeGreaterThanOrEqual(3.0);

    // Verify zero-jump smooth playback along the fitted motion
    for (let i = 1; i < trial.samples.length; i++) {
      const stepY = Math.abs(trial.samples[i].y - trial.samples[i - 1].y);
      expect(stepY).toBeLessThan(3.0);
    }

    // Adaptive strobe density yields ~12 dots/rev across the clean playback window
    const strobeCount = trial.samples.filter((s) => s.isStrobe).length;
    expect(strobeCount).toBeGreaterThanOrEqual(36);
  });
});

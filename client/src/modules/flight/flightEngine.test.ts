import { describe, expect, it } from 'vitest';
import type { RawTrackingPoint } from '../../../../shared/contracts';
import {
  FLIGHT_FRAME_HEIGHT_CM,
  FLIGHT_FRAME_WIDTH_CM,
  buildFlightTrialFromPoints,
  createFlightPresetTrial,
  createSimulatedFlightTrial,
  evaluateQuadratic,
  fitQuadratic1D,
  type FlightPresetId,
} from './flightEngine';

describe('flightEngine - Quadratic Regression, Vertex & Axis of Symmetry', () => {
  it('recovers exact a, b, c, vertex (x_v, k), axis of symmetry, and R^2 > 0.999 from clean tracking points', () => {
    const trueA = -0.015;
    const trueVertexX = 112;
    const trueVertexH = 142;
    const trueB = -2 * trueA * trueVertexX;
    const trueC = trueA * trueVertexX * trueVertexX + trueVertexH;

    const raw: RawTrackingPoint[] = [];
    const steps = 60;
    const duration = 1.0;

    for (let i = 0; i <= steps; i++) {
      const frac = i / steps;
      const t = frac * duration;
      const xCm = 30 + frac * 164;
      const hCm = trueA * (xCm - trueVertexX) ** 2 + trueVertexH;
      raw.push({
        t,
        nx: xCm / FLIGHT_FRAME_WIDTH_CM,
        ny: 1 - hCm / FLIGHT_FRAME_HEIGHT_CM, // image Y increases downwards
        radiusNorm: 0.035,
        confidence: 0.95,
      });
    }

    // Add low-confidence outlier that must be filtered out
    raw.push({ t: 0.5, nx: 0.02, ny: 0.98, radiusNorm: 0, confidence: 0.1 });

    const trial = buildFlightTrialFromPoints(raw, {
      id: 'clean-throw',
      label: 'Clean Throw',
      trimToArc: false,
    });

    expect(trial.source).toBe('measured');
    expect(trial.spatialFit.source).toBe('fitted');
    expect(trial.spatialFit.a).toBeCloseTo(trueA, 5);
    expect(trial.spatialFit.b).toBeCloseTo(trueB, 3);
    expect(trial.spatialFit.c).toBeCloseTo(trueC, 2);
    expect(trial.spatialFit.vertexX).toBeCloseTo(trueVertexX, 2);
    expect(trial.spatialFit.vertexH).toBeCloseTo(trueVertexH, 2);
    expect(trial.spatialFit.axisOfSymmetryX).toBeCloseTo(trueVertexX, 2);
    expect(trial.spatialFit.rSquared).toBeGreaterThan(0.999);

    // Completed-square equivalence: a(x - x_v)^2 + k === a*x^2 + b*x + c
    for (const testX of [40, 85, 112, 160]) {
      const stdVal = evaluateQuadratic(trial.spatialFit, testX);
      const vertexVal =
        trial.spatialFit.a * (testX - trial.spatialFit.vertexX) ** 2 +
        trial.spatialFit.vertexH;
      expect(stdVal).toBeCloseTo(vertexVal, 6);
    }

    // Constant negative vertical second difference Δ²h across equal-time strobe dots
    expect(trial.secondDiffs.strobeCount).toBeGreaterThanOrEqual(9);
    expect(trial.secondDiffs.meanSecondDiff).toBeLessThan(0);
    expect(trial.secondDiffs.constancyScore).toBeGreaterThan(0.95);
    expect(trial.timeFit.rSquared).toBeGreaterThan(0.999);
    expect(trial.timeFit.effectiveGravityCmPerSec2).toBeGreaterThan(100);
  });

  it('produces reproducible demo presets with R^2 > 0.99 and distinct curvatures |a|', () => {
    const ids: FlightPresetId[] = ['arc_lob', 'high_toss', 'fast_pass'];
    const trials = ids.map((id) => createFlightPresetTrial(id));

    for (let i = 0; i < ids.length; i++) {
      const tA = trials[i];
      const tB = createFlightPresetTrial(ids[i]);
      expect(tA.source).toBe('measured');
      expect(tA.spatialFit.source).toBe('fitted');
      expect(tA.spatialFit.a).toBeLessThan(0);
      expect(tA.spatialFit.rSquared).toBeGreaterThan(0.99);
      expect(tA.secondDiffs.meanSecondDiff).toBeLessThan(0);
      expect(tA.spatialFit).toEqual(tB.spatialFit);
    }

    // High toss has steeper curvature |a| than arc lob, which is steeper than fast pass
    expect(Math.abs(trials[1].spatialFit.a)).toBeGreaterThan(Math.abs(trials[0].spatialFit.a));
    expect(Math.abs(trials[0].spatialFit.a)).toBeGreaterThan(Math.abs(trials[2].spatialFit.a));
  });

  it('creates immutable simulated quadratic overrides tagged source="simulated"', () => {
    const base = createFlightPresetTrial('arc_lob');
    const origA = base.spatialFit.a;
    const origVx = base.spatialFit.vertexX;
    const origVh = base.spatialFit.vertexH;

    const sim = createSimulatedFlightTrial(base, {
      aScale: 1.5,
      vertexXOffsetCm: 15,
      vertexHOffsetCm: -12,
    });

    expect(sim.source).toBe('simulated');
    expect(sim.spatialFit.source).toBe('simulated');
    expect(sim.spatialFit.a).toBeCloseTo(origA * 1.5, 5);
    expect(sim.spatialFit.vertexX).toBeCloseTo(origVx + 15, 4);
    expect(sim.spatialFit.vertexH).toBeCloseTo(origVh - 12, 4);

    // Original measured trial untouched
    expect(base.source).toBe('measured');
    expect(base.spatialFit.source).toBe('fitted');
    expect(base.spatialFit.a).toBe(origA);
    expect(base.spatialFit.vertexX).toBe(origVx);
    expect(base.spatialFit.vertexH).toBe(origVh);
  });

  it('handles direct fitQuadratic1D on arbitrary points cleanly', () => {
    const xs = [-2, -1, 0, 1, 2, 3];
    const ys = xs.map((x) => -2 * (x - 0.5) ** 2 + 8);
    const fit = fitQuadratic1D(xs, ys);
    expect(fit.a).toBeCloseTo(-2, 6);
    expect(fit.vertexX).toBeCloseTo(0.5, 6);
    expect(fit.vertexH).toBeCloseTo(8, 6);
    expect(fit.rSquared).toBeCloseTo(1, 6);
  });

  it('trims pre-release and post-catch jumpiness to the clean airborne parabola with smooth replay', () => {
    const raw: RawTrackingPoint[] = [];
    // Pre-release hand-fumble / walk-back frames (stationary/jumpy at bottom-left)
    for (let i = 0; i < 8; i++) {
      raw.push({
        t: i / 30,
        nx: 0.14 + (i % 2) * 0.04,
        ny: 0.85 - (i % 3) * 0.05,
        radiusNorm: 0.035,
        confidence: 0.9,
      });
    }
    // Clean airborne toss (30 frames)
    const trueA = -0.014;
    const vx = 110;
    const vh = 145;
    for (let i = 0; i <= 30; i++) {
      const t = (8 + i) / 30;
      const xCm = 32 + (i / 30) * 156;
      const hCm = trueA * (xCm - vx) ** 2 + vh;
      raw.push({
        t,
        nx: xCm / FLIGHT_FRAME_WIDTH_CM,
        ny: 1 - hCm / FLIGHT_FRAME_HEIGHT_CM,
        radiusNorm: 0.035,
        confidence: 0.95,
      });
    }
    // Post-catch jumpy frames
    for (let i = 1; i <= 8; i++) {
      raw.push({
        t: (38 + i) / 30,
        nx: 0.88 - (i % 2) * 0.05,
        ny: 0.72 + (i % 2) * 0.12,
        radiusNorm: 0.035,
        confidence: 0.9,
      });
    }

    const trial = buildFlightTrialFromPoints(raw, {
      id: 'live-trimmed-throw',
      label: 'Live Trimmed Throw',
      trimToArc: true,
    });

    expect(trial.spatialFit.vertexX).toBeCloseTo(vx, 0);
    expect(trial.spatialFit.vertexH).toBeCloseTo(vh, 0);
    expect(trial.spatialFit.rSquared).toBeGreaterThan(0.99);
    expect(trial.secondDiffs.constancyScore).toBeGreaterThan(0.98);

    // Verify smooth monotonic horizontal glide with zero pre/post jumpiness
    for (let i = 1; i < trial.samples.length; i++) {
      expect(trial.samples[i].x).toBeGreaterThanOrEqual(trial.samples[i - 1].x);
      expect(Math.abs(trial.samples[i].h - trial.samples[i - 1].h)).toBeLessThan(8);
    }
  });
});

import type {
  CapturedTrial,
  DataSourceKind,
  SineModelParams,
  StudentPredictionPoint,
  VisualState,
} from '../../../shared/contracts';
import {
  createAllDemoTrials,
  type DemoTrialPresetId,
} from '../engine/demoTrials';

export type { DemoTrialPresetId };

/**
 * Reproducible demo trials reconstructed through the full cv-math
 * Pratt circle fit + variable-projection sine model pipeline.
 */
export const DEMO_TRIALS: Record<DemoTrialPresetId, CapturedTrial> = createAllDemoTrials();

export interface EffectiveModelState {
  amplitude: number;
  angularSpeed: number;
  phase: number;
  verticalShift: number;
  period: number;
  isSimulated: boolean;
  dataSource: DataSourceKind;
  baseline: SineModelParams;
}

export function getEffectiveModel(trial: CapturedTrial, visualState: VisualState): EffectiveModelState {
  const base = trial.fittedModel;
  const speed = visualState.playbackSpeed;
  const ampScale = visualState.simOverrides.amplitudeScale;
  const shiftOffset = visualState.simOverrides.verticalShiftOffset;
  const phaseOffset = visualState.simOverrides.phaseOffsetRad;

  const isSimulated =
    Math.abs(speed - 1) > 1e-4 ||
    Math.abs(ampScale - 1) > 1e-4 ||
    Math.abs(shiftOffset) > 1e-4 ||
    Math.abs(phaseOffset) > 1e-4;

  const amplitude = base.amplitude * ampScale;
  const angularSpeed = base.angularSpeed * speed;
  const phase = base.phase + phaseOffset;
  const verticalShift = base.verticalShift + shiftOffset;
  const period = Math.abs(angularSpeed) > 1e-6 ? (2 * Math.PI) / Math.abs(angularSpeed) : 0;

  const dataSource: DataSourceKind = isSimulated
    ? 'simulated'
    : visualState.layers.showFittedModel
      ? 'fitted'
      : 'measured';

  return {
    amplitude,
    angularSpeed,
    phase,
    verticalShift,
    period,
    isSimulated,
    dataSource,
    baseline: base,
  };
}

export interface InstantMotionState {
  t: number;
  x: number;
  y: number;
  angleRad: number;
  unwrappedDeltaRad: number;
  vy: number;
  omega: number;
}

export function evaluateMotionAtTime(
  trial: CapturedTrial,
  visualState: VisualState,
  t: number
): InstantMotionState {
  const eff = getEffectiveModel(trial, visualState);

  // If unmodified, binary-search measured trial samples by timestamp so uneven webcam FPS never warps phase
  if (!eff.isSimulated && trial.samples.length > 1) {
    const firstT = trial.samples[0].t;
    const lastT = trial.samples[trial.samples.length - 1].t;
    const clampedT = Math.max(firstT, Math.min(lastT, t));

    let lo = 0;
    let hi = trial.samples.length - 1;
    while (lo + 1 < hi) {
      const mid = (lo + hi) >> 1;
      if (trial.samples[mid].t <= clampedT) lo = mid;
      else hi = mid;
    }

    const s0 = trial.samples[lo];
    const s1 = trial.samples[hi];
    const span = s1.t - s0.t;
    const alpha = span > 1e-6 ? Math.max(0, Math.min(1, (clampedT - s0.t) / span)) : 0;
    const lerp = (a: number, b: number) => a + (b - a) * alpha;
    const angleRad = lerp(s0.angleRad, s1.angleRad);
    const initialAngle = trial.samples[0]?.angleRad ?? trial.fittedModel.phase;
    return {
      t: clampedT,
      x: lerp(s0.x, s1.x),
      y: lerp(s0.y, s1.y),
      angleRad,
      unwrappedDeltaRad: angleRad - initialAngle,
      vy: lerp(s0.vy, s1.vy),
      omega: lerp(s0.omegaRadPerSec, s1.omegaRadPerSec),
    };
  }

  const angleRad = eff.angularSpeed * t + eff.phase;
  const x = eff.amplitude * Math.cos(angleRad);
  const y = eff.amplitude * Math.sin(angleRad) + eff.verticalShift;
  const vy = eff.amplitude * eff.angularSpeed * Math.cos(angleRad);
  return {
    t,
    x,
    y,
    angleRad,
    unwrappedDeltaRad: eff.angularSpeed * t,
    vy,
    omega: eff.angularSpeed,
  };
}

export interface StrobeDot {
  t: number;
  x: number;
  y: number;
  angleRad: number;
  vy: number;
}

/**
 * Generates equal-time (Δt = const) strobe snapshots for the current trial & simulation settings.
 * Using equal Δt guarantees dots are equidistant on the circle and cluster at extrema on the vertical axis.
 */
export function getEqualTimeStrobeDots(
  trial: CapturedTrial,
  visualState: VisualState,
  maxDotsPerCycle = 12
): StrobeDot[] {
  const eff = getEffectiveModel(trial, visualState);
  const dt = Math.max(0.04, eff.baseline.period / maxDotsPerCycle);
  const dots: StrobeDot[] = [];
  const count = Math.floor(trial.durationSec / dt);
  for (let i = 0; i <= count; i++) {
    const t = i * dt;
    const m = evaluateMotionAtTime(trial, visualState, t);
    dots.push({
      t,
      x: m.x,
      y: m.y,
      angleRad: m.angleRad,
      vy: m.vy,
    });
  }
  return dots;
}

export interface PredictionClassification {
  label: string;
  tag: 'zigzag' | 'curved' | 'flat' | 'step' | 'incomplete';
  description: string;
}

export function classifyPredictionShape(points: StudentPredictionPoint[]): PredictionClassification {
  if (points.length < 8) {
    return {
      label: 'Sketch your prediction',
      tag: 'incomplete',
      description: 'Draw a continuous curve across the canvas from left to right.',
    };
  }

  const sorted = [...points].sort((a, b) => a.tNorm - b.tNorm);
  const ys = sorted.map((p) => p.yNorm);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  const span = maxY - minY;

  if (span < 0.14) {
    return {
      label: 'Flat / Constant',
      tag: 'flat',
      description: 'Predicts little or no vertical height change over time.',
    };
  }

  const N = 28;
  const resampled: number[] = [];
  const tMin = sorted[0].tNorm;
  const tMax = sorted[sorted.length - 1].tNorm;
  const tSpan = Math.max(0.05, tMax - tMin);

  for (let i = 0; i < N; i++) {
    const targetT = tMin + (i / (N - 1)) * tSpan;
    let j = 0;
    while (j < sorted.length - 2 && sorted[j + 1].tNorm < targetT) j++;
    const p0 = sorted[j];
    const p1 = Math.min(sorted.length - 1, j + 1) === j ? p0 : sorted[j + 1];
    const frac = p1.tNorm > p0.tNorm ? (targetT - p0.tNorm) / (p1.tNorm - p0.tNorm) : 0;
    resampled.push(p0.yNorm + (p1.yNorm - p0.yNorm) * Math.max(0, Math.min(1, frac)));
  }

  const d1: number[] = [];
  for (let i = 1; i < N; i++) d1.push(resampled[i] - resampled[i - 1]);
  const d2: number[] = [];
  for (let i = 1; i < d1.length; i++) d2.push(Math.abs(d1[i] - d1[i - 1]));

  const maxD2 = Math.max(...d2);
  const meanD2 = d2.reduce((a, b) => a + b, 0) / d2.length;
  const peakiness = meanD2 > 1e-4 ? maxD2 / meanD2 : 1;

  let turningPoints = 0;
  for (let i = 1; i < d1.length; i++) {
    if (d1[i - 1] * d1[i] < -0.0004) turningPoints++;
  }

  const mid = (maxY + minY) / 2;
  const nearExtremes = resampled.filter((y) => Math.abs(y - mid) > span * 0.36).length / N;

  if (nearExtremes > 0.72 && turningPoints >= 1) {
    return {
      label: 'Step / Flat-Topped Wave',
      tag: 'step',
      description: 'Predicts sudden jumps with flat plateaus at top and bottom.',
    };
  }

  if (peakiness > 3.6 && turningPoints >= 1) {
    return {
      label: 'Sharp Zigzag / Triangle',
      tag: 'zigzag',
      description: 'Predicts constant vertical speed with sharp V-shaped turns at peaks.',
    };
  }

  return {
    label: 'Smooth Curved Wave',
    tag: 'curved',
    description: 'Predicts smooth slowing near peaks and faster motion through the middle.',
  };
}

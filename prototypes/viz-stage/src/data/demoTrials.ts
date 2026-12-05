import type {
  CapturedTrial,
  DataSourceKind,
  ProcessedMotionSample,
  SineModelParams,
  StudentPredictionPoint,
  VisualState,
} from '../../../../shared/contracts';

export type DemoTrialPresetId = 'standard' | 'large_radius' | 'shifted_up' | 'fast_spin';

interface PresetSpec {
  id: DemoTrialPresetId;
  label: string;
  amplitude: number;
  angularSpeed: number; // rad/s
  phase: number;
  verticalShift: number;
  durationSec: number;
  strobeIntervalSec: number;
  seed: number;
}

const PRESET_SPECS: Record<DemoTrialPresetId, PresetSpec> = {
  standard: {
    id: 'standard',
    label: 'Standard Orbit (1.0 u, T = 3.0 s)',
    amplitude: 1.0,
    angularSpeed: (2 * Math.PI) / 3.0,
    phase: 0,
    verticalShift: 0,
    durationSec: 6.0,
    strobeIntervalSec: 0.25, // 12 equal-time strobe dots per revolution!
    seed: 101,
  },
  large_radius: {
    id: 'large_radius',
    label: 'Large Radius (1.45 u, T = 3.2 s)',
    amplitude: 1.45,
    angularSpeed: (2 * Math.PI) / 3.2,
    phase: 0.2,
    verticalShift: 0,
    durationSec: 6.4,
    strobeIntervalSec: 0.2667,
    seed: 202,
  },
  shifted_up: {
    id: 'shifted_up',
    label: 'Elevated Axis (C = +0.55 u)',
    amplitude: 0.95,
    angularSpeed: (2 * Math.PI) / 3.0,
    phase: 0,
    verticalShift: 0.55,
    durationSec: 6.0,
    strobeIntervalSec: 0.25,
    seed: 303,
  },
  fast_spin: {
    id: 'fast_spin',
    label: 'Fast Spin (T = 1.6 s)',
    amplitude: 1.0,
    angularSpeed: (2 * Math.PI) / 1.6,
    phase: 0,
    verticalShift: 0,
    durationSec: 6.4,
    strobeIntervalSec: 0.1333,
    seed: 404,
  },
};

function seededNoise(seed: number, i: number): number {
  const x = Math.sin(seed * 12.9898 + i * 78.233) * 43758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

function buildDemoTrial(spec: PresetSpec): CapturedTrial {
  const fps = 60;
  const totalFrames = Math.round(spec.durationSec * fps);
  const samples: ProcessedMotionSample[] = [];
  const strobeStepFrames = Math.max(1, Math.round(spec.strobeIntervalSec * fps));

  for (let i = 0; i <= totalFrames; i++) {
    const t = i / fps;
    // Realistic subtle hand-spin micro-jitter (~1.1% radial + phase micro-drift)
    const radialJitter = 1 + 0.012 * Math.sin(t * 2.7 + spec.seed) + 0.005 * seededNoise(spec.seed, i);
    const phaseJitter = 0.015 * Math.sin(t * 1.9 + spec.seed * 0.5);
    const angleRad = spec.angularSpeed * t + spec.phase + phaseJitter;
    const r = spec.amplitude * radialJitter;
    const x = r * Math.cos(angleRad);
    const y = r * Math.sin(angleRad) + spec.verticalShift;
    const omegaRadPerSec = spec.angularSpeed * (1 + 0.015 * Math.cos(t * 1.9 + spec.seed * 0.5));
    const vy = r * omegaRadPerSec * Math.cos(angleRad);

    samples.push({
      t,
      x,
      y,
      angleRad,
      omegaRadPerSec,
      vy,
      isStrobe: i % strobeStepFrames === 0,
    });
  }

  const period = (2 * Math.PI) / Math.abs(spec.angularSpeed);

  const fittedModel: SineModelParams = {
    amplitude: spec.amplitude,
    angularSpeed: spec.angularSpeed,
    phase: spec.phase,
    verticalShift: spec.verticalShift,
    period,
    rSquared: 0.9982,
    source: 'fitted',
  };

  return {
    id: spec.id,
    label: spec.label,
    source: 'measured',
    createdAtIso: '2026-12-05T03:00:00.000Z',
    durationSec: spec.durationSec,
    circleFit: {
      cx: 0.5,
      cy: 0.5 - spec.verticalShift * 0.12,
      radius: 0.28 * spec.amplitude,
      rmsResidual: 0.0038,
      quality: 0.986,
    },
    samples,
    fittedModel,
    unitLabel: 'u',
  };
}

export const DEMO_TRIALS: Record<DemoTrialPresetId, CapturedTrial> = {
  standard: buildDemoTrial(PRESET_SPECS.standard),
  large_radius: buildDemoTrial(PRESET_SPECS.large_radius),
  shifted_up: buildDemoTrial(PRESET_SPECS.shifted_up),
  fast_spin: buildDemoTrial(PRESET_SPECS.fast_spin),
};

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
  const period = (2 * Math.PI) / Math.abs(angularSpeed);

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

  // If unmodified, interpolate directly from measured trial samples so subtle physical jitter is visible
  if (!eff.isSimulated && trial.samples.length > 1) {
    const clampedT = Math.max(0, Math.min(trial.durationSec, t));
    const idxFloat = (clampedT / trial.durationSec) * (trial.samples.length - 1);
    const i0 = Math.floor(idxFloat);
    const i1 = Math.min(trial.samples.length - 1, i0 + 1);
    const alpha = idxFloat - i0;
    const s0 = trial.samples[i0];
    const s1 = trial.samples[i1];
    const lerp = (a: number, b: number) => a + (b - a) * alpha;
    const angleRad = lerp(s0.angleRad, s1.angleRad);
    return {
      t: clampedT,
      x: lerp(s0.x, s1.x),
      y: lerp(s0.y, s1.y),
      angleRad,
      unwrappedDeltaRad: angleRad - trial.fittedModel.phase,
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
 * Using equal Δt guarantees dots are equidistant on the circle and cluster at extrema on the vertical axis!
 */
export function getEqualTimeStrobeDots(
  trial: CapturedTrial,
  visualState: VisualState,
  maxDotsPerCycle = 12
): StrobeDot[] {
  const eff = getEffectiveModel(trial, visualState);
  // Fixed Δt relative to the baseline 1× period so changing speed visibly changes spacing & cycle count!
  const dt = eff.baseline.period / maxDotsPerCycle;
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

/**
 * Classifies a student's Stage 1 freehand y(t) prediction into an intuitive shape category.
 */
export function classifyPredictionShape(points: StudentPredictionPoint[]): PredictionClassification {
  if (points.length < 8) {
    return {
      label: 'Sketch your prediction',
      tag: 'incomplete',
      description: 'Draw a continuous curve across the canvas from left to right.',
    };
  }

  // Sort by tNorm and resample onto 32 uniform bins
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

  // Resample into 28 uniform bins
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
    const p1 = sorted[Math.min(sorted.length - 1, j + 1)];
    const frac = p1.tNorm > p0.tNorm ? (targetT - p0.tNorm) / (p1.tNorm - p0.tNorm) : 0;
    resampled.push(p0.yNorm + (p1.yNorm - p0.yNorm) * Math.max(0, Math.min(1, frac)));
  }

  // Compute first & second differences to detect sharp corners (zigzag/triangle) vs smooth curvature (sine)
  const d1: number[] = [];
  for (let i = 1; i < N; i++) d1.push(resampled[i] - resampled[i - 1]);
  const d2: number[] = [];
  for (let i = 1; i < d1.length; i++) d2.push(Math.abs(d1[i] - d1[i - 1]));

  const maxD2 = Math.max(...d2);
  const meanD2 = d2.reduce((a, b) => a + b, 0) / d2.length;
  const peakiness = meanD2 > 1e-4 ? maxD2 / meanD2 : 1;

  // Count sign changes in first derivative (peaks/troughs)
  let turningPoints = 0;
  for (let i = 1; i < d1.length; i++) {
    if (d1[i - 1] * d1[i] < -0.0004) turningPoints++;
  }

  // Check if mostly near top/bottom extremes (step/square-like)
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

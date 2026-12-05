import type { CapturedTrial, RawTrackingPoint } from '../../../shared/contracts';
import { buildCapturedTrialFromPoints } from './mathEngine';

export type DemoTrialPresetId = 'standard' | 'large_radius' | 'shifted_up' | 'fast_spin';

export interface DemoTrialPresetSpec {
  id: DemoTrialPresetId;
  label: string;
  description: string;
  seed: number;
  cx: number;
  cy: number;
  radiusNorm: number;
  targetAmplitudeCm: number;
  angularSpeedRadPerSec: number;
  initialPhaseRad: number;
  verticalShiftCm: number;
  durationSec: number;
  sampleRateHz: number;
  strobeIntervalSec: number;
  radialJitterFraction: number;
  speedJitterFraction: number;
}

export const DEMO_TRIAL_SPECS: Record<DemoTrialPresetId, DemoTrialPresetSpec> = {
  standard: {
    id: 'standard',
    label: 'Standard Spin (10 cm, T = 2.0 s)',
    description: 'Baseline hand-spun ball: 10 cm radius, ~0.5 rev/s (B ≈ π rad/s, T ≈ 2.0 s), centered at y = 0 cm.',
    seed: 104729,
    cx: 0.5,
    cy: 0.5,
    radiusNorm: 0.2,
    targetAmplitudeCm: 10,
    angularSpeedRadPerSec: Math.PI,
    initialPhaseRad: 0,
    verticalShiftCm: 0,
    durationSec: 6.0,
    sampleRateHz: 60,
    strobeIntervalSec: 1 / 12,
    radialJitterFraction: 0,
    speedJitterFraction: 0,
  },
  large_radius: {
    id: 'large_radius',
    label: 'Large Radius (16 cm, T = 2.0 s)',
    description: 'Longer string radius (A = 16 cm) at the same angular speed (B ≈ π rad/s): larger amplitude, unchanged period.',
    seed: 224737,
    cx: 0.5,
    cy: 0.5,
    radiusNorm: 0.32,
    targetAmplitudeCm: 16,
    angularSpeedRadPerSec: Math.PI,
    initialPhaseRad: 0.2,
    verticalShiftCm: 0,
    durationSec: 6.0,
    sampleRateHz: 60,
    strobeIntervalSec: 1 / 12,
    radialJitterFraction: 0,
    speedJitterFraction: 0,
  },
  shifted_up: {
    id: 'shifted_up',
    label: 'Shifted Up (+10 cm Midline)',
    description: 'Raised pivot center (C = +10 cm) with standard 10 cm radius and T = 2.0 s: vertical translation only.',
    seed: 350377,
    cx: 0.5,
    cy: 0.34,
    radiusNorm: 0.2,
    targetAmplitudeCm: 10,
    angularSpeedRadPerSec: Math.PI,
    initialPhaseRad: -0.15,
    verticalShiftCm: 10,
    durationSec: 6.0,
    sampleRateHz: 60,
    strobeIntervalSec: 1 / 12,
    radialJitterFraction: 0,
    speedJitterFraction: 0,
  },
  fast_spin: {
    id: 'fast_spin',
    label: 'Fast Spin (2× Speed, T = 1.0 s)',
    description: 'Double angular speed (B ≈ 2π rad/s) with standard 10 cm radius: period halves to T ≈ 1.0 s while A and C stay constant.',
    seed: 479909,
    cx: 0.5,
    cy: 0.5,
    radiusNorm: 0.2,
    targetAmplitudeCm: 10,
    angularSpeedRadPerSec: Math.PI * 2,
    initialPhaseRad: 0.1,
    verticalShiftCm: 0,
    durationSec: 6.0,
    sampleRateHz: 60,
    strobeIntervalSec: 1 / 16,
    radialJitterFraction: 0.015,
    speedJitterFraction: 0.015,
  },
};

/**
 * Deterministic Mulberry32 PRNG for reproducible demo trials.
 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Deterministic standard normal sample via Box-Muller transform.
 */
function nextGaussian(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Generate raw tracking points for a demo preset with subtle realistic hand-spin micro-jitter.
 */
export function generateDemoRawPoints(presetId: DemoTrialPresetId): RawTrackingPoint[] {
  const spec = DEMO_TRIAL_SPECS[presetId];
  const rng = createSeededRng(spec.seed);

  const totalSteps = Math.round(spec.durationSec * spec.sampleRateHz);
  const dt = 1 / spec.sampleRateHz;
  const points: RawTrackingPoint[] = new Array(totalSteps + 1);

  const speedWobblePhase1 = rng() * Math.PI * 2;
  const speedWobblePhase2 = rng() * Math.PI * 2;
  const radialWobblePhase = rng() * Math.PI * 2;

  let theta = spec.initialPhaseRad;

  for (let i = 0; i <= totalSteps; i++) {
    const t = i * dt;

    // Smooth human hand-spin angular speed variation (~1.5% zero-mean ripple)
    const speedFactor =
      1 +
      spec.speedJitterFraction * 0.75 * Math.sin(0.9 * t + speedWobblePhase1) +
      spec.speedJitterFraction * 0.35 * Math.cos(2.15 * t + speedWobblePhase2);

    if (i > 0) {
      theta += spec.angularSpeedRadPerSec * speedFactor * dt;
    }

    // Subtle radial wobble (string stretch + hand pivot micro-motion ~1.5%) + tiny pixel jitter
    const radialFactor =
      1 +
      spec.radialJitterFraction * 0.65 * Math.sin(1.35 * t + radialWobblePhase) +
      nextGaussian(rng) * (spec.radialJitterFraction * 0.45);
    const r = spec.radiusNorm * radialFactor;

    const jitterX =
      spec.radialJitterFraction > 0 ? nextGaussian(rng) * spec.radiusNorm * 0.004 : 0;
    const jitterY =
      spec.radialJitterFraction > 0 ? nextGaussian(rng) * spec.radiusNorm * 0.004 : 0;

    const nx = spec.cx + r * Math.cos(theta) + jitterX;
    // Image coordinates have origin top-left, so +y height corresponds to -ny
    const ny = spec.cy - r * Math.sin(theta) + jitterY;

    points[i] = {
      t,
      nx,
      ny,
      radiusNorm: 0.035 + nextGaussian(rng) * 0.001,
      confidence: Math.max(0.82, Math.min(0.99, 0.94 + nextGaussian(rng) * 0.02)),
    };
  }

  return points;
}

/**
 * Create a reproducible CapturedTrial for any of the 4 presets by running the
 * generated raw tracking points through the full mathEngine pipeline.
 */
export function createDemoTrial(presetId: DemoTrialPresetId): CapturedTrial {
  const spec = DEMO_TRIAL_SPECS[presetId];
  const rawPoints = generateDemoRawPoints(presetId);

  return buildCapturedTrialFromPoints(rawPoints, {
    id: `demo-${spec.id}`,
    label: spec.label,
    source: 'measured',
    unitLabel: 'cm',
    createdAtIso: '2026-12-05T00:00:00.000Z',
    aspectRatio: 1.0,
    targetRadiusUnits: spec.targetAmplitudeCm,
    verticalShiftUnits: spec.verticalShiftCm,
    strobeIntervalSec: spec.strobeIntervalSec,
  });
}

/**
 * Return all 4 reproducible demo trials keyed by preset ID.
 */
export function createAllDemoTrials(): Record<DemoTrialPresetId, CapturedTrial> {
  return {
    standard: createDemoTrial('standard'),
    large_radius: createDemoTrial('large_radius'),
    shifted_up: createDemoTrial('shifted_up'),
    fast_spin: createDemoTrial('fast_spin'),
  };
}

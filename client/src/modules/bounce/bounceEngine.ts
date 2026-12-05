import type { DataSourceKind } from '../../../../shared/contracts';

export const GRAVITY_CM_PER_SEC2 = 981;

export type BouncePresetId = 'tennis' | 'basketball' | 'ping_pong';

export interface BounceSample {
  /** Elapsed time in seconds */
  t: number;
  /** Vertical height above floor in centimeters (>= 0) */
  y: number;
}

export interface BouncePeak {
  /** 0 = initial release height h_0, 1 = first rebound h_1, etc. */
  bounceIndex: number;
  /** Peak timestamp in seconds */
  t: number;
  /** Peak height in cm */
  heightCm: number;
  /** Successive height ratio r_k = h_k / h_{k-1} (null for n = 0) */
  ratioFromPrev: number | null;
  /** Potential energy lost on this bounce: (1 - r_k) * 100% (null for n = 0) */
  energyLostPctFromPrev: number | null;
}

export interface GeometricDecayFit {
  /** Fitted initial height h_0 in cm */
  h0: number;
  /** Fitted common ratio r = h_n / h_{n-1} (equals e^2) */
  commonRatio: number;
  /** Coefficient of restitution e = sqrt(r) */
  restitution: number;
  /** Percentage of gravitational potential energy lost per bounce: (1 - r) * 100 */
  energyLostPct: number;
  /** Coefficient of determination R^2 against observed peak heights */
  rSquared: number;
  /** Theoretical infinite geometric series total vertical distance h_0 * (1 + r) / (1 - r) */
  infiniteTotalDistanceCm: number;
  /** Distinguish fitted experimental models from pure simulated models */
  source: DataSourceKind;
}

export interface BounceTrial {
  id: string;
  presetId: BouncePresetId;
  label: string;
  description: string;
  source: DataSourceKind;
  gravityCmPerSec2: number;
  durationSec: number;
  samples: BounceSample[];
  peaks: BouncePeak[];
  decayFit: GeometricDecayFit;
}

export interface BouncePresetSpec {
  id: BouncePresetId;
  label: string;
  shortLabel: string;
  description: string;
  accentHex: string;
  seed: number;
  h0Cm: number;
  targetRatio: number;
  numBounces: number;
}

export const BOUNCE_PRESET_SPECS: Record<BouncePresetId, BouncePresetSpec> = {
  tennis: {
    id: 'tennis',
    label: 'Tennis Ball (r ≈ 0.72)',
    shortLabel: 'Tennis Ball',
    description: 'Classic felt tennis ball dropped from 160 cm — retains ~72% of its height (~28% energy lost per bounce).',
    accentHex: '#a3e635',
    seed: 10937,
    h0Cm: 160,
    targetRatio: 0.72,
    numBounces: 7,
  },
  basketball: {
    id: 'basketball',
    label: 'Basketball (r ≈ 0.81)',
    shortLabel: 'Basketball',
    description: 'Pressurised rubber basketball — retains ~81% height per bounce (~19% energy lost).',
    accentHex: '#fb923c',
    seed: 24571,
    h0Cm: 160,
    targetRatio: 0.81,
    numBounces: 7,
  },
  ping_pong: {
    id: 'ping_pong',
    label: 'Ping-Pong Ball (r ≈ 0.85)',
    shortLabel: 'Ping-Pong',
    description: 'Light rigid table-tennis ball — high elasticity retaining ~85% height (~15% energy lost).',
    accentHex: '#38bdf8',
    seed: 38119,
    h0Cm: 160,
    targetRatio: 0.85,
    numBounces: 7,
  },
};

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function nextGaussian(rng: () => number): number {
  const u1 = Math.max(1e-12, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

/**
 * Generate a ballistic parabolic ball-drop trajectory sampled at `sampleRateHz`.
 * Optional subtle surface/sensor jitter produces realistic measured trajectories.
 */
export function generateBounceTrajectory(params: {
  h0Cm: number;
  commonRatio: number;
  numBounces: number;
  sampleRateHz?: number;
  gravityCmPerSec2?: number;
  ratioJitterSigma?: number;
  sensorNoiseCm?: number;
  seed?: number;
}): BounceSample[] {
  const g = params.gravityCmPerSec2 ?? GRAVITY_CM_PER_SEC2;
  const fps = params.sampleRateHz ?? 120;
  const dt = 1 / fps;
  const rJitter = params.ratioJitterSigma ?? 0;
  const sensorNoise = params.sensorNoiseCm ?? 0;
  const rng = createSeededRng(params.seed ?? 42);

  // Build exact piecewise parabolic segments:
  // Segment 0: free-fall from h_0 at t=0 until impact at t_impact0
  // Segments 1..N: parabolic bounce arcs from impact to next impact
  interface Segment {
    tStart: number;
    tEnd: number;
    y0: number;
    v0: number;
  }

  const segments: Segment[] = [];
  const tFall0 = Math.sqrt((2 * params.h0Cm) / g);
  segments.push({ tStart: 0, tEnd: tFall0, y0: params.h0Cm, v0: 0 });

  let tCursor = tFall0;
  let prevHeight = params.h0Cm;

  for (let b = 1; b <= params.numBounces; b++) {
    const stepRatio = Math.max(
      0.1,
      Math.min(0.97, params.commonRatio * (1 + nextGaussian(rng) * rJitter)),
    );
    const hPeak = prevHeight * stepRatio;
    const vLaunch = Math.sqrt(2 * g * hPeak);
    const flightDuration = (2 * vLaunch) / g;

    segments.push({
      tStart: tCursor,
      tEnd: tCursor + flightDuration,
      y0: 0,
      v0: vLaunch,
    });

    tCursor += flightDuration;
    prevHeight = hPeak;
  }

  const totalDuration = tCursor;
  const totalSteps = Math.max(2, Math.ceil(totalDuration * fps));
  const samples: BounceSample[] = new Array(totalSteps + 1);

  let segIdx = 0;
  for (let i = 0; i <= totalSteps; i++) {
    const t = Math.min(totalDuration, i * dt);
    while (segIdx + 1 < segments.length && t > segments[segIdx].tEnd) {
      segIdx++;
    }
    const seg = segments[segIdx];
    const tau = Math.max(0, t - seg.tStart);
    const exactY = seg.y0 + seg.v0 * tau - 0.5 * g * tau * tau;
    const noise = i === 0 ? 0 : nextGaussian(rng) * sensorNoise;
    samples[i] = {
      t,
      y: Math.max(0, exactY + noise),
    };
  }

  return samples;
}

/**
 * Automatically detect successive bounce peaks h_0, h_1, h_2, ... from a (t, y)
 * bounce trajectory. Separates bounces cleanly by floor contact valleys and applies
 * 3-point parabolic sub-sample refinement to each interior peak.
 */
export function detectBouncePeaks(
  samples: readonly BounceSample[],
  options?: {
    floorThresholdCm?: number;
    minPeakHeightCm?: number;
  },
): BouncePeak[] {
  const n = samples.length;
  if (n < 3) return [];

  const maxY = samples.reduce((m, s) => (s.y > m ? s.y : m), 0);
  const floorThresh = options?.floorThresholdCm ?? Math.max(2.5, maxY * 0.045);
  const minPeakHeight = options?.minPeakHeightCm ?? Math.max(5.0, maxY * 0.06);

  const rawPeaks: Array<{ t: number; heightCm: number }> = [];

  // Detect initial drop height h_0 if trajectory starts elevated
  if (samples[0].y >= minPeakHeight) {
    // Check if the first few frames are near a starting release maximum
    let startBestIdx = 0;
    const lookAhead = Math.min(n - 1, 6);
    for (let i = 1; i <= lookAhead; i++) {
      if (samples[i].y > samples[startBestIdx].y) {
        startBestIdx = i;
      } else if (samples[i].y < samples[startBestIdx].y - 1.0) {
        break;
      }
    }
    rawPeaks.push({
      t: samples[startBestIdx].t,
      heightCm: samples[startBestIdx].y,
    });
  }

  // Segment subsequent arcs strictly between floor impacts (y <= floorThresh)
  let inAir = false;
  let arcMaxIdx = -1;
  let arcMaxY = -1;

  for (let i = 1; i < n; i++) {
    const y = samples[i].y;
    if (y <= floorThresh) {
      if (inAir && arcMaxIdx > 0 && arcMaxY >= minPeakHeight) {
        // 3-point parabolic refinement around arcMaxIdx
        let peakT = samples[arcMaxIdx].t;
        let peakY = samples[arcMaxIdx].y;
        if (arcMaxIdx > 0 && arcMaxIdx < n - 1) {
          const yL = samples[arcMaxIdx - 1].y;
          const yC = samples[arcMaxIdx].y;
          const yR = samples[arcMaxIdx + 1].y;
          const denom = yL - 2 * yC + yR;
          if (denom < -1e-9) {
            const delta = Math.max(-0.5, Math.min(0.5, (0.5 * (yL - yR)) / denom));
            const dtLocal =
              0.5 * (samples[arcMaxIdx + 1].t - samples[arcMaxIdx - 1].t);
            peakT = samples[arcMaxIdx].t + delta * dtLocal;
            peakY = yC - 0.25 * (yL - yR) * delta;
          }
        }
        rawPeaks.push({ t: peakT, heightCm: peakY });
      }
      inAir = false;
      arcMaxIdx = -1;
      arcMaxY = -1;
    } else if (rawPeaks.length > 0) {
      // Only start tracking a rebound arc once we have hit the floor at least once
      if (!inAir && samples[i - 1].y <= floorThresh) {
        inAir = true;
        arcMaxIdx = i;
        arcMaxY = y;
      } else if (inAir && y > arcMaxY) {
        arcMaxIdx = i;
        arcMaxY = y;
      }
    }
  }

  // Handle a final arc that peaked before the recording ended
  if (inAir && arcMaxIdx > 0 && arcMaxIdx < n - 1 && arcMaxY >= minPeakHeight) {
    rawPeaks.push({ t: samples[arcMaxIdx].t, heightCm: samples[arcMaxIdx].y });
  }

  return rawPeaks.map((p, idx) => {
    const prev = idx > 0 ? rawPeaks[idx - 1] : null;
    const ratio = prev && prev.heightCm > 1e-6 ? p.heightCm / prev.heightCm : null;
    return {
      bounceIndex: idx,
      t: p.t,
      heightCm: p.heightCm,
      ratioFromPrev: ratio,
      energyLostPctFromPrev: ratio !== null ? (1 - ratio) * 100 : null,
    };
  });
}

/**
 * Fit the exponential decay / geometric progression model h_n = h_0 * r^n
 * via log-linear least squares on (n, ln(h_n)), returning r, restitution e = sqrt(r),
 * percentage energy lost per bounce (1 - r) * 100%, R^2, and infinite GP distance.
 */
export function fitGeometricDecay(
  peaks: readonly BouncePeak[],
  source: DataSourceKind = 'fitted',
): GeometricDecayFit {
  const valid = peaks.filter((p) => p.heightCm > 1e-6);
  const k = valid.length;
  if (k < 2) {
    const h0 = k === 1 ? valid[0].heightCm : 0;
    return {
      h0,
      commonRatio: 0,
      restitution: 0,
      energyLostPct: 100,
      rSquared: 0,
      infiniteTotalDistanceCm: h0,
      source,
    };
  }

  let meanN = 0;
  let meanLogH = 0;
  for (let i = 0; i < k; i++) {
    meanN += valid[i].bounceIndex;
    meanLogH += Math.log(valid[i].heightCm);
  }
  meanN /= k;
  meanLogH /= k;

  let num = 0;
  let den = 0;
  for (let i = 0; i < k; i++) {
    const dn = valid[i].bounceIndex - meanN;
    num += dn * (Math.log(valid[i].heightCm) - meanLogH);
    den += dn * dn;
  }

  const slope = den > 1e-12 ? num / den : 0;
  const intercept = meanLogH - slope * meanN;

  const h0 = Math.exp(intercept);
  const commonRatio = Math.max(0.01, Math.min(0.999, Math.exp(slope)));
  const restitution = Math.sqrt(commonRatio);
  const energyLostPct = (1 - commonRatio) * 100;

  // Compute R^2 in linear height space against observed peaks
  const meanH = valid.reduce((s, p) => s + p.heightCm, 0) / k;
  let sse = 0;
  let sst = 0;
  for (let i = 0; i < k; i++) {
    const pred = h0 * Math.pow(commonRatio, valid[i].bounceIndex);
    const err = valid[i].heightCm - pred;
    sse += err * err;
    const dev = valid[i].heightCm - meanH;
    sst += dev * dev;
  }
  const rSquared = sst > 1e-12 ? Math.max(0, Math.min(1, 1 - sse / sst)) : 1;
  const infiniteTotalDistanceCm =
    commonRatio < 0.999 ? (h0 * (1 + commonRatio)) / (1 - commonRatio) : Infinity;

  return {
    h0,
    commonRatio,
    restitution,
    energyLostPct,
    rSquared,
    infiniteTotalDistanceCm,
    source,
  };
}

/**
 * Evaluate the fitted/simulated geometric model h_n = h_0 * r^n at bounce n.
 */
export function evaluateBounceHeight(fit: Pick<GeometricDecayFit, 'h0' | 'commonRatio'>, n: number): number {
  return fit.h0 * Math.pow(fit.commonRatio, n);
}

/**
 * Build a reproducible prerecorded "measured" BounceTrial for one of the 3 ball presets.
 */
export function createBouncePresetTrial(presetId: BouncePresetId): BounceTrial {
  const spec = BOUNCE_PRESET_SPECS[presetId];
  const samples = generateBounceTrajectory({
    h0Cm: spec.h0Cm,
    commonRatio: spec.targetRatio,
    numBounces: spec.numBounces,
    sampleRateHz: 120,
    ratioJitterSigma: 0.014,
    sensorNoiseCm: 0.35,
    seed: spec.seed,
  });

  const peaks = detectBouncePeaks(samples);
  const decayFit = fitGeometricDecay(peaks, 'fitted');
  const durationSec = samples.length > 0 ? samples[samples.length - 1].t : 0;

  return {
    id: `bounce-${spec.id}`,
    presetId,
    label: spec.label,
    description: spec.description,
    source: 'measured',
    gravityCmPerSec2: GRAVITY_CM_PER_SEC2,
    durationSec,
    samples,
    peaks,
    decayFit,
  };
}

/**
 * Create a clean simulated BounceTrial for any chosen height ratio r and initial height h_0.
 * Explicitly tags both the trial and decayFit with `source: 'simulated'`.
 */
export function createSimulatedBounceTrial(params: {
  h0Cm: number;
  commonRatio: number;
  numBounces?: number;
  presetId?: BouncePresetId;
  label?: string;
}): BounceTrial {
  const r = Math.max(0.25, Math.min(0.95, params.commonRatio));
  const numBounces = params.numBounces ?? 7;
  const samples = generateBounceTrajectory({
    h0Cm: params.h0Cm,
    commonRatio: r,
    numBounces,
    sampleRateHz: 120,
    ratioJitterSigma: 0,
    sensorNoiseCm: 0,
    seed: 1,
  });

  const peaks = detectBouncePeaks(samples);
  const decayFit: GeometricDecayFit = {
    h0: params.h0Cm,
    commonRatio: r,
    restitution: Math.sqrt(r),
    energyLostPct: (1 - r) * 100,
    rSquared: 1,
    infiniteTotalDistanceCm: (params.h0Cm * (1 + r)) / (1 - r),
    source: 'simulated',
  };

  return {
    id: `bounce-sim-r${Math.round(r * 100)}`,
    presetId: params.presetId ?? 'tennis',
    label: params.label ?? `Simulated Ball (r = ${r.toFixed(2)})`,
    description: `Exact geometric decay h_n = ${params.h0Cm.toFixed(0)} × ${r.toFixed(2)}^n.`,
    source: 'simulated',
    gravityCmPerSec2: GRAVITY_CM_PER_SEC2,
    durationSec: samples.length > 0 ? samples[samples.length - 1].t : 0,
    samples,
    peaks,
    decayFit,
  };
}

/**
 * Linearly interpolate height y(t) from a BounceSample array for smooth 60fps animation.
 */
export function interpolateBounceHeight(samples: readonly BounceSample[], t: number): number {
  const n = samples.length;
  if (n === 0) return 0;
  if (t <= samples[0].t) return samples[0].y;
  if (t >= samples[n - 1].t) return samples[n - 1].y;

  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) lo = mid;
    else hi = mid;
  }

  const s0 = samples[lo];
  const s1 = samples[hi];
  const span = s1.t - s0.t;
  if (span <= 1e-9) return s0.y;
  const alpha = (t - s0.t) / span;
  return s0.y + alpha * (s1.y - s0.y);
}

import type {
  CapturedTrial,
  CircleFit,
  DataSourceKind,
  ProcessedMotionSample,
  RawTrackingPoint,
  SineModelParams,
} from '../../../shared/contracts';

const TWO_PI = Math.PI * 2;
const GOLDEN_RATIO_CONJ = (Math.sqrt(5) - 1) / 2; // ~0.6180339887

export interface CircleFitOptions {
  /** Minimum point confidence to include in fit (default 0.35) */
  minConfidence?: number;
  /** Frame aspect ratio width/height to preserve circularity in non-square frames (default 1.0) */
  aspectRatio?: number;
  /** Whether to apply Gauss-Newton geometric refinement after Pratt algebraic fit (default true) */
  refineGeometric?: boolean;
}

export interface ReconstructMotionOptions {
  /** Minimum point confidence to include (default 0.35) */
  minConfidence?: number;
  /** Frame aspect ratio width/height (default 1.0) */
  aspectRatio?: number;
  /** Linear scale converting normalized isotropic units into display units (default 1.0) */
  physicalScale?: number;
  /** Optional target physical radius; if set, overrides physicalScale as targetRadiusUnits / circleFit.radius */
  targetRadiusUnits?: number;
  /** Vertical translation C added to reconstructed height y(t) in display units (default 0.0) */
  verticalShiftUnits?: number;
  /** Optional equal-time strobe interval in seconds to mark isStrobe flags */
  strobeIntervalSec?: number;
  /** Half-window radius for local linear regression derivatives (default 2 -> 5-point window) */
  derivativeWindowRadius?: number;
}

export interface SimulationOverrides {
  /** Digital playback / angular speed multiplier (e.g., 0.5, 1, 2, 3) */
  playbackSpeed?: number;
  /** Multiplier on amplitude A (1.0 = unchanged) */
  amplitudeScale?: number;
  /** Additive vertical shift offset on C (0.0 = unchanged) */
  verticalShiftOffset?: number;
  /** Additive phase offset on phi in radians (0.0 = unchanged) */
  phaseOffsetRad?: number;
}

export interface StrobeClusteringStats {
  totalStrobeDots: number;
  extremaCount: number;
  midpointCount: number;
  /** Fraction of strobe dots located near top/bottom extrema (|y - C| >= 0.7 A) */
  extremaDensityFraction: number;
  /** Fraction of strobe dots located near midline (|y - C| <= 0.3 A) */
  midpointDensityFraction: number;
  /** Mean vertical step |dy| between consecutive strobe dots near extrema */
  meanExtremaStepY: number;
  /** Mean vertical step |dy| between consecutive strobe dots near midpoint */
  meanMidpointStepY: number;
}

export interface BuildTrialOptions extends ReconstructMotionOptions {
  id: string;
  label: string;
  source?: DataSourceKind;
  unitLabel?: string;
  createdAtIso?: string;
  /** Override 3-point phase-preserving smoothing (default: auto-enabled on noisy captures) */
  smoothSamples?: boolean;
  /** Maximum fractional radial deviation |r - R| / R to keep during inlier refinement (default 0.35) */
  radialOutlierTolerance?: number;
  /**
   * Resample playback trajectory smoothly along the fitted real motion (A, B, phi, C)
   * to eliminate pre/post-spin jumpiness on live webcam recordings (default: true for non-demo captures).
   */
  resampleSmoothPlayback?: boolean;
}

/**
 * Normalize an angle in radians into (-pi, pi].
 */
export function normalizeAngle(rad: number): number {
  let a = ((rad + Math.PI) % TWO_PI + TWO_PI) % TWO_PI - Math.PI;
  if (a <= -Math.PI) a += TWO_PI;
  return Object.is(a, -0) ? 0 : a;
}

/**
 * Shortest signed angular delta in (-pi, pi] from prevAngle to nextAngle.
 */
export function wrapAngleDelta(deltaRad: number): number {
  return normalizeAngle(deltaRad);
}

/**
 * Solve a 3x3 linear system A * x = b using Gaussian elimination with partial pivoting.
 * Returns null if the system is singular.
 */
function solve3x3(A: number[][], b: number[]): [number, number, number] | null {
  const M = [
    [A[0][0], A[0][1], A[0][2], b[0]],
    [A[1][0], A[1][1], A[1][2], b[1]],
    [A[2][0], A[2][1], A[2][2], b[2]],
  ];

  for (let col = 0; col < 3; col++) {
    let pivotRow = col;
    let maxAbs = Math.abs(M[col][col]);
    for (let row = col + 1; row < 3; row++) {
      const val = Math.abs(M[row][col]);
      if (val > maxAbs) {
        maxAbs = val;
        pivotRow = row;
      }
    }
    if (maxAbs < 1e-14) return null;

    if (pivotRow !== col) {
      const tmp = M[col];
      M[col] = M[pivotRow];
      M[pivotRow] = tmp;
    }

    const pivot = M[col][col];
    for (let row = col + 1; row < 3; row++) {
      const factor = M[row][col] / pivot;
      for (let k = col; k < 4; k++) {
        M[row][k] -= factor * M[col][k];
      }
    }
  }

  const x2 = M[2][3] / M[2][2];
  const x1 = (M[1][3] - M[1][2] * x2) / M[1][1];
  const x0 = (M[0][3] - M[0][2] * x2 - M[0][1] * x1) / M[0][0];

  if (!Number.isFinite(x0) || !Number.isFinite(x1) || !Number.isFinite(x2)) {
    return null;
  }
  return [x0, x1, x2];
}

/**
 * Kasa linear least-squares circle fit on centered points (u, v).
 */
function kasaFitCentered(u: Float64Array, v: Float64Array): { xc: number; yc: number; r: number } | null {
  const n = u.length;
  let suu = 0;
  let suv = 0;
  let svv = 0;
  let suz = 0;
  let svz = 0;
  let sz = 0;

  for (let i = 0; i < n; i++) {
    const ui = u[i];
    const vi = v[i];
    const zi = ui * ui + vi * vi;
    suu += ui * ui;
    suv += ui * vi;
    svv += vi * vi;
    suz += ui * zi;
    svz += vi * zi;
    sz += zi;
  }

  // Solve: 2*suu*xc + 2*suv*yc + 0*c = suz
  //        2*suv*xc + 2*svv*yc + 0*c = svz
  //        0*xc     + 0*yc     + n*c = sz (since sum(u) = sum(v) = 0)
  const det = suu * svv - suv * suv;
  if (Math.abs(det) < 1e-16) return null;

  const xc = (suz * svv - svz * suv) / (2 * det);
  const yc = (suu * svz - suv * suz) / (2 * det);
  const rSq = xc * xc + yc * yc + sz / n;
  if (!(rSq > 0)) return null;

  return { xc, yc, r: Math.sqrt(rSq) };
}

/**
 * Algebraic Pratt circle fit (Chernov formulation) with Kasa fallback and
 * optional damped Gauss-Newton geometric refinement.
 *
 * Recovers center (cx, cy), radius R, RMS radial residual, and normalized circularity quality [0, 1].
 */
export function fitCircle(
  points: readonly RawTrackingPoint[],
  options: CircleFitOptions = {},
): CircleFit {
  const minConf = options.minConfidence ?? 0.35;
  const aspectRatio = options.aspectRatio ?? 1.0;
  const refineGeometric = options.refineGeometric ?? true;

  const valid: RawTrackingPoint[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (p.confidence >= minConf && Number.isFinite(p.nx) && Number.isFinite(p.ny)) {
      valid.push(p);
    }
  }

  const n = valid.length;
  if (n < 3) {
    return {
      cx: n > 0 ? valid[0].nx : 0.5,
      cy: n > 0 ? valid[0].ny : 0.5,
      radius: 0,
      rmsResidual: 0,
      quality: 0,
    };
  }

  // Convert to isotropic coordinates and center around mean
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  let meanX = 0;
  let meanY = 0;
  for (let i = 0; i < n; i++) {
    const x = valid[i].nx * aspectRatio;
    const y = valid[i].ny;
    xs[i] = x;
    ys[i] = y;
    meanX += x;
    meanY += y;
  }
  meanX /= n;
  meanY /= n;

  const u = new Float64Array(n);
  const v = new Float64Array(n);
  let Mxx = 0;
  let Myy = 0;
  let Mxy = 0;
  let Mxz = 0;
  let Myz = 0;
  let Mzz = 0;

  for (let i = 0; i < n; i++) {
    const ui = xs[i] - meanX;
    const vi = ys[i] - meanY;
    const zi = ui * ui + vi * vi;
    u[i] = ui;
    v[i] = vi;
    Mxx += ui * ui;
    Myy += vi * vi;
    Mxy += ui * vi;
    Mxz += ui * zi;
    Myz += vi * zi;
    Mzz += zi * zi;
  }

  Mxx /= n;
  Myy /= n;
  Mxy /= n;
  Mxz /= n;
  Myz /= n;
  Mzz /= n;

  const Mz = Mxx + Myy;
  const CovXy = Mxx * Myy - Mxy * Mxy;
  const Mxz2 = Mxz * Mxz;
  const Myz2 = Myz * Myz;

  const A2 = 4 * CovXy - 3 * Mz * Mz - Mzz;
  const A1 = Mzz * Mz + 4 * CovXy * Mz - Mxz2 - Myz2 - Mz * Mz * Mz;
  const A0 = Mxz2 * Myy + Myz2 * Mxx - Mzz * CovXy - 2 * Mxz * Myz * Mxy + Mz * Mz * CovXy;
  const A22 = A2 + A2;

  // Newton-Raphson search for smallest non-negative root of Pratt characteristic polynomial
  let xnew = 0;
  let ynew = 1e20;
  for (let iter = 0; iter < 20; iter++) {
    const yold = ynew;
    ynew = A0 + xnew * (A1 + xnew * (A2 + 4 * xnew * xnew));
    if (Math.abs(ynew) > Math.abs(yold)) {
      xnew = 0;
      break;
    }
    const Dy = A1 + xnew * (A22 + 16 * xnew * xnew);
    if (Math.abs(Dy) < 1e-18) break;
    const xold = xnew;
    xnew = xold - ynew / Dy;
    if (Math.abs((xnew - xold) / (Math.abs(xnew) + 1e-12)) < 1e-12) break;
    if (xnew < 0) xnew = 0;
  }

  let xc = 0;
  let yc = 0;
  let r = 0;

  const det = xnew * xnew - xnew * Mz + CovXy;
  if (Math.abs(det) > 1e-14) {
    xc = (Mxz * (Myy - xnew) - Myz * Mxy) / (2 * det);
    yc = (Myz * (Mxx - xnew) - Mxz * Mxy) / (2 * det);
    const rSq = xc * xc + yc * yc + Mz + 2 * xnew;
    r = rSq > 0 ? Math.sqrt(rSq) : 0;
  }

  // Fallback to Kasa if Pratt hit degeneracy
  if (!(r > 1e-9) || !Number.isFinite(xc) || !Number.isFinite(yc)) {
    const kasa = kasaFitCentered(u, v);
    if (!kasa) {
      return {
        cx: meanX / aspectRatio,
        cy: meanY,
        radius: 0,
        rmsResidual: 0,
        quality: 0,
      };
    }
    xc = kasa.xc;
    yc = kasa.yc;
    r = kasa.r;
  }

  let cxIso = xc + meanX;
  let cyIso = yc + meanY;

  const computeRadialSSE = (cx: number, cy: number, rad: number): number => {
    let sse = 0;
    for (let i = 0; i < n; i++) {
      const d = Math.hypot(xs[i] - cx, ys[i] - cy) - rad;
      sse += d * d;
    }
    return sse;
  };

  // Damped Gauss-Newton geometric circle refinement
  if (refineGeometric && r > 1e-6) {
    let curSSE = computeRadialSSE(cxIso, cyIso, r);
    for (let iter = 0; iter < 6; iter++) {
      // Minimize sum (d_i - r)^2; Jacobian row: [-(x-cx)/d, -(y-cy)/d, -1]
      let j00 = 0;
      let j01 = 0;
      let j02 = 0;
      let j11 = 0;
      let j12 = 0;
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;

      for (let i = 0; i < n; i++) {
        const dx = xs[i] - cxIso;
        const dy = ys[i] - cyIso;
        const dist = Math.hypot(dx, dy);
        if (dist < 1e-12) continue;
        const gx = -dx / dist;
        const gy = -dy / dist;
        const gr = -1;
        const res = dist - r;

        j00 += gx * gx;
        j01 += gx * gy;
        j02 += gx * gr;
        j11 += gy * gy;
        j12 += gy * gr;

        b0 -= gx * res;
        b1 -= gy * res;
        b2 -= gr * res;
      }

      const lambda = 1e-6;
      const step = solve3x3(
        [
          [j00 + lambda, j01, j02],
          [j01, j11 + lambda, j12],
          [j02, j12, n + lambda],
        ],
        [b0, b1, b2],
      );
      if (!step) break;

      const candCx = cxIso + step[0];
      const candCy = cyIso + step[1];
      const candR = r + step[2];
      if (!(candR > 1e-6)) break;

      const candSSE = computeRadialSSE(candCx, candCy, candR);
      if (candSSE < curSSE) {
        cxIso = candCx;
        cyIso = candCy;
        r = candR;
        const improvement = curSSE - candSSE;
        curSSE = candSSE;
        if (improvement < 1e-15) break;
      } else {
        break;
      }
    }
  }

  const finalSSE = computeRadialSSE(cxIso, cyIso, r);
  const rmsResidual = Math.sqrt(finalSSE / n);
  const relErr = r > 1e-6 ? rmsResidual / r : 1;
  const quality = Math.max(0, Math.min(1, 1 - relErr * 3.0));

  return {
    cx: cxIso / aspectRatio,
    cy: cyIso,
    radius: r,
    rmsResidual,
    quality,
  };
}

/**
 * Local linear regression derivative on potentially uneven timestamps (t, val).
 * For uniform timestamps with windowRadius = 1, reduces identically to central differences.
 */
function computeLocalSlopes(
  times: Float64Array,
  values: Float64Array,
  windowRadius: number,
): Float64Array {
  const n = times.length;
  const slopes = new Float64Array(n);
  if (n < 2) return slopes;

  const r = Math.max(1, windowRadius);

  for (let i = 0; i < n; i++) {
    const start = Math.max(0, i - r);
    const end = Math.min(n - 1, i + r);
    const count = end - start + 1;

    if (count < 2) {
      slopes[i] = 0;
      continue;
    }

    let tMean = 0;
    let vMean = 0;
    for (let j = start; j <= end; j++) {
      tMean += times[j];
      vMean += values[j];
    }
    tMean /= count;
    vMean /= count;

    let num = 0;
    let den = 0;
    for (let j = start; j <= end; j++) {
      const dt = times[j] - tMean;
      num += dt * (values[j] - vMean);
      den += dt * dt;
    }

    slopes[i] = den > 1e-14 ? num / den : 0;
  }

  return slopes;
}

/**
 * Select sample indices at exact equal elapsed-time Δt intervals so Stage 4
 * strobe dots cluster naturally near extrema and spread wide near the midline.
 */
export function selectStrobeIndices(
  samples: readonly ProcessedMotionSample[],
  intervalSec: number,
): number[] {
  const n = samples.length;
  if (n === 0 || !(intervalSec > 0)) return [];

  const indices: number[] = [];
  const tStart = samples[0].t;
  const tEnd = samples[n - 1].t;
  const maxStepError = intervalSec * 0.49;

  let cursor = 0;
  let lastPicked = -1;

  for (let k = 0; ; k++) {
    const targetT = tStart + k * intervalSec;
    if (targetT > tEnd + intervalSec * 0.25) break;

    while (cursor + 1 < n && samples[cursor + 1].t < targetT) {
      cursor++;
    }

    let bestIdx = cursor;
    let bestErr = Math.abs(samples[cursor].t - targetT);

    if (cursor + 1 < n) {
      const nextErr = Math.abs(samples[cursor + 1].t - targetT);
      if (nextErr < bestErr) {
        bestIdx = cursor + 1;
        bestErr = nextErr;
      }
    }

    if (bestErr <= maxStepError && bestIdx > lastPicked) {
      indices.push(bestIdx);
      lastPicked = bestIdx;
    }
  }

  return indices;
}

/**
 * Return a copy of samples with `isStrobe` populated from `selectStrobeIndices`.
 */
export function markStrobeSamples(
  samples: readonly ProcessedMotionSample[],
  intervalSec: number,
): ProcessedMotionSample[] {
  const selected = new Set(selectStrobeIndices(samples, intervalSec));
  return samples.map((s, idx) => ({
    ...s,
    isStrobe: selected.has(idx),
  }));
}

/**
 * Quantify Stage 4 equal-time strobe clustering near extrema vs midpoint.
 */
export function analyzeStrobeClustering(
  samples: readonly ProcessedMotionSample[],
  model: SineModelParams,
): StrobeClusteringStats {
  const strobe = samples.filter((s) => s.isStrobe);
  const A = Math.max(1e-6, Math.abs(model.amplitude));
  const C = model.verticalShift;

  let extremaCount = 0;
  let midpointCount = 0;
  let extremaDySum = 0;
  let extremaDyPairs = 0;
  let midpointDySum = 0;
  let midpointDyPairs = 0;

  for (let i = 0; i < strobe.length; i++) {
    const normY = Math.abs(strobe[i].y - C) / A;
    if (normY >= 0.7) extremaCount++;
    if (normY <= 0.3) midpointCount++;

    if (i > 0) {
      const midY = 0.5 * (strobe[i].y + strobe[i - 1].y);
      const midNorm = Math.abs(midY - C) / A;
      const dy = Math.abs(strobe[i].y - strobe[i - 1].y);
      if (midNorm >= 0.7) {
        extremaDySum += dy;
        extremaDyPairs++;
      } else if (midNorm <= 0.3) {
        midpointDySum += dy;
        midpointDyPairs++;
      }
    }
  }

  const total = strobe.length;
  return {
    totalStrobeDots: total,
    extremaCount,
    midpointCount,
    extremaDensityFraction: total > 0 ? extremaCount / total : 0,
    midpointDensityFraction: total > 0 ? midpointCount / total : 0,
    meanExtremaStepY: extremaDyPairs > 0 ? extremaDySum / extremaDyPairs : 0,
    meanMidpointStepY: midpointDyPairs > 0 ? midpointDySum / midpointDyPairs : 0,
  };
}

/**
 * Reconstruct centered coordinates (x, y with upward-positive y), continuously unwrapped
 * angular displacement `angleRad(t)`, instantaneous `omegaRadPerSec(t)`, and vertical
 * velocity `vy(t)` from raw tracking points and a fitted circle.
 */
export function reconstructMotion(
  points: readonly RawTrackingPoint[],
  circleFit: CircleFit,
  options: ReconstructMotionOptions = {},
): ProcessedMotionSample[] {
  const minConf = options.minConfidence ?? 0.35;
  const aspectRatio = options.aspectRatio ?? 1.0;
  const verticalShift = options.verticalShiftUnits ?? 0.0;

  let scale = options.physicalScale ?? 1.0;
  if (options.targetRadiusUnits !== undefined && circleFit.radius > 1e-6) {
    scale = options.targetRadiusUnits / circleFit.radius;
  }

  const valid = points
    .filter((p) => p.confidence >= minConf && Number.isFinite(p.t) && Number.isFinite(p.nx) && Number.isFinite(p.ny))
    .slice()
    .sort((a, b) => a.t - b.t);

  const n = valid.length;
  if (n === 0) return [];

  const times = new Float64Array(n);
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const unwrappedAngles = new Float64Array(n);

  const t0 = valid[0].t;
  let prevWrapped = 0;
  for (let i = 0; i < n; i++) {
    const p = valid[i];
    const dxNorm = (p.nx - circleFit.cx) * aspectRatio;
    const dyNorm = -(p.ny - circleFit.cy); // Negate image Y so upward height is positive

    times[i] = p.t - t0;
    xs[i] = dxNorm * scale;
    ys[i] = dyNorm * scale + verticalShift;

    const wrapped = Math.atan2(dyNorm, dxNorm);
    if (i === 0) {
      unwrappedAngles[0] = Object.is(wrapped, -0) ? 0 : wrapped;
    } else {
      const delta = wrapAngleDelta(wrapped - prevWrapped);
      unwrappedAngles[i] = unwrappedAngles[i - 1] + delta;
    }
    prevWrapped = wrapped;
  }

  const windowRadius = options.derivativeWindowRadius ?? (n >= 7 ? 2 : 1);
  const omegas = computeLocalSlopes(times, unwrappedAngles, windowRadius);
  const vys = computeLocalSlopes(times, ys, windowRadius);

  const samples: ProcessedMotionSample[] = new Array(n);
  for (let i = 0; i < n; i++) {
    samples[i] = {
      t: times[i],
      x: xs[i],
      y: ys[i],
      angleRad: unwrappedAngles[i],
      omegaRadPerSec: omegas[i],
      vy: vys[i],
    };
  }

  if (options.strobeIntervalSec !== undefined && options.strobeIntervalSec > 0) {
    const strobeSet = new Set(selectStrobeIndices(samples, options.strobeIntervalSec));
    for (let i = 0; i < n; i++) {
      samples[i].isStrobe = strobeSet.has(i);
    }
  }

  return samples;
}

interface LinearSineSolution {
  a1: number;
  a2: number;
  c: number;
  sse: number;
}

/**
 * Separable linear least-squares solve for y(t) = a1*sin(B*t) + a2*cos(B*t) + c at fixed B.
 */
function solveLinearSineAtB(
  times: Float64Array,
  ys: Float64Array,
  B: number,
): LinearSineSolution {
  const n = times.length;
  let ss = 0;
  let sc = 0;
  let cc = 0;
  let s1 = 0;
  let c1 = 0;
  let sy = 0;
  let cy = 0;
  let y1 = 0;

  for (let i = 0; i < n; i++) {
    const bt = B * times[i];
    const sv = Math.sin(bt);
    const cv = Math.cos(bt);
    const yi = ys[i];

    ss += sv * sv;
    sc += sv * cv;
    cc += cv * cv;
    s1 += sv;
    c1 += cv;
    sy += sv * yi;
    cy += cv * yi;
    y1 += yi;
  }

  const sol = solve3x3(
    [
      [ss + 1e-12, sc, s1],
      [sc, cc + 1e-12, c1],
      [s1, c1, n + 1e-12],
    ],
    [sy, cy, y1],
  );

  if (!sol) {
    const meanY = y1 / Math.max(1, n);
    let sse = 0;
    for (let i = 0; i < n; i++) {
      const e = ys[i] - meanY;
      sse += e * e;
    }
    return { a1: 0, a2: 0, c: meanY, sse };
  }

  const [a1, a2, c] = sol;
  let sse = 0;
  for (let i = 0; i < n; i++) {
    const bt = B * times[i];
    const pred = a1 * Math.sin(bt) + a2 * Math.cos(bt) + c;
    const err = ys[i] - pred;
    sse += err * err;
  }

  return { a1, a2, c, sse };
}

/**
 * Estimate average angular speed B_0 (rad/s) by linear regression on unwrapped angleRad(t).
 */
export function estimateAngularSpeed(samples: readonly ProcessedMotionSample[]): number {
  const n = samples.length;
  if (n < 2) return 0;

  let tMean = 0;
  let aMean = 0;
  for (let i = 0; i < n; i++) {
    tMean += samples[i].t;
    aMean += samples[i].angleRad;
  }
  tMean /= n;
  aMean /= n;

  let num = 0;
  let den = 0;
  for (let i = 0; i < n; i++) {
    const dt = samples[i].t - tMean;
    num += dt * (samples[i].angleRad - aMean);
    den += dt * dt;
  }

  return den > 1e-12 ? num / den : 0;
}

/**
 * Fit a sinusoidal model y(t) = A * sin(B * t + phi) + C using variable projection:
 * 1. Estimate initial angular speed B_0 from unwrapped angle slope (or caller hint).
 * 2. Coarse bracket scan around B_0 + golden-section frequency refinement minimizing SSE(B).
 * 3. Closed-form 3x3 linear least-squares solve for (A, phi, C) at optimal B.
 *
 * Returns `SineModelParams` with `period = 2*pi / |B|`, `rSquared`, and `source: 'fitted'`.
 */
export function fitSineModel(
  samples: readonly ProcessedMotionSample[],
  initialAngularSpeed?: number,
): SineModelParams {
  const n = samples.length;
  if (n < 3) {
    const fallbackC = n > 0 ? samples[0].y : 0;
    return {
      amplitude: 0,
      angularSpeed: initialAngularSpeed ?? 0,
      phase: 0,
      verticalShift: fallbackC,
      period: initialAngularSpeed ? TWO_PI / Math.abs(initialAngularSpeed) : 0,
      rSquared: 0,
      source: 'fitted',
    };
  }

  const times = new Float64Array(n);
  const ys = new Float64Array(n);
  let yMean = 0;
  for (let i = 0; i < n; i++) {
    times[i] = samples[i].t;
    ys[i] = samples[i].y;
    yMean += samples[i].y;
  }
  yMean /= n;

  let sst = 0;
  for (let i = 0; i < n; i++) {
    const dy = ys[i] - yMean;
    sst += dy * dy;
  }

  // Step 1: Initial angular speed estimate B_0
  let b0 =
    initialAngularSpeed !== undefined &&
    Number.isFinite(initialAngularSpeed) &&
    Math.abs(initialAngularSpeed) > 1e-4
      ? initialAngularSpeed
      : estimateAngularSpeed(samples);

  const sign = b0 < 0 ? -1 : 1;
  let absB0 = Math.abs(b0);

  // Fallback coarse scan across [0.3, 25] rad/s if angleRad gave no useful speed
  if (absB0 < 1e-3) {
    let bestMag = 1.0;
    let bestSse = Infinity;
    const scanSteps = 120;
    for (let k = 0; k <= scanSteps; k++) {
      const cand = 0.3 + (k / scanSteps) * 24.7;
      const res = solveLinearSineAtB(times, ys, cand);
      if (res.sse < bestSse) {
        bestSse = res.sse;
        bestMag = cand;
      }
    }
    absB0 = bestMag;
    b0 = sign * absB0;
  }

  // Step 2: Coarse bracket search around |B_0| in [0.72 * |B_0|, 1.28 * |B_0|]
  const lowSearch = Math.max(1e-3, absB0 * 0.72);
  const highSearch = absB0 * 1.28;
  const gridPoints = 56;
  const stepSize = (highSearch - lowSearch) / gridPoints;

  let bestGridIdx = 0;
  let bestGridSse = Infinity;
  for (let k = 0; k <= gridPoints; k++) {
    const candMag = lowSearch + k * stepSize;
    const res = solveLinearSineAtB(times, ys, sign * candMag);
    if (res.sse < bestGridSse) {
      bestGridSse = res.sse;
      bestGridIdx = k;
    }
  }

  // Step 3: Golden-section refinement inside the winning bracket
  let left = Math.max(1e-4, lowSearch + Math.max(0, bestGridIdx - 1) * stepSize);
  let right = lowSearch + Math.min(gridPoints, bestGridIdx + 1) * stepSize;

  let x1 = right - GOLDEN_RATIO_CONJ * (right - left);
  let x2 = left + GOLDEN_RATIO_CONJ * (right - left);
  let f1 = solveLinearSineAtB(times, ys, sign * x1).sse;
  let f2 = solveLinearSineAtB(times, ys, sign * x2).sse;

  for (let iter = 0; iter < 50; iter++) {
    if (Math.abs(right - left) < 1e-9 * Math.max(1, absB0)) break;
    if (f1 < f2) {
      right = x2;
      x2 = x1;
      f2 = f1;
      x1 = right - GOLDEN_RATIO_CONJ * (right - left);
      f1 = solveLinearSineAtB(times, ys, sign * x1).sse;
    } else {
      left = x1;
      x1 = x2;
      f1 = f2;
      x2 = left + GOLDEN_RATIO_CONJ * (right - left);
      f2 = solveLinearSineAtB(times, ys, sign * x2).sse;
    }
  }

  const bestAbsB = 0.5 * (left + right);
  const bestB = sign * bestAbsB;
  const bestLin = solveLinearSineAtB(times, ys, bestB);

  const amplitude = Math.hypot(bestLin.a1, bestLin.a2);
  const phase = normalizeAngle(Math.atan2(bestLin.a2, bestLin.a1));
  const verticalShift = bestLin.c;
  const period = TWO_PI / Math.abs(bestB);
  const rSquared = sst > 1e-12 ? Math.max(0, Math.min(1, 1 - bestLin.sse / sst)) : 1;

  return {
    amplitude,
    angularSpeed: bestB,
    phase,
    verticalShift,
    period,
    rSquared,
    source: 'fitted',
  };
}

/**
 * Evaluate a SineModelParams at timestamp t (seconds).
 */
export function evaluateSineModel(
  model: SineModelParams,
  t: number,
): { x: number; y: number; vy: number; angleRad: number } {
  const angleRad = model.angularSpeed * t + model.phase;
  const x = model.amplitude * Math.cos(angleRad);
  const y = model.amplitude * Math.sin(angleRad) + model.verticalShift;
  const vy = model.amplitude * model.angularSpeed * Math.cos(angleRad);
  return { x, y, vy, angleRad };
}

/**
 * Create a new simulated SineModelParams from a base fitted model and digital
 * parameter overrides (playbackSpeed, amplitudeScale, verticalShiftOffset, phaseOffsetRad).
 *
 * Explicitly tags `source: 'simulated'` and never mutates the base model.
 * Note: Changing playbackSpeed by factor k scales B' = k*B and T' = T/k while keeping A and C invariant.
 */
export function createSimulatedModel(
  baseModel: SineModelParams,
  overrides: SimulationOverrides = {},
): SineModelParams {
  const speed = overrides.playbackSpeed ?? 1;
  if (!(Math.abs(speed) > 1e-6)) {
    throw new Error('playbackSpeed must be non-zero');
  }
  const amplitudeScale = overrides.amplitudeScale ?? 1;
  const verticalShiftOffset = overrides.verticalShiftOffset ?? 0;
  const phaseOffsetRad = overrides.phaseOffsetRad ?? 0;

  const angularSpeed = baseModel.angularSpeed * speed;
  const amplitude = Math.abs(baseModel.amplitude * amplitudeScale);
  const verticalShift = baseModel.verticalShift + verticalShiftOffset;
  const phase = normalizeAngle(baseModel.phase + phaseOffsetRad);
  const period = TWO_PI / Math.abs(angularSpeed);

  return {
    amplitude,
    angularSpeed,
    phase,
    verticalShift,
    period,
    source: 'simulated',
  };
}

/**
 * Generate clean simulated motion samples from any SineModelParams over [0, durationSec].
 */
export function generateSimulatedSamples(
  model: SineModelParams,
  durationSec: number,
  sampleRateHz = 60,
  strobeIntervalSec?: number,
): ProcessedMotionSample[] {
  const steps = Math.max(2, Math.round(durationSec * sampleRateHz));
  const samples: ProcessedMotionSample[] = new Array(steps + 1);

  for (let i = 0; i <= steps; i++) {
    const t = (i / steps) * durationSec;
    const state = evaluateSineModel(model, t);
    samples[i] = {
      t,
      x: state.x,
      y: state.y,
      angleRad: state.angleRad,
      omegaRadPerSec: model.angularSpeed,
      vy: state.vy,
    };
  }

  if (strobeIntervalSec !== undefined && strobeIntervalSec > 0) {
    const strobeSet = new Set(selectStrobeIndices(samples, strobeIntervalSec));
    for (let i = 0; i < samples.length; i++) {
      samples[i].isStrobe = strobeSet.has(i);
    }
  }

  return samples;
}

/**
 * Produce a simulated replay CapturedTrial from an existing measured trial without
 * mutating the original trial. Explicitly tags both trial and model `source: 'simulated'`.
 */
export function createSimulatedTrial(
  baseTrial: CapturedTrial,
  overrides: SimulationOverrides,
  options?: {
    sampleRateHz?: number;
    strobeIntervalSec?: number;
    label?: string;
  },
): CapturedTrial {
  const simulatedModel = createSimulatedModel(baseTrial.fittedModel, overrides);
  const sampleRateHz = options?.sampleRateHz ?? 60;
  const samples = generateSimulatedSamples(
    simulatedModel,
    baseTrial.durationSec,
    sampleRateHz,
    options?.strobeIntervalSec,
  );

  const ampRatio =
    baseTrial.fittedModel.amplitude > 1e-6
      ? simulatedModel.amplitude / baseTrial.fittedModel.amplitude
      : 1;

  return {
    id: `${baseTrial.id}-sim-${overrides.playbackSpeed ?? 1}x`,
    label: options?.label ?? `${baseTrial.label} (Simulated)`,
    source: 'simulated',
    createdAtIso: new Date().toISOString(),
    durationSec: baseTrial.durationSec,
    circleFit: {
      ...baseTrial.circleFit,
      radius: baseTrial.circleFit.radius * ampRatio,
      rmsResidual: 0,
      quality: 1,
    },
    samples,
    fittedModel: simulatedModel,
    unitLabel: baseTrial.unitLabel,
  };
}

/**
 * Apply a zero-phase 3-point weighted moving average [0.2, 0.6, 0.2] to interior (x, y)
 * samples (preserving endpoints and phase) and recompute consistent unwrapped angleRad,
 * omegaRadPerSec, and vy so live webcam captures project smoothly onto Stages 3-4.
 */
function smoothMotionSamplesZeroPhase(
  samples: ProcessedMotionSample[],
  verticalShift: number,
  windowRadius: number,
): ProcessedMotionSample[] {
  const n = samples.length;
  if (n < 5) return samples;

  const times = new Float64Array(n);
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const unwrapped = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    times[i] = samples[i].t;
    if (i === 0 || i === n - 1) {
      xs[i] = samples[i].x;
      ys[i] = samples[i].y;
    } else {
      xs[i] = 0.2 * samples[i - 1].x + 0.6 * samples[i].x + 0.2 * samples[i + 1].x;
      ys[i] = 0.2 * samples[i - 1].y + 0.6 * samples[i].y + 0.2 * samples[i + 1].y;
    }
  }

  let prevWrapped = 0;
  for (let i = 0; i < n; i++) {
    const wrapped = Math.atan2(ys[i] - verticalShift, xs[i]);
    if (i === 0) {
      unwrapped[0] = Object.is(wrapped, -0) ? 0 : wrapped;
    } else {
      unwrapped[i] = unwrapped[i - 1] + wrapAngleDelta(wrapped - prevWrapped);
    }
    prevWrapped = wrapped;
  }

  const omegas = computeLocalSlopes(times, unwrapped, windowRadius);
  const vys = computeLocalSlopes(times, ys, windowRadius);

  return samples.map((s, i) => ({
    ...s,
    x: xs[i],
    y: ys[i],
    angleRad: unwrapped[i],
    omegaRadPerSec: omegas[i],
    vy: vys[i],
  }));
}

/**
 * End-to-end reconstruction pipeline: RawTrackingPoint[] -> CapturedTrial.
 * Includes:
 * 1. Iterative radial-inlier outlier rejection (drops stray walk-back / dark-jacket spikes > 0.35*R)
 * 2. Phase-preserving 3-point weighted smoothing on noisy captures for crisp Stage 3/4 projection
 * 3. Adaptive equal-time strobe sampling (~12 dots/rev minimum even on fast T ~ 0.5s hand spins)
 */
export function buildCapturedTrialFromPoints(
  points: readonly RawTrackingPoint[],
  options: BuildTrialOptions,
): CapturedTrial {
  const minConf = options.minConfidence ?? 0.35;
  const aspectRatio = options.aspectRatio ?? 1.0;
  const radialTol = options.radialOutlierTolerance ?? 0.35;

  const valid = points.filter(
    (p) => p.confidence >= minConf && Number.isFinite(p.t) && Number.isFinite(p.nx) && Number.isFinite(p.ny),
  );

  // Pass 1: initial circle fit
  let workingPoints: readonly RawTrackingPoint[] = valid;
  let circleFit = fitCircle(workingPoints, {
    minConfidence: minConf,
    aspectRatio,
  });

  // Pass 2: iterative radial-inlier refinement dropping stray spikes > 0.35 * R
  if (circleFit.radius > 1e-4 && valid.length >= 10) {
    const maxRadialErr = radialTol * circleFit.radius;
    let inliers = valid.filter((p) => {
      const dist = Math.hypot((p.nx - circleFit.cx) * aspectRatio, p.ny - circleFit.cy);
      return Math.abs(dist - circleFit.radius) <= maxRadialErr;
    });

    // Trim leading/trailing stationary pre-spin / post-spin frames where angular step is tiny
    if (inliers.length >= 12) {
      const angles = inliers.map((p) =>
        Math.atan2(-(p.ny - circleFit.cy), (p.nx - circleFit.cx) * aspectRatio),
      );
      let firstMoving = 0;
      while (
        firstMoving + 1 < inliers.length - 8 &&
        Math.abs(wrapAngleDelta(angles[firstMoving + 1] - angles[firstMoving])) < 0.025
      ) {
        firstMoving++;
      }
      let lastMoving = inliers.length - 1;
      while (
        lastMoving - 1 > firstMoving + 8 &&
        Math.abs(wrapAngleDelta(angles[lastMoving] - angles[lastMoving - 1])) < 0.025
      ) {
        lastMoving--;
      }
      if (lastMoving - firstMoving + 1 >= 8) {
        inliers = inliers.slice(firstMoving, lastMoving + 1);
      }
    }

    if (inliers.length >= Math.max(8, Math.floor(valid.length * 0.4)) && inliers.length < valid.length) {
      workingPoints = inliers;
      circleFit = fitCircle(workingPoints, {
        minConfidence: minConf,
        aspectRatio,
      });
    }
  }

  let samples = reconstructMotion(workingPoints, circleFit, {
    ...options,
    strobeIntervalSec: undefined, // Applied after sine fit so fast spins get >= 12 dots/rev
  });

  // Lightweight zero-phase 3-point smoothing when measurement jitter is present (or forced)
  const relResidual =
    circleFit.radius > 1e-6 ? circleFit.rmsResidual / circleFit.radius : 0;
  const shouldSmooth =
    options.smoothSamples === true ||
    (options.smoothSamples !== false && relResidual > 0.005);

  if (shouldSmooth && samples.length >= 5) {
    const winRadius = options.derivativeWindowRadius ?? (samples.length >= 7 ? 2 : 1);
    samples = smoothMotionSamplesZeroPhase(samples, options.verticalShiftUnits ?? 0, winRadius);
  }

  const rawFittedModel = fitSineModel(samples);
  // For live webcam captures, normalize angular speed positive & phase = 0 so every real
  // recorded spin starts cleanly at (0, 0) rising clockwise (9 -> 12 o'clock) with the
  // student's exact measured amplitude A and period T = 2π/|B|.
  const fittedModel: SineModelParams = options.id.startsWith('webcam-')
    ? {
        ...rawFittedModel,
        angularSpeed: Math.abs(rawFittedModel.angularSpeed),
        phase: 0,
      }
    : rawFittedModel;
  const rawDurationSec =
    samples.length >= 2 ? samples[samples.length - 1].t - samples[0].t : 0;

  // Adaptive equal-time strobe interval: ensure fast hand spins (e.g. T ~ 0.5s)
  // always get ~12 crisp equal-time dots per revolution rather than <8 sparse dots.
  let effectiveStrobeInterval = options.strobeIntervalSec;
  if (fittedModel.period > 0.15) {
    if (
      effectiveStrobeInterval === undefined ||
      !(effectiveStrobeInterval > 0) ||
      effectiveStrobeInterval > fittedModel.period / 8
    ) {
      effectiveStrobeInterval = fittedModel.period / 12;
    }
  }

  // Smooth reconstructed playback for live captures: evaluate clean 60Hz trajectory
  // directly from the student's fitted real motion (A, B, phi, C) over a clean window
  // so Stages 3-7 replay smoothly with zero before/after jumpiness.
  const shouldResampleSmooth =
    options.resampleSmoothPlayback ?? (!options.id.startsWith('demo-') && fittedModel.amplitude > 1e-4 && Math.abs(fittedModel.angularSpeed) > 1e-3);

  let durationSec = rawDurationSec;
  if (shouldResampleSmooth && fittedModel.period > 0.1) {
    durationSec = Math.min(6.0, Math.max(rawDurationSec, 2 * fittedModel.period, 3.0));
    samples = generateSimulatedSamples(
      fittedModel,
      durationSec,
      60,
      effectiveStrobeInterval,
    );
  } else if (
    effectiveStrobeInterval !== undefined &&
    effectiveStrobeInterval > 0 &&
    samples.length > 0
  ) {
    const strobeSet = new Set(selectStrobeIndices(samples, effectiveStrobeInterval));
    for (let i = 0; i < samples.length; i++) {
      samples[i].isStrobe = strobeSet.has(i);
    }
  }

  const trackedNote =
    !options.id.startsWith('demo-') && !options.label.includes('tracked')
      ? `${options.label} (${workingPoints.length} tracked frames)`
      : options.label;

  return {
    id: options.id,
    label: trackedNote,
    source: options.source ?? 'measured',
    createdAtIso: options.createdAtIso ?? new Date().toISOString(),
    durationSec,
    circleFit,
    samples,
    fittedModel,
    unitLabel: options.unitLabel ?? 'cm',
  };
}

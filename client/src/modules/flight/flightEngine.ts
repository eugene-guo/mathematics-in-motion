import type { DataSourceKind, RawTrackingPoint } from '../../../../shared/contracts';

export type FlightPresetId = 'arc_lob' | 'high_toss' | 'fast_pass';

export interface FlightSample {
  /** Elapsed time in seconds from start of flight arc */
  t: number;
  /** Horizontal position x in cm */
  x: number;
  /** Vertical height h upwards-positive in cm */
  h: number;
  /** Instantaneous vertical velocity v_h = dh/dt in cm/s */
  vh: number;
  /** Equal-time strobe snapshot marker for Stage-style Δ²h constancy inspection */
  isStrobe?: boolean;
}

export interface QuadraticFit {
  /** Standard form: h(x) = a*x^2 + b*x + c */
  a: number;
  b: number;
  c: number;
  /** Completed-square / vertex form: h(x) = a*(x - vertexX)^2 + vertexH */
  vertexX: number;
  vertexH: number;
  /** Vertical axis of symmetry x = -b / (2a) */
  axisOfSymmetryX: number;
  /** Coefficient of determination R^2 */
  rSquared: number;
  /** Provenance tag */
  source: DataSourceKind;
}

export interface TimeQuadraticFit {
  /** Temporal kinematics: h(t) = aT*t^2 + bT*t + cT */
  aT: number;
  bT: number;
  cT: number;
  /** Time of peak height where v_h = 0 */
  vertexT: number;
  vertexH: number;
  /** Effective downward acceleration g_eff = -2 * aT in cm/s^2 */
  effectiveGravityCmPerSec2: number;
  rSquared: number;
}

export interface SecondDifferenceStats {
  strobeCount: number;
  strobeIntervalSec: number;
  /** First differences Δh_k = h_k - h_{k-1} across equal-time strobe dots */
  firstDiffs: number[];
  /** Second differences Δ²h_k = Δh_k - Δh_{k-1} (constant negative for parabolic gravity) */
  secondDiffs: number[];
  meanSecondDiff: number;
  secondDiffStd: number;
  /** Constancy score in [0, 1] (closer to 1 means tighter constant acceleration Δ²h) */
  constancyScore: number;
}

export interface FlightTrial {
  id: string;
  presetId: FlightPresetId | 'live';
  label: string;
  description: string;
  source: DataSourceKind;
  durationSec: number;
  xMinCm: number;
  xMaxCm: number;
  samples: FlightSample[];
  spatialFit: QuadraticFit;
  timeFit: TimeQuadraticFit;
  secondDiffs: SecondDifferenceStats;
}

export interface FlightPresetSpec {
  id: FlightPresetId;
  label: string;
  shortLabel: string;
  description: string;
  seed: number;
  xStartCm: number;
  xEndCm: number;
  vertexXCm: number;
  vertexHCm: number;
  aCoeff: number;
  durationSec: number;
}

export interface FlightSimulationOverrides {
  /** Scale factor applied to curvature a (1.0 = original) */
  aScale?: number;
  /** Horizontal shift applied to vertex x_v in cm */
  vertexXOffsetCm?: number;
  /** Vertical shift applied to vertex height k in cm */
  vertexHOffsetCm?: number;
}

export const FLIGHT_FRAME_WIDTH_CM = 220;
export const FLIGHT_FRAME_HEIGHT_CM = 165;

export const FLIGHT_PRESET_SPECS: Record<FlightPresetId, FlightPresetSpec> = {
  arc_lob: {
    id: 'arc_lob',
    label: 'Arc Lob (Classic Parabola)',
    shortLabel: 'Arc Lob',
    description: 'Balanced classroom underhand toss peaking cleanly at 138 cm with symmetric rise and fall.',
    seed: 19381,
    xStartCm: 22,
    xEndCm: 198,
    vertexXCm: 110,
    vertexHCm: 138,
    aCoeff: -0.0118,
    durationSec: 0.94,
  },
  high_toss: {
    id: 'high_toss',
    label: 'High Toss (Steep Curvature |a|)',
    shortLabel: 'High Toss',
    description: 'Steeper upward throw peaking near 160 cm — notice how larger |a| creates a narrower parabola.',
    seed: 31729,
    xStartCm: 40,
    xEndCm: 180,
    vertexXCm: 110,
    vertexHCm: 160,
    aCoeff: -0.0235,
    durationSec: 1.12,
  },
  fast_pass: {
    id: 'fast_pass',
    label: 'Fast Pass (Gentle Curvature |a|)',
    shortLabel: 'Fast Pass',
    description: 'Quick horizontal pass across the frame — smaller |a| opens the parabola wider while Δ²h stays constant.',
    seed: 44893,
    xStartCm: 16,
    xEndCm: 206,
    vertexXCm: 111,
    vertexHCm: 108,
    aCoeff: -0.0058,
    durationSec: 0.68,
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
 * Solve 3x3 linear system A * x = b using Gaussian elimination with partial pivoting.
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
 * Numerically stable centered least-squares quadratic fit y(u) = a*u^2 + b*u + c.
 */
export function fitQuadratic1D(
  xs: readonly number[],
  ys: readonly number[],
  source: DataSourceKind = 'fitted',
): QuadraticFit {
  const n = Math.min(xs.length, ys.length);
  if (n < 3) {
    const meanX = n > 0 ? xs[0] : 0;
    const meanY = n > 0 ? ys[0] : 0;
    return {
      a: 0,
      b: 0,
      c: meanY,
      vertexX: meanX,
      vertexH: meanY,
      axisOfSymmetryX: meanX,
      rSquared: 0,
      source,
    };
  }

  let meanX = 0;
  let meanY = 0;
  for (let i = 0; i < n; i++) {
    meanX += xs[i];
    meanY += ys[i];
  }
  meanX /= n;
  meanY /= n;

  // Center x around meanX for rock-solid conditioning
  let su4 = 0;
  let su3 = 0;
  let su2 = 0;
  let su1 = 0;
  let su2y = 0;
  let su1y = 0;
  let sy = 0;

  for (let i = 0; i < n; i++) {
    const u = xs[i] - meanX;
    const u2 = u * u;
    const y = ys[i];
    su4 += u2 * u2;
    su3 += u2 * u;
    su2 += u2;
    su1 += u;
    su2y += u2 * y;
    su1y += u * y;
    sy += y;
  }

  const sol = solve3x3(
    [
      [su4 + 1e-12, su3, su2],
      [su3, su2 + 1e-12, su1],
      [su2, su1, n + 1e-12],
    ],
    [su2y, su1y, sy],
  );

  if (!sol) {
    return {
      a: 0,
      b: 0,
      c: meanY,
      vertexX: meanX,
      vertexH: meanY,
      axisOfSymmetryX: meanX,
      rSquared: 0,
      source,
    };
  }

  const [A, B, C] = sol;
  // Convert h(x) = A(x - m)^2 + B(x - m) + C -> a*x^2 + b*x + c
  const a = A;
  const b = B - 2 * A * meanX;
  const c = C - B * meanX + A * meanX * meanX;

  const vertexX = Math.abs(a) > 1e-10 ? -b / (2 * a) : meanX;
  const vertexH = a * vertexX * vertexX + b * vertexX + c;

  let sse = 0;
  let sst = 0;
  for (let i = 0; i < n; i++) {
    const pred = a * xs[i] * xs[i] + b * xs[i] + c;
    const err = ys[i] - pred;
    sse += err * err;
    const dev = ys[i] - meanY;
    sst += dev * dev;
  }

  const rSquared = sst > 1e-12 ? Math.max(0, Math.min(1, 1 - sse / sst)) : 1;

  return {
    a,
    b,
    c,
    vertexX,
    vertexH,
    axisOfSymmetryX: vertexX,
    rSquared,
    source,
  };
}

/**
 * Evaluate h(x) = a*x^2 + b*x + c (equivalently a*(x - vertexX)^2 + vertexH).
 */
export function evaluateQuadratic(fit: Pick<QuadraticFit, 'a' | 'b' | 'c'>, x: number): number {
  return fit.a * x * x + fit.b * x + fit.c;
}

/**
 * Compute equal-time strobe indices and vertical second-difference constancy Δ²h.
 */
export function selectFlightStrobesAndSecondDiffs(
  samples: FlightSample[],
  targetStrobeCount = 11,
): SecondDifferenceStats {
  const n = samples.length;
  if (n < 3) {
    return {
      strobeCount: n,
      strobeIntervalSec: 0,
      firstDiffs: [],
      secondDiffs: [],
      meanSecondDiff: 0,
      secondDiffStd: 0,
      constancyScore: 0,
    };
  }

  const tStart = samples[0].t;
  const tEnd = samples[n - 1].t;
  const duration = Math.max(1e-4, tEnd - tStart);
  const count = Math.max(5, Math.min(targetStrobeCount, n));
  const intervalSec = duration / (count - 1);

  const selectedIndices: number[] = [];
  let cursor = 0;
  let lastPicked = -1;

  for (let k = 0; k < count; k++) {
    const targetT = tStart + k * intervalSec;
    while (cursor + 1 < n && samples[cursor + 1].t < targetT) {
      cursor++;
    }
    let bestIdx = cursor;
    if (
      cursor + 1 < n &&
      Math.abs(samples[cursor + 1].t - targetT) < Math.abs(samples[cursor].t - targetT)
    ) {
      bestIdx = cursor + 1;
    }
    if (bestIdx > lastPicked) {
      selectedIndices.push(bestIdx);
      lastPicked = bestIdx;
    }
  }

  const strobeSet = new Set(selectedIndices);
  for (let i = 0; i < n; i++) {
    samples[i].isStrobe = strobeSet.has(i);
  }

  const strobeHeights = selectedIndices.map((idx) => samples[idx].h);
  const firstDiffs: number[] = [];
  for (let i = 1; i < strobeHeights.length; i++) {
    firstDiffs.push(strobeHeights[i] - strobeHeights[i - 1]);
  }
  const secondDiffs: number[] = [];
  for (let i = 1; i < firstDiffs.length; i++) {
    secondDiffs.push(firstDiffs[i] - firstDiffs[i - 1]);
  }

  const m = secondDiffs.length;
  if (m === 0) {
    return {
      strobeCount: selectedIndices.length,
      strobeIntervalSec: intervalSec,
      firstDiffs,
      secondDiffs,
      meanSecondDiff: 0,
      secondDiffStd: 0,
      constancyScore: 0,
    };
  }

  const meanSecondDiff = secondDiffs.reduce((s, v) => s + v, 0) / m;
  const variance =
    secondDiffs.reduce((s, v) => s + (v - meanSecondDiff) * (v - meanSecondDiff), 0) / m;
  const secondDiffStd = Math.sqrt(variance);
  const denom = Math.max(1e-3, Math.abs(meanSecondDiff));
  const constancyScore = Math.max(0, Math.min(1, 1 - secondDiffStd / (denom * 1.5)));

  return {
    strobeCount: selectedIndices.length,
    strobeIntervalSec: intervalSec,
    firstDiffs,
    secondDiffs,
    meanSecondDiff,
    secondDiffStd,
    constancyScore,
  };
}

/**
 * Extract the primary rising+falling ballistic arc around the global height peak
 * from a live webcam throw recording (trimming pre-throw hold / post-catch dwell).
 */
function isolatePrimaryBallisticArc(
  valid: readonly RawTrackingPoint[],
  frameWidthCm: number,
  frameHeightCm: number,
): RawTrackingPoint[] {
  const n = valid.length;
  if (n <= 10) return valid.slice();

  // Compute upwards-positive heights
  const heights = valid.map((p) => (1 - p.ny) * frameHeightCm);
  let peakIdx = 0;
  for (let i = 1; i < n; i++) {
    if (heights[i] > heights[peakIdx]) peakIdx = i;
  }

  // Walk backward from peak while ball is predominantly rising & moving horizontally
  let startIdx = peakIdx;
  let flatCount = 0;
  for (let i = peakIdx - 1; i >= 0; i--) {
    const dt = Math.max(1e-3, valid[i + 1].t - valid[i].t);
    const dx = Math.abs(valid[i + 1].nx - valid[i].nx) * frameWidthCm;
    const dh = heights[i + 1] - heights[i]; // positive means rising toward peak
    const speed = Math.hypot(dx, dh) / dt;

    // Stop if the ball starts rising backward (previous bounce) or was held still
    if (dh < -3.5 && peakIdx - i >= 3) break;
    if (speed < 18 && peakIdx - i >= 3) {
      flatCount++;
      if (flatCount >= 2) break;
    } else {
      flatCount = 0;
    }
    startIdx = i;
  }

  // Walk forward from peak while ball is predominantly falling
  let endIdx = peakIdx;
  flatCount = 0;
  for (let i = peakIdx + 1; i < n; i++) {
    const dt = Math.max(1e-3, valid[i].t - valid[i - 1].t);
    const dx = Math.abs(valid[i].nx - valid[i - 1].nx) * frameWidthCm;
    const dh = heights[i] - heights[i - 1]; // negative means falling from peak
    const speed = Math.hypot(dx, dh) / dt;

    // Stop on bounce/catch upward reversal or stationary hold
    if (dh > 3.5 && i - peakIdx >= 3) break;
    if (speed < 18 && i - peakIdx >= 3) {
      flatCount++;
      if (flatCount >= 2) break;
    } else {
      flatCount = 0;
    }
    endIdx = i;
  }

  const sliced = valid.slice(startIdx, endIdx + 1);
  return sliced.length >= 6 ? sliced : valid.slice();
}

/**
 * Reconstruct a complete FlightTrial from raw webcam or synthetic tracking points:
 * - Filters confidence >= minConfidence and isolates the primary ballistic arc
 * - Inverts image Y so +h is upwards in cm
 * - Fits spatial quadratic h(x) = a*x^2 + b*x + c (and completed-square form)
 * - Fits temporal quadratic h(t) = a_t*t^2 + b_t*t + c_t
 * - Marks equal-time strobe dots and computes Δ²h second-difference constancy
 */
export function buildFlightTrialFromPoints(
  points: readonly RawTrackingPoint[],
  options: {
    id: string;
    presetId?: FlightPresetId | 'live';
    label: string;
    description?: string;
    source?: DataSourceKind;
    minConfidence?: number;
    frameWidthCm?: number;
    frameHeightCm?: number;
    targetStrobeCount?: number;
    trimToArc?: boolean;
  },
): FlightTrial {
  const minConf = options.minConfidence ?? 0.35;
  const frameWidthCm = options.frameWidthCm ?? FLIGHT_FRAME_WIDTH_CM;
  const frameHeightCm = options.frameHeightCm ?? FLIGHT_FRAME_HEIGHT_CM;

  const valid = points
    .filter(
      (p) =>
        p.confidence >= minConf &&
        Number.isFinite(p.t) &&
        Number.isFinite(p.nx) &&
        Number.isFinite(p.ny),
    )
    .slice()
    .sort((a, b) => a.t - b.t);

  const arcPts =
    options.trimToArc !== false
      ? isolatePrimaryBallisticArc(valid, frameWidthCm, frameHeightCm)
      : valid;

  const n = arcPts.length;
  const t0 = n > 0 ? arcPts[0].t : 0;

  let rawSamples: FlightSample[] = arcPts.map((p) => ({
    t: p.t - t0,
    x: p.nx * frameWidthCm,
    h: (1 - p.ny) * frameHeightCm, // Invert image Y so upwards height is positive!
    vh: 0,
  }));

  // Pass 1: initial quadratic fit on extracted arc
  let spatialFit = fitQuadratic1D(
    rawSamples.map((s) => s.x),
    rawSamples.map((s) => s.h),
    'fitted',
  );

  // Pass 2: trim strictly to the contiguous airborne parabolic inlier segment
  // (drops pre-release / post-catch jumps whose vertical residual exceeds 18% of arc height)
  if (options.trimToArc !== false && rawSamples.length >= 8 && spatialFit.a < -1e-6) {
    const minH = Math.min(...rawSamples.map((s) => s.h));
    const arcHeight = Math.max(15, spatialFit.vertexH - minH);
    const maxVertErr = 0.18 * arcHeight;

    const isInlier = rawSamples.map(
      (s) => Math.abs(s.h - evaluateQuadratic(spatialFit, s.x)) <= maxVertErr,
    );

    // Find peak index inside rawSamples and keep longest contiguous inlier run containing (or nearest) peak
    let peakIdx = 0;
    for (let i = 1; i < rawSamples.length; i++) {
      if (rawSamples[i].h > rawSamples[peakIdx].h) peakIdx = i;
    }

    let bestStart = 0;
    let bestEnd = -1;
    let curStart = -1;
    for (let i = 0; i <= rawSamples.length; i++) {
      if (i < rawSamples.length && isInlier[i]) {
        if (curStart === -1) curStart = i;
      } else if (curStart !== -1) {
        const curEnd = i - 1;
        const containsPeak = curStart <= peakIdx && peakIdx <= curEnd;
        const bestContainsPeak = bestStart <= peakIdx && peakIdx <= bestEnd;
        const curLen = curEnd - curStart + 1;
        const bestLen = bestEnd - bestStart + 1;
        if (
          (containsPeak && !bestContainsPeak) ||
          (containsPeak === bestContainsPeak && curLen > bestLen)
        ) {
          bestStart = curStart;
          bestEnd = curEnd;
        }
        curStart = -1;
      }
    }

    if (bestEnd - bestStart + 1 >= 5 && bestEnd - bestStart + 1 < rawSamples.length) {
      const baseT = rawSamples[bestStart].t;
      rawSamples = rawSamples.slice(bestStart, bestEnd + 1).map((s) => ({
        ...s,
        t: s.t - baseT,
      }));
      spatialFit = fitQuadratic1D(
        rawSamples.map((s) => s.x),
        rawSamples.map((s) => s.h),
        'fitted',
      );
    }
  }

  const rawTimeFit = fitQuadratic1D(
    rawSamples.map((s) => s.t),
    rawSamples.map((s) => s.h),
    'fitted',
  );
  const timeFit: TimeQuadraticFit = {
    aT: rawTimeFit.a,
    bT: rawTimeFit.b,
    cT: rawTimeFit.c,
    vertexT: rawTimeFit.vertexX,
    vertexH: rawTimeFit.vertexH,
    effectiveGravityCmPerSec2: Math.max(0, -2 * rawTimeFit.a),
    rSquared: rawTimeFit.rSquared,
  };

  const xStart = rawSamples.length > 0 ? rawSamples[0].x : 0;
  const xEnd = rawSamples.length > 0 ? rawSamples[rawSamples.length - 1].x : frameWidthCm;
  const xMinCm = rawSamples.length > 0 ? Math.min(...rawSamples.map((s) => s.x)) : 0;
  const xMaxCm = rawSamples.length > 0 ? Math.max(...rawSamples.map((s) => s.x)) : frameWidthCm;
  const durationSec =
    rawSamples.length >= 2
      ? Math.max(0.25, rawSamples[rawSamples.length - 1].t - rawSamples[0].t)
      : 0;

  // Smooth airborne resampling along the student's fitted parabola h(x) = ax^2 + bx + c
  // so replayed ball & equal-time strobe dots glide smoothly with zero before/after jumpiness!
  let samples: FlightSample[];
  if (rawSamples.length >= 5 && Number.isFinite(spatialFit.a) && durationSec > 0.05) {
    const smoothSteps = Math.max(48, Math.round(durationSec * 60));
    const vx = (xEnd - xStart) / durationSec;
    samples = new Array(smoothSteps + 1);
    for (let i = 0; i <= smoothSteps; i++) {
      const frac = i / smoothSteps;
      const t = frac * durationSec;
      const x = xStart + frac * (xEnd - xStart);
      const h = evaluateQuadratic(spatialFit, x);
      const vh = (2 * spatialFit.a * x + spatialFit.b) * vx;
      samples[i] = { t, x, h, vh };
    }
  } else {
    samples = rawSamples;
    for (let i = 0; i < samples.length; i++) {
      const prev = Math.max(0, i - 1);
      const next = Math.min(samples.length - 1, i + 1);
      const dt = samples[next].t - samples[prev].t;
      samples[i].vh = dt > 1e-5 ? (samples[next].h - samples[prev].h) / dt : 0;
    }
  }

  const secondDiffs = selectFlightStrobesAndSecondDiffs(
    samples,
    options.targetStrobeCount ?? 11,
  );

  return {
    id: options.id,
    presetId: options.presetId ?? 'live',
    label: options.label,
    description:
      options.description ??
      'Captured ball throw reconstructed as a smooth airborne parabola h(x) = ax² + bx + c.',
    source: options.source ?? 'measured',
    durationSec,
    xMinCm,
    xMaxCm,
    samples,
    spatialFit,
    timeFit,
    secondDiffs,
  };
}

/**
 * Generate reproducible raw tracking points for one of the 3 demo throw presets.
 */
export function generateFlightDemoRawPoints(presetId: FlightPresetId): RawTrackingPoint[] {
  const spec = FLIGHT_PRESET_SPECS[presetId];
  const rng = createSeededRng(spec.seed);
  const fps = 60;
  const steps = Math.max(24, Math.round(spec.durationSec * fps));
  const points: RawTrackingPoint[] = new Array(steps + 1);

  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const t = frac * spec.durationSec;
    const xCm = spec.xStartCm + frac * (spec.xEndCm - spec.xStartCm);
    const dx = xCm - spec.vertexXCm;
    const exactH = spec.aCoeff * dx * dx + spec.vertexHCm;

    const jitterX = nextGaussian(rng) * 0.45;
    const jitterH = nextGaussian(rng) * 0.55;

    const nx = Math.max(0.02, Math.min(0.98, (xCm + jitterX) / FLIGHT_FRAME_WIDTH_CM));
    const ny = Math.max(0.02, Math.min(0.98, 1 - (exactH + jitterH) / FLIGHT_FRAME_HEIGHT_CM));

    points[i] = {
      t,
      nx,
      ny,
      radiusNorm: 0.036,
      confidence: 0.94,
    };
  }

  return points;
}

/**
 * Create a reproducible measured FlightTrial preset by running raw points through the full quadratic fitter.
 */
export function createFlightPresetTrial(presetId: FlightPresetId): FlightTrial {
  const spec = FLIGHT_PRESET_SPECS[presetId];
  const raw = generateFlightDemoRawPoints(presetId);

  return buildFlightTrialFromPoints(raw, {
    id: `flight-${spec.id}`,
    presetId,
    label: spec.label,
    description: spec.description,
    source: 'measured',
    trimToArc: false,
    targetStrobeCount: 11,
  });
}

/**
 * Create an immutable simulated FlightTrial from a base trial when exploring
 * curvature `a`, horizontal vertex shift `x_v`, or vertical vertex height `k`.
 * Explicitly tags both trial and spatialFit with `source: 'simulated'`.
 */
export function createSimulatedFlightTrial(
  baseTrial: FlightTrial,
  overrides: FlightSimulationOverrides,
): FlightTrial {
  const aScale = overrides.aScale ?? 1.0;
  const vertexXOffsetCm = overrides.vertexXOffsetCm ?? 0;
  const vertexHOffsetCm = overrides.vertexHOffsetCm ?? 0;

  const base = baseTrial.spatialFit;
  const a = base.a * aScale;
  const vertexX = base.vertexX + vertexXOffsetCm;
  const vertexH = base.vertexH + vertexHOffsetCm;
  // Expand h(x) = a*(x - vertexX)^2 + vertexH = a*x^2 - 2*a*vertexX*x + (a*vertexX^2 + vertexH)
  const b = -2 * a * vertexX;
  const c = a * vertexX * vertexX + vertexH;

  const steps = Math.max(40, baseTrial.samples.length - 1);
  const duration = Math.max(0.4, baseTrial.durationSec);
  const xSpan = Math.max(40, baseTrial.xMaxCm - baseTrial.xMinCm);
  const vx = xSpan / duration;

  const samples: FlightSample[] = new Array(steps + 1);
  for (let i = 0; i <= steps; i++) {
    const frac = i / steps;
    const t = frac * duration;
    const x = baseTrial.xMinCm + frac * xSpan;
    const dx = x - vertexX;
    const h = a * dx * dx + vertexH;
    // dh/dt = (dh/dx) * (dx/dt) = 2*a*(x - vertexX) * vx
    const vh = 2 * a * dx * vx;
    samples[i] = { t, x, h, vh };
  }

  const secondDiffs = selectFlightStrobesAndSecondDiffs(samples, 11);
  const rawTimeFit = fitQuadratic1D(
    samples.map((s) => s.t),
    samples.map((s) => s.h),
    'simulated',
  );

  return {
    id: `${baseTrial.id}-sim`,
    presetId: baseTrial.presetId,
    label: `${baseTrial.label} (Simulated)`,
    description: `Simulated quadratic h(x) = ${a.toFixed(4)}(x − ${vertexX.toFixed(1)})² + ${vertexH.toFixed(1)}`,
    source: 'simulated',
    durationSec: duration,
    xMinCm: baseTrial.xMinCm,
    xMaxCm: baseTrial.xMaxCm,
    samples,
    spatialFit: {
      a,
      b,
      c,
      vertexX,
      vertexH,
      axisOfSymmetryX: vertexX,
      rSquared: 1,
      source: 'simulated',
    },
    timeFit: {
      aT: rawTimeFit.a,
      bT: rawTimeFit.b,
      cT: rawTimeFit.c,
      vertexT: rawTimeFit.vertexX,
      vertexH: rawTimeFit.vertexH,
      effectiveGravityCmPerSec2: Math.max(0, -2 * rawTimeFit.a),
      rSquared: 1,
    },
    secondDiffs,
  };
}

/**
 * Linearly interpolate (x, h, vh) at timestamp t along a FlightSample array for smooth replay.
 */
export function interpolateFlightSample(
  samples: readonly FlightSample[],
  t: number,
): FlightSample {
  const n = samples.length;
  if (n === 0) return { t: 0, x: 0, h: 0, vh: 0 };
  if (t <= samples[0].t) return samples[0];
  if (t >= samples[n - 1].t) return samples[n - 1];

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
  if (span <= 1e-9) return s0;
  const alpha = (t - s0.t) / span;
  return {
    t,
    x: s0.x + alpha * (s1.x - s0.x),
    h: s0.h + alpha * (s1.h - s0.h),
    vh: s0.vh + alpha * (s1.vh - s0.vh),
  };
}

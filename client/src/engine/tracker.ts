import type { RawTrackingPoint } from '../../../shared/contracts';

/**
 * Minimal RGBA frame shape satisfied structurally by browser ImageData
 * as well as headless Node/Vitest synthetic buffers.
 */
export interface RGBAFrame {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface HSVColor {
  /** Hue in [0, 360) degrees */
  h: number;
  /** Saturation in [0, 1] */
  s: number;
  /** Value (brightness) in [0, 1] */
  v: number;
}

export interface LabColor {
  /** Perceptual lightness L* in [0, 100] */
  L: number;
  /** Green-Red opponent axis a* (~[-128, 127]) */
  a: number;
  /** Blue-Yellow opponent axis b* (~[-128, 127]) */
  b: number;
}

export interface ColorTarget {
  id: string;
  name: string;
  swatchHex: string;
  /** Target hue in [0, 360) degrees */
  hueDeg: number;
  /** Allowed circular hue deviation in degrees */
  hueToleranceDeg: number;
  /** Minimum HSV saturation [0, 1] */
  satMin: number;
  /** Maximum HSV saturation [0, 1] */
  satMax: number;
  /** Minimum HSV value [0, 1] */
  valMin: number;
  /** Maximum HSV value [0, 1] */
  valMax: number;
  /** Target normalized red chromaticity r = R / (R + G + B) */
  chromaR: number;
  /** Target normalized green chromaticity g = G / (R + G + B) */
  chromaG: number;
  /** Maximum Euclidean distance in rg-chromaticity space */
  chromaTolerance: number;
  /** Optional target CIE-LAB opponent a* for illumination-invariant chroma matching */
  labA?: number;
  /** Optional target CIE-LAB opponent b* for illumination-invariant chroma matching */
  labB?: number;
  /** Optional allowed angular deviation (deg) in CIE-LAB (a*, b*) chroma plane */
  labHueToleranceDeg?: number;
}

export type ColorPresetId = 'neon-green' | 'hi-vis-orange' | 'bright-red' | 'bright-yellow';

/**
 * Tracking strategy:
 * - 'hybrid' (default): Combines illumination-invariant LAB/HSV color matching with
 *   3-frame temporal difference + running EMA background subtraction + spatial persistence
 *   suppression. Ignores stationary neon distractors (EXIT signs, shirts) and wiggling hand
 *   pivots, seamlessly tracking dark-netted motion-blurred spinning balls while preserving
 *   instant static color lock during calibration.
 * - 'motion': Universal color-agnostic motion-first tracker.
 * - 'color': Illumination-invariant LAB/HSV + chromaticity tracker with background motion boost.
 */
export type TrackingMode = 'motion' | 'hybrid' | 'color';

export interface TrackerMaskStats {
  width: number;
  height: number;
  colorPixels: number;
  motionPixels: number;
  activeBranch: 'motion' | 'color' | 'hybrid-color-motion' | 'none';
  backgroundReady: boolean;
}

// Precomputed sRGB -> linear LUT (zero Math.pow in hot pixel loops)
const SRGB_TO_LINEAR = new Float32Array(256);
for (let i = 0; i < 256; i++) {
  const c = i / 255;
  SRGB_TO_LINEAR[i] = c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Fast approximate sRGB [0..255] -> CIE-LAB (D65) conversion using precomputed LUT.
 */
export function rgbToLab(r: number, g: number, b: number): LabColor {
  const rl = SRGB_TO_LINEAR[r & 255];
  const gl = SRGB_TO_LINEAR[g & 255];
  const bl = SRGB_TO_LINEAR[b & 255];

  const x = (0.4124564 * rl + 0.3575761 * gl + 0.1804375 * bl) / 0.95047;
  const y = 0.2126729 * rl + 0.7151522 * gl + 0.072175 * bl;
  const z = (0.0193339 * rl + 0.119192 * gl + 0.9503041 * bl) / 1.08883;

  const eps = 0.008856;
  const kappa = 7.787;
  const fx = x > eps ? Math.cbrt(x) : kappa * x + 16 / 116;
  const fy = y > eps ? Math.cbrt(y) : kappa * y + 16 / 116;
  const fz = z > eps ? Math.cbrt(z) : kappa * z + 16 / 116;

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz),
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [184, 255, 44];
  const n = parseInt(clean, 16);
  if (!Number.isFinite(n)) return [184, 255, 44];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function makePresetLab(hex: string): { labA: number; labB: number } {
  const [r, g, b] = hexToRgb(hex);
  const lab = rgbToLab(r, g, b);
  return { labA: lab.a, labB: lab.b };
}

export const COLOR_PRESETS: Record<ColorPresetId, ColorTarget> = {
  'neon-green': {
    id: 'neon-green',
    name: 'Neon Tennis Green',
    swatchHex: '#b8ff2c',
    hueDeg: 82,
    hueToleranceDeg: 26,
    satMin: 0.35,
    satMax: 1.0,
    valMin: 0.32,
    valMax: 1.0,
    chromaR: 0.38,
    chromaG: 0.53,
    chromaTolerance: 0.22,
    ...makePresetLab('#b8ff2c'),
    labHueToleranceDeg: 28,
  },
  'hi-vis-orange': {
    id: 'hi-vis-orange',
    name: 'High-Vis Orange',
    swatchHex: '#ff6a00',
    hueDeg: 24,
    hueToleranceDeg: 18,
    satMin: 0.48,
    satMax: 1.0,
    valMin: 0.38,
    valMax: 1.0,
    chromaR: 0.68,
    chromaG: 0.28,
    chromaTolerance: 0.2,
    ...makePresetLab('#ff6a00'),
    labHueToleranceDeg: 22,
  },
  'bright-red': {
    id: 'bright-red',
    name: 'Bright Red',
    swatchHex: '#f22626',
    hueDeg: 2,
    hueToleranceDeg: 16,
    satMin: 0.48,
    satMax: 1.0,
    valMin: 0.32,
    valMax: 1.0,
    chromaR: 0.72,
    chromaG: 0.14,
    chromaTolerance: 0.2,
    ...makePresetLab('#f22626'),
    labHueToleranceDeg: 22,
  },
  'bright-yellow': {
    id: 'bright-yellow',
    name: 'Bright Yellow',
    swatchHex: '#ffe600',
    hueDeg: 54,
    hueToleranceDeg: 16,
    satMin: 0.45,
    satMax: 1.0,
    valMin: 0.42,
    valMax: 1.0,
    chromaR: 0.49,
    chromaG: 0.45,
    chromaTolerance: 0.18,
    ...makePresetLab('#ffe600'),
    labHueToleranceDeg: 20,
  },
};

export interface BallTrackerConfig {
  /** Processing grid width (default 320 for <1.5ms/frame) */
  gridWidth?: number;
  /** Processing grid height (default 240) */
  gridHeight?: number;
  /** Initial color target */
  target?: ColorTarget;
  /** Tracking mode: 'hybrid' (default), 'motion', or 'color' */
  trackingMode?: TrackingMode;
  /** Minimum raw foreground pixels in processing grid to accept as a ball */
  minBlobPixels?: number;
  /** Maximum fraction of frame area a single ball blob can occupy */
  maxBlobAreaRatio?: number;
  /**
   * Morphological closing radius in processing-grid pixels (default 2).
   * Bridges dark netting/mesh lines up to 2*radius pixels wide across a netted ball
   * into one unified circular disk without bloating thin lanyards.
   */
  morphCloseRadius?: number;
  /** 3-frame temporal difference threshold [0..255] for motion detection (default 24) */
  motionDiffThreshold?: number;
  /** Background subtraction threshold [0..255] for static distractor rejection (default 20) */
  bgDiffThreshold?: number;
  /** Alpha-beta position gain (high values preserve phase with minimal lag) */
  alpha?: number;
  /** Alpha-beta velocity gain */
  beta?: number;
  /** Number of consecutive missed frames to coast before entering 'lost' */
  maxOcclusionFrames?: number;
  /** ROI search half-size multiplier relative to last detected ball radius */
  roiRadiusMultiplier?: number;
  /** Minimum ROI search half-size in processing grid pixels */
  minRoiHalfSizePx?: number;
  /** Minimum candidate confidence to accept a detection */
  minConfidence?: number;
}

export type TrackingState = 'locked' | 'coasting' | 'lost';

export interface NormalizedBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface TrackFrameResult {
  /** Tracking point adhering to shared/contracts.ts */
  point: RawTrackingPoint;
  /** Whether a real blob was detected in this frame (false during coasting/lost) */
  detected: boolean;
  /** Current tracker state */
  state: TrackingState;
  /** True if the detection came from the motion-gated ROI without needing full-frame fallback */
  usedRoi: boolean;
  /** Normalized ROI box inspected on this frame, if any */
  roiBox?: NormalizedBox;
  /** Unfiltered sub-pixel centroid in normalized coordinates when detected */
  rawCentroid?: { nx: number; ny: number };
  /** Number of raw foreground pixels in the winning ball core */
  blobPixelCount: number;
  /** Shape circularity score in [0, 1] */
  circularity: number;
  /** Wall-clock processing time for this frame in milliseconds */
  processingTimeMs: number;
  /** Which sensing branch produced this detection */
  detectionBranch?: 'motion' | 'color' | 'hybrid-color-motion' | 'none';
}

interface BlobCandidate {
  cx: number;
  cy: number;
  radiusPx: number;
  rawPixelCount: number;
  closedPixelCount: number;
  circularity: number;
  colorScore: number;
  motionRatio: number;
  avgPersistence: number;
  avgEnergy: number;
  confidence: number;
  score: number;
  branch: 'motion' | 'color' | 'hybrid-color-motion';
}

/**
 * Convert 8-bit RGB [0..255] to HSV (h in [0,360), s in [0,1], v in [0,1]).
 */
export function rgbToHsv(r: number, g: number, b: number): HSVColor {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = rn > gn ? (rn > bn ? rn : bn) : gn > bn ? gn : bn;
  const min = rn < gn ? (rn < bn ? rn : bn) : gn < bn ? gn : bn;
  const d = max - min;

  let h = 0;
  if (d > 1e-6) {
    if (max === rn) {
      h = 60 * (((gn - bn) / d) % 6);
    } else if (max === gn) {
      h = 60 * ((bn - rn) / d + 2);
    } else {
      h = 60 * ((rn - gn) / d + 4);
    }
    if (h < 0) h += 360;
  }

  const s = max > 1e-6 ? d / max : 0;
  return { h, s, v: max };
}

/**
 * Shortest angular distance between two hues in degrees, returning [0, 180].
 */
export function hueDistanceDeg(h1: number, h2: number): number {
  let diff = Math.abs(h1 - h2) % 360;
  if (diff > 180) diff = 360 - diff;
  return diff;
}

/**
 * Compute illumination-invariant rg-chromaticity from 8-bit RGB.
 */
export function rgbToChromaticity(r: number, g: number, b: number): { r: number; g: number } {
  const sum = r + g + b;
  if (sum <= 0) return { r: 1 / 3, g: 1 / 3 };
  return { r: r / sum, g: g / sum };
}

/**
 * Convert 8-bit RGB to hex string (e.g. "#b8ff2c").
 */
export function rgbToHex(r: number, g: number, b: number): string {
  const clampByte = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    clampByte(r).toString(16).padStart(2, '0') +
    clampByte(g).toString(16).padStart(2, '0') +
    clampByte(b).toString(16).padStart(2, '0')
  );
}

/**
 * One-click color calibration: samples a local patch around normalized (nx, ny)
 * and builds an illumination-tolerant HSV + rg-chromaticity + CIE-LAB ColorTarget.
 */
export function calibrateColorFromFrame(
  frame: RGBAFrame,
  nx: number,
  ny: number,
  options?: {
    patchRadiusPx?: number;
    name?: string;
    hueToleranceFloorDeg?: number;
  },
): ColorTarget {
  const patchRadius = Math.max(2, options?.patchRadiusPx ?? 5);
  const cx = Math.max(0, Math.min(frame.width - 1, Math.round(nx * (frame.width - 1))));
  const cy = Math.max(0, Math.min(frame.height - 1, Math.round(ny * (frame.height - 1))));

  interface SamplePx {
    r: number;
    g: number;
    b: number;
    h: number;
    s: number;
    v: number;
    cr: number;
    cg: number;
    labA: number;
    labB: number;
    vividness: number;
  }

  const allSamples: SamplePx[] = [];
  const x0 = Math.max(0, cx - patchRadius);
  const x1 = Math.min(frame.width - 1, cx + patchRadius);
  const y0 = Math.max(0, cy - patchRadius);
  const y1 = Math.min(frame.height - 1, cy + patchRadius);

  for (let y = y0; y <= y1; y++) {
    const rowOffset = y * frame.width;
    for (let x = x0; x <= x1; x++) {
      const idx = (rowOffset + x) * 4;
      const r = frame.data[idx];
      const g = frame.data[idx + 1];
      const b = frame.data[idx + 2];
      const hsv = rgbToHsv(r, g, b);
      const chroma = rgbToChromaticity(r, g, b);
      const lab = rgbToLab(r, g, b);
      allSamples.push({
        r,
        g,
        b,
        h: hsv.h,
        s: hsv.s,
        v: hsv.v,
        cr: chroma.r,
        cg: chroma.g,
        labA: lab.a,
        labB: lab.b,
        vividness: hsv.s * hsv.v,
      });
    }
  }

  const vividSamples = allSamples.filter((p) => p.s >= 0.25 && p.v >= 0.25);
  let active = vividSamples.length >= 4 ? vividSamples : allSamples;
  if (active.length >= 8) {
    active = active
      .slice()
      .sort((a, b) => b.vividness - a.vividness)
      .slice(0, Math.max(4, Math.ceil(active.length * 0.65)));
  }

  let sinSum = 0;
  let cosSum = 0;
  let weightSum = 0;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let chromaRSum = 0;
  let chromaGSum = 0;
  let labASum = 0;
  let labBSum = 0;

  const sats: number[] = [];
  const vals: number[] = [];

  for (let i = 0; i < active.length; i++) {
    const p = active[i];
    const rad = (p.h * Math.PI) / 180;
    const w = 0.25 + p.vividness;
    sinSum += Math.sin(rad) * w;
    cosSum += Math.cos(rad) * w;
    weightSum += w;

    rSum += p.r;
    gSum += p.g;
    bSum += p.b;
    chromaRSum += p.cr;
    chromaGSum += p.cg;
    labASum += p.labA;
    labBSum += p.labB;
    sats.push(p.s);
    vals.push(p.v);
  }

  const count = Math.max(1, active.length);
  let meanHue =
    (Math.atan2(sinSum / Math.max(weightSum, 1e-6), cosSum / Math.max(weightSum, 1e-6)) * 180) /
    Math.PI;
  if (meanHue < 0) meanHue += 360;

  let hueDevSum = 0;
  const meanChromaR = chromaRSum / count;
  const meanChromaG = chromaGSum / count;
  const meanLabA = labASum / count;
  const meanLabB = labBSum / count;
  let chromaDevSum = 0;

  for (let i = 0; i < active.length; i++) {
    hueDevSum += hueDistanceDeg(active[i].h, meanHue);
    chromaDevSum += Math.hypot(active[i].cr - meanChromaR, active[i].cg - meanChromaG);
  }

  const meanHueDev = hueDevSum / count;
  const meanChromaDev = chromaDevSum / count;

  sats.sort((a, b) => a - b);
  vals.sort((a, b) => a - b);
  const medianSat = sats[Math.floor(sats.length / 2)];
  const medianVal = vals[Math.floor(vals.length / 2)];
  const p10Sat = sats[Math.floor(sats.length * 0.1)];
  const p10Val = vals[Math.floor(vals.length * 0.1)];

  const hueFloor = options?.hueToleranceFloorDeg ?? 18;
  const hueToleranceDeg = Math.min(34, Math.max(hueFloor, meanHueDev * 2.5 + 14));
  const satMin = Math.max(0.18, Math.min(p10Sat * 0.65, medianSat - 0.28));
  const valMin = Math.max(0.18, Math.min(p10Val * 0.6, medianVal - 0.3));
  const chromaTolerance = Math.min(0.26, Math.max(0.16, meanChromaDev * 2.5 + 0.14));

  return {
    id: 'custom-calibrated',
    name: options?.name ?? 'Calibrated Target',
    swatchHex: rgbToHex(rSum / count, gSum / count, bSum / count),
    hueDeg: meanHue,
    hueToleranceDeg,
    satMin,
    satMax: 1.0,
    valMin,
    valMax: 1.0,
    chromaR: meanChromaR,
    chromaG: meanChromaG,
    chromaTolerance,
    labA: meanLabA,
    labB: meanLabB,
    labHueToleranceDeg: Math.min(36, Math.max(22, hueToleranceDeg + 4)),
  };
}

/**
 * High-speed deterministic hybrid ball tracker combining:
 * - Illumination-invariant CIE-LAB opponent chroma + HSV + rg-chromaticity color matching
 * - 3-frame temporal difference (min(|I_t - I_{t-1}|, |I_t - I_{t-2}|)) + running EMA background subtraction
 * - Spatial-temporal persistence suppression to ignore wiggling hand pivots while locking onto sweeping balls
 * - Tight-bbox separable morphological closing + 2-pass distance-transform inscribed-core extraction
 * - Motion-gated ROI tracking + curved circular-velocity coasting across low-contrast crossings
 * - Diagnostic mask overlay helper for venue lighting calibration
 */
export class BallTracker {
  private readonly gridW: number;
  private readonly gridH: number;
  private readonly minBlobPixels: number;
  private readonly maxBlobAreaRatio: number;
  private readonly morphCloseRadius: number;
  private readonly motionDiffThreshold: number;
  private readonly bgDiffThreshold: number;
  private readonly alpha: number;
  private readonly beta: number;
  private readonly maxOcclusionFrames: number;
  private readonly roiRadiusMultiplier: number;
  private readonly minRoiHalfSizePx: number;
  private readonly minConfidence: number;

  private target: ColorTarget;
  private targetLabA = 0;
  private targetLabB = 0;
  private targetLabChroma = 0;
  private targetLabAngleDeg = 0;
  private targetLabHueTolDeg = 26;
  private trackingMode: TrackingMode;

  // Preallocated zero-GC scratch buffers on processing grid (compact 2-channel luma + opponent chroma for <1ms/frame)
  private readonly prev1L: Uint8Array;
  private readonly prev1C: Uint8Array;
  private readonly prev2L: Uint8Array;
  private readonly prev2C: Uint8Array;
  // Fixed-point EMA background (value = byte << 8 in [0..65280])
  private readonly bgL: Uint16Array;
  private readonly bgC: Uint16Array;
  private readonly triDiffBuf: Uint8Array;
  private readonly bgDiffBuf: Uint8Array;
  // Spatial persistence counter [0..255]: high at continuously wiggling hand pivot, near-zero along sweeping ball orbit
  private readonly persistence: Uint8Array;

  private readonly mask: Uint8Array;
  private readonly motionMask: Uint8Array;
  private readonly morphTmpA: Uint8Array;
  private readonly morphTmpB: Uint8Array;
  private readonly closedMask: Uint8Array;
  private readonly weights: Uint8Array;
  private readonly motionWeights: Uint8Array;
  private readonly visited: Uint8Array;
  private readonly queue: Int32Array;
  private readonly compPixels: Int32Array;
  private readonly compMark: Uint32Array;
  private readonly distMap: Uint16Array;
  private compEpoch = 1;

  // Diagnostic overlay buffer (lazily allocated only if requested)
  private overlayRgba: Uint8ClampedArray | null = null;
  private lastColorPixels = 0;
  private lastMotionPixels = 0;
  private lastActiveBranch: 'motion' | 'color' | 'hybrid-color-motion' | 'none' = 'none';

  // Temporal history & kinematic state
  private frameCount = 0;
  private framesSinceCalibrate = 1000;
  private state: TrackingState = 'lost';
  private hasVelocity = false;
  private filtX = 0;
  private filtY = 0;
  private velX = 0;
  private velY = 0;
  private omegaEst = 0;
  private lastRadiusPx = 10;
  private lastTimestampSec: number | null = null;
  private missedFrames = 0;
  private lastRoiBounds: { x0: number; y0: number; x1: number; y1: number } | null = null;

  constructor(config: BallTrackerConfig = {}) {
    this.gridW = Math.max(64, Math.round(config.gridWidth ?? 320));
    this.gridH = Math.max(48, Math.round(config.gridHeight ?? 240));
    this.target = { ...(config.target ?? COLOR_PRESETS['neon-green']) };
    this.trackingMode = config.trackingMode ?? 'hybrid';
    this.minBlobPixels = config.minBlobPixels ?? 12;
    this.maxBlobAreaRatio = config.maxBlobAreaRatio ?? 0.22;
    this.morphCloseRadius = Math.max(0, Math.min(3, Math.round(config.morphCloseRadius ?? 2)));
    this.motionDiffThreshold = config.motionDiffThreshold ?? 20;
    this.bgDiffThreshold = config.bgDiffThreshold ?? 16;
    this.alpha = config.alpha ?? 0.82;
    this.beta = config.beta ?? 0.34;
    this.maxOcclusionFrames = config.maxOcclusionFrames ?? 8;
    this.roiRadiusMultiplier = config.roiRadiusMultiplier ?? 4.2;
    this.minRoiHalfSizePx = config.minRoiHalfSizePx ?? 36;
    this.minConfidence = config.minConfidence ?? 0.3;

    this.syncTargetLabCache();

    const totalPixels = this.gridW * this.gridH;
    this.prev1L = new Uint8Array(totalPixels);
    this.prev1C = new Uint8Array(totalPixels);
    this.prev2L = new Uint8Array(totalPixels);
    this.prev2C = new Uint8Array(totalPixels);
    this.bgL = new Uint16Array(totalPixels);
    this.bgC = new Uint16Array(totalPixels);
    this.triDiffBuf = new Uint8Array(totalPixels);
    this.bgDiffBuf = new Uint8Array(totalPixels);
    this.persistence = new Uint8Array(totalPixels);

    this.mask = new Uint8Array(totalPixels);
    this.motionMask = new Uint8Array(totalPixels);
    this.morphTmpA = new Uint8Array(totalPixels);
    this.morphTmpB = new Uint8Array(totalPixels);
    this.closedMask = new Uint8Array(totalPixels);
    this.weights = new Uint8Array(totalPixels);
    this.motionWeights = new Uint8Array(totalPixels);
    this.visited = new Uint8Array(totalPixels);
    this.queue = new Int32Array(totalPixels);
    this.compPixels = new Int32Array(totalPixels);
    this.compMark = new Uint32Array(totalPixels);
    this.distMap = new Uint16Array(totalPixels);
  }

  private syncTargetLabCache(): void {
    if (this.target.labA !== undefined && this.target.labB !== undefined) {
      this.targetLabA = this.target.labA;
      this.targetLabB = this.target.labB;
    } else {
      const derived = makePresetLab(this.target.swatchHex);
      this.targetLabA = derived.labA;
      this.targetLabB = derived.labB;
    }
    this.targetLabChroma = Math.hypot(this.targetLabA, this.targetLabB);
    let ang = (Math.atan2(this.targetLabB, this.targetLabA) * 180) / Math.PI;
    if (ang < 0) ang += 360;
    this.targetLabAngleDeg = ang;
    this.targetLabHueTolDeg =
      this.target.labHueToleranceDeg ?? Math.max(22, this.target.hueToleranceDeg + 4);
  }

  public getTrackingMode(): TrackingMode {
    return this.trackingMode;
  }

  public setTrackingMode(mode: TrackingMode): void {
    this.trackingMode = mode;
  }

  public getColorTarget(): ColorTarget {
    return { ...this.target };
  }

  public setColorTarget(target: ColorTarget): void {
    this.target = { ...target };
    this.syncTargetLabCache();
    this.framesSinceCalibrate = 0;
  }

  public setPreset(presetId: ColorPresetId): ColorTarget {
    this.target = { ...COLOR_PRESETS[presetId] };
    this.syncTargetLabCache();
    this.framesSinceCalibrate = 0;
    return this.getColorTarget();
  }

  public calibrateAt(frame: RGBAFrame, nx: number, ny: number): ColorTarget {
    const calibrated = calibrateColorFromFrame(frame, nx, ny);
    this.target = calibrated;
    this.syncTargetLabCache();
    this.framesSinceCalibrate = 0;
    this.reset();
    return this.getColorTarget();
  }

  public reset(clearBackground = false): void {
    this.state = 'lost';
    this.hasVelocity = false;
    this.filtX = 0;
    this.filtY = 0;
    this.velX = 0;
    this.velY = 0;
    this.omegaEst = 0;
    this.lastRadiusPx = 10;
    this.lastTimestampSec = null;
    this.missedFrames = 0;
    this.lastRoiBounds = null;
    if (clearBackground) {
      this.frameCount = 0;
      this.persistence.fill(0);
    }
  }

  public resetBackground(): void {
    this.frameCount = 0;
    this.persistence.fill(0);
  }

  public getLastMaskStats(): TrackerMaskStats {
    return {
      width: this.gridW,
      height: this.gridH,
      colorPixels: this.lastColorPixels,
      motionPixels: this.lastMotionPixels,
      activeBranch: this.lastActiveBranch,
      backgroundReady: this.frameCount >= 3,
    };
  }

  /**
   * Diagnostic vision mask helper returning a gridW x gridH RGBA buffer visualizing:
   * - Cyan: color-matched pixels
   * - Amber: 3-frame temporal + background-subtracted motion pixels
   * - Emerald: pixels matching BOTH color and motion
   */
  public getLastMaskOverlay(): Uint8ClampedArray | null {
    if (this.frameCount === 0) return null;
    const total = this.gridW * this.gridH;
    if (!this.overlayRgba) {
      this.overlayRgba = new Uint8ClampedArray(total * 4);
    }
    const out = this.overlayRgba;
    const cMask = this.mask;
    const mMask = this.motionMask;

    for (let i = 0; i < total; i++) {
      const p = i << 2;
      const isColor = cMask[i] === 1;
      const isMotion = mMask[i] === 1;
      if (isColor && isMotion) {
        out[p] = 16;
        out[p + 1] = 220;
        out[p + 2] = 140;
        out[p + 3] = 210;
      } else if (isMotion) {
        out[p] = 251;
        out[p + 1] = 176;
        out[p + 2] = 36;
        out[p + 3] = 185;
      } else if (isColor) {
        out[p] = 34;
        out[p + 1] = 211;
        out[p + 2] = 238;
        out[p + 3] = 165;
      } else {
        out[p] = 0;
        out[p + 1] = 0;
        out[p + 2] = 0;
        out[p + 3] = 0;
      }
    }
    return out;
  }

  /**
   * Downsample input RGBA frame onto fixed gridW x gridH RGB planes, update
   * 3-frame temporal difference, fixed-point EMA background, and spatial persistence map.
   */
  private ingestFrameAndMotion(frame: RGBAFrame): {
    motionCount: number;
    mMinX: number;
    mMaxX: number;
    mMinY: number;
    mMaxY: number;
  } {
    const srcW = frame.width;
    const srcH = frame.height;
    const data = frame.data;
    const gridW = this.gridW;
    const gridH = this.gridH;
    const scaleX = srcW / gridW;
    const scaleY = srcH / gridH;

    const prev1L = this.prev1L;
    const prev1C = this.prev1C;
    const prev2L = this.prev2L;
    const prev2C = this.prev2C;
    const bgL = this.bgL;
    const bgC = this.bgC;
    const triDiffBuf = this.triDiffBuf;
    const bgDiffBuf = this.bgDiffBuf;
    const persistence = this.persistence;
    const motionMask = this.motionMask;
    const motionWeights = this.motionWeights;

    const isFirst = this.frameCount === 0;
    const hasTwoPrev = this.frameCount >= 2;
    const roi = this.state === 'locked' ? this.lastRoiBounds : null;
    const mThresh = this.motionDiffThreshold;
    const bgThresh = this.bgDiffThreshold;
    const exactMatch = srcW === gridW && srcH === gridH;
    const bgRowParity = this.frameCount & 1;

    let motionCount = 0;
    let mMinX = gridW;
    let mMaxX = -1;
    let mMinY = gridH;
    let mMaxY = -1;

    for (let gy = 0; gy < gridH; gy++) {
      const sy = exactMatch ? gy : Math.min(srcH - 1, (gy * scaleY) | 0);
      const srcRowBase = sy * srcW;
      const gridRowBase = gy * gridW;
      const inRoiY = roi !== null && gy >= roi.y0 && gy <= roi.y1;
      const updateBgThisRow = (gy & 1) === bgRowParity;

      for (let gx = 0; gx < gridW; gx++) {
        const idx = gridRowBase + gx;
        const sIdx = exactMatch ? idx << 2 : (srcRowBase + ((gx * scaleX) | 0)) << 2;
        const r = data[sIdx];
        const g = data[sIdx + 1];
        const b = data[sIdx + 2];

        // Compact perceptual luminance + red-blue opponent chroma (catches both dark balls & equiluminant color motion)
        const lum = (r + (g << 1) + b) >> 2;
        const chr = ((r - b) >> 1) + 128;

        const p1l = prev1L[idx];
        const p1c = prev1C[idx];

        if (isFirst) {
          bgL[idx] = lum << 8;
          bgC[idx] = chr << 8;
          prev1L[idx] = lum;
          prev1C[idx] = chr;
          prev2L[idx] = lum;
          prev2C[idx] = chr;
          triDiffBuf[idx] = 0;
          bgDiffBuf[idx] = 0;
          persistence[idx] = 0;
          motionMask[idx] = 0;
        } else {
          const dl1 = lum > p1l ? lum - p1l : p1l - lum;
          const dc1 = chr > p1c ? chr - p1c : p1c - chr;
          const d1 = dl1 > dc1 ? dl1 : dc1;

          let td = 0;
          if (hasTwoPrev && d1 >= 12) {
            const p2l = prev2L[idx];
            const p2c = prev2C[idx];
            const dl2 = lum > p2l ? lum - p2l : p2l - lum;
            const dc2 = chr > p2c ? chr - p2c : p2c - chr;
            const d2 = dl2 > dc2 ? dl2 : dc2;
            td = d1 < d2 ? d1 : d2;
          }
          triDiffBuf[idx] = td;

          let pers = persistence[idx];
          if (td >= 16) {
            pers = pers + 12 > 255 ? 255 : pers + 12;
            persistence[idx] = pers;
          } else if (pers > 0) {
            pers = pers > 2 ? pers - 2 : 0;
            persistence[idx] = pers;
          }

          const bl = bgL[idx] >> 8;
          const bc = bgC[idx] >> 8;
          const bdl = lum > bl ? lum - bl : bl - lum;
          const bdc = chr > bc ? chr - bc : bc - chr;
          const bgD = bdl > bdc ? bdl : bdc;
          bgDiffBuf[idx] = bgD;

          // Populate motion foreground mask with strict 3-frame temporal diff + EMA background gate
          // (isolates fast-moving ball from shifting body/jacket & stationary EXIT sign!)
          if (hasTwoPrev && td >= mThresh && bgD >= bgThresh && pers < 72) {
            const maxCh = r > g ? (r > b ? r : b) : g > b ? g : b;
            const minCh = r < g ? (r < b ? r : b) : g < b ? g : b;
            const isClippedScreen = lum > 235 && maxCh - minCh < 54;

            if (!isClippedScreen) {
              motionMask[idx] = 1;
              const noveltyScale = pers < 24 ? 1.0 : (72 - pers) / 48;
              const rawEnergy = td * 2 + bgD;
              const w = Math.round((rawEnergy > 255 ? 255 : rawEnergy) * noveltyScale);
              motionWeights[idx] = w > 1 ? w : 1;
              motionCount++;
              if (gx < mMinX) mMinX = gx;
              if (gx > mMaxX) mMaxX = gx;
              if (gy < mMinY) mMinY = gy;
              if (gy > mMaxY) mMaxY = gy;
            } else {
              motionMask[idx] = 0;
            }
          } else {
            motionMask[idx] = 0;
          }

          if (updateBgThisRow) {
            const inRoi = inRoiY && roi !== null && gx >= roi.x0 && gx <= roi.x1;
            const shift = inRoi ? 7 : this.frameCount < 30 ? 2 : 4;
            bgL[idx] = (bgL[idx] + (((lum << 8) - bgL[idx]) >> shift)) & 0xffff;
            bgC[idx] = (bgC[idx] + (((chr << 8) - bgC[idx]) >> shift)) & 0xffff;
          }

          prev2L[idx] = p1l;
          prev2C[idx] = p1c;
          prev1L[idx] = lum;
          prev1C[idx] = chr;
        }
      }
    }

    this.frameCount++;
    this.framesSinceCalibrate++;
    return { motionCount, mMinX, mMaxX, mMinY, mMaxY };
  }

  public processFrame(frame: RGBAFrame, timestampSec: number): TrackFrameResult {
    const tStart = performance.now();

    const rawDt =
      this.lastTimestampSec !== null ? timestampSec - this.lastTimestampSec : 1 / 60;
    const dt = rawDt > 1e-4 && rawDt < 0.5 ? rawDt : 1 / 60;
    this.lastTimestampSec = timestampSec;

    // Step 0: Ingest downsampled frame + 3-frame temporal & EMA background + persistence map
    const motionStats = this.ingestFrameAndMotion(frame);
    this.lastColorPixels = 0;
    this.lastMotionPixels = motionStats.motionCount;

    // Step 1: Curved circular-velocity prediction in processing grid pixels
    let predX = this.gridW * 0.5;
    let predY = this.gridH * 0.5;
    let predVx = this.velX;
    let predVy = this.velY;
    let hasPrediction = false;

    if (this.state !== 'lost') {
      if (this.hasVelocity && Math.abs(this.omegaEst) > 0.4) {
        const dTheta = Math.max(-0.95, Math.min(0.95, this.omegaEst * dt));
        const c = Math.cos(dTheta);
        const s = Math.sin(dTheta);
        predVx = this.velX * c - this.velY * s;
        predVy = this.velX * s + this.velY * c;
      }
      predX = Math.max(0, Math.min(this.gridW - 1, this.filtX + predVx * dt));
      predY = Math.max(0, Math.min(this.gridH - 1, this.filtY + predVy * dt));
      hasPrediction = true;
    }

    let roiBox: NormalizedBox | undefined;
    let roiX0 = 0;
    let roiY0 = 0;
    let roiX1 = this.gridW - 1;
    let roiY1 = this.gridH - 1;

    if (hasPrediction) {
      const speedPx = Math.hypot(predVx, predVy);
      const expansion = 1 + this.missedFrames * 0.4;
      const halfSize = Math.min(
        Math.max(this.gridW, this.gridH) * 0.45,
        Math.max(
          this.minRoiHalfSizePx,
          this.lastRadiusPx * this.roiRadiusMultiplier + speedPx * dt * 1.9,
        ) * expansion,
      );

      roiX0 = Math.max(0, Math.floor(predX - halfSize));
      roiY0 = Math.max(0, Math.floor(predY - halfSize));
      roiX1 = Math.min(this.gridW - 1, Math.ceil(predX + halfSize));
      roiY1 = Math.min(this.gridH - 1, Math.ceil(predY + halfSize));

      roiBox = {
        x: roiX0 / this.gridW,
        y: roiY0 / this.gridH,
        width: (roiX1 - roiX0 + 1) / this.gridW,
        height: (roiY1 - roiY0 + 1) / this.gridH,
      };
    }

    // Step 2: Motion candidate search (orbit-gated ROI first when locked for <1.5ms speed & edge-screen immunity!)
    let motionCand: BlobCandidate | null = null;
    let motionUsedRoi = false;
    if (
      this.trackingMode !== 'color' &&
      this.frameCount >= 3 &&
      motionStats.motionCount >= Math.max(this.minBlobPixels, 18)
    ) {
      const pad = this.morphCloseRadius + 1;
      const fullMx0 = Math.max(0, motionStats.mMinX - pad);
      const fullMy0 = Math.max(0, motionStats.mMinY - pad);
      const fullMx1 = Math.min(this.gridW - 1, motionStats.mMaxX + pad);
      const fullMy1 = Math.min(this.gridH - 1, motionStats.mMaxY + pad);

      // Orbit-gated ROI first once locked with established velocity
      if (hasPrediction && this.state === 'locked' && this.hasVelocity) {
        const rx0 = Math.max(fullMx0, roiX0);
        const ry0 = Math.max(fullMy0, roiY0);
        const rx1 = Math.min(fullMx1, roiX1);
        const ry1 = Math.min(fullMy1, roiY1);
        if (rx1 >= rx0 + 4 && ry1 >= ry0 + 4) {
          motionCand = this.extractBestCandidateFromMask(
            this.motionMask,
            this.motionWeights,
            rx0,
            ry0,
            rx1,
            ry1,
            predX,
            predY,
            true,
            'motion',
          );
          if (motionCand !== null) {
            motionUsedRoi = true;
          }
        }
      }

      // Full active-motion bbox fallback if orbit ROI missed or tracker not yet locked
      if (motionCand === null) {
        motionCand = this.extractBestCandidateFromMask(
          this.motionMask,
          this.motionWeights,
          fullMx0,
          fullMy0,
          fullMx1,
          fullMy1,
          predX,
          predY,
          hasPrediction,
          'motion',
        );
        if (motionCand && hasPrediction) {
          motionUsedRoi =
            motionCand.cx >= roiX0 &&
            motionCand.cx <= roiX1 &&
            motionCand.cy >= roiY0 &&
            motionCand.cy <= roiY1;
        }
      }
    }

    // Step 3: Color candidate search (ROI-first; skipped in hybrid mode if already locked on motion-only target)
    let colorCand: BlobCandidate | null = null;
    let colorUsedRoi = false;
    const skipRedundantFullColor =
      this.trackingMode === 'hybrid' &&
      motionCand !== null &&
      motionUsedRoi &&
      this.lastActiveBranch === 'motion' &&
      motionCand.confidence >= 0.5;

    if (this.trackingMode !== 'motion' && !skipRedundantFullColor) {
      if (hasPrediction) {
        colorCand = this.detectColorInRegion(frame, roiX0, roiY0, roiX1, roiY1, predX, predY, true);
        if (colorCand !== null) colorUsedRoi = true;
      }
      if (colorCand === null && !(this.trackingMode === 'hybrid' && motionCand !== null && motionCand.confidence >= 0.45)) {
        colorCand = this.detectColorInRegion(
          frame,
          0,
          0,
          this.gridW - 1,
          this.gridH - 1,
          predX,
          predY,
          hasPrediction,
        );
        colorUsedRoi = false;
      }
    }

    // Step 4: Fuse color & motion branches cleanly according to trackingMode
    let best: BlobCandidate | null = null;
    let usedRoi = false;

    if (this.trackingMode === 'color') {
      best = colorCand;
      usedRoi = colorUsedRoi;
    } else if (this.trackingMode === 'motion') {
      best = motionCand;
      usedRoi = motionUsedRoi;
    } else {
      // Hybrid mode:
      // 1. Moving color-matched blob always wins (highest certainty)
      if (colorCand && colorCand.branch === 'hybrid-color-motion') {
        best = colorCand;
        usedRoi = colorUsedRoi;
      } else if (
        // If we were locked onto a vivid color target that just disappeared (occlusion),
        // coast instead of snapping onto a colorless background-hole ghost!
        (this.lastActiveBranch === 'hybrid-color-motion' || this.lastActiveBranch === 'color') &&
        colorCand === null &&
        this.missedFrames < 2
      ) {
        best = null;
        usedRoi = false;
      } else if (motionCand && motionCand.confidence >= 0.42) {
        // 2. Strong compact low-persistence moving object beats static color distractors (e.g. EXIT sign)
        best = motionCand;
        usedRoi = motionUsedRoi;
      } else if (
        colorCand &&
        (this.frameCount < 12 || this.framesSinceCalibrate <= 90 || colorCand.motionRatio >= 0.12)
      ) {
        // 3. Static color fallback for single-frame tests or freshly calibrated stationary balls,
        //    while suppressing settled stationary background distractors (EXIT sign)
        best = colorCand;
        usedRoi = colorUsedRoi;
      } else {
        best = motionCand;
        usedRoi = motionUsedRoi;
      }
    }

    const normRadiusDenom = Math.min(this.gridW, this.gridH);

    // Step 5: Alpha-beta + angular-rate state update or curved occlusion coasting
    if (best !== null) {
      const wasLost = this.state === 'lost';
      const wasCoasting = this.state === 'coasting';
      const prevVx = this.velX;
      const prevVy = this.velY;

      if (wasLost) {
        this.filtX = best.cx;
        this.filtY = best.cy;
        this.velX = 0;
        this.velY = 0;
        this.omegaEst = 0;
        this.hasVelocity = false;
      } else if (!this.hasVelocity || wasCoasting) {
        const invDt = 1 / dt;
        const instantVx = (best.cx - this.filtX) * invDt;
        const instantVy = (best.cy - this.filtY) * invDt;
        this.velX = wasCoasting ? predVx * 0.35 + instantVx * 0.65 : instantVx;
        this.velY = wasCoasting ? predVy * 0.35 + instantVy * 0.65 : instantVy;
        this.filtX = best.cx;
        this.filtY = best.cy;
        this.hasVelocity = true;
      } else {
        const rx = best.cx - predX;
        const ry = best.cy - predY;
        const confGain = 0.6 + 0.4 * best.confidence;
        const effAlpha = Math.min(0.95, this.alpha * confGain);
        const effBeta = Math.min(0.65, this.beta * confGain);

        this.filtX = predX + effAlpha * rx;
        this.filtY = predY + effAlpha * ry;
        this.velX = predVx + (effBeta / dt) * rx;
        this.velY = predVy + (effBeta / dt) * ry;

        // Estimate circular angular speed omegaEst from velocity vector turn rate
        const prevSpeed = Math.hypot(prevVx, prevVy);
        const curSpeed = Math.hypot(this.velX, this.velY);
        if (prevSpeed > 35 && curSpeed > 35) {
          const cross = prevVx * this.velY - prevVy * this.velX;
          const dot = prevVx * this.velX + prevVy * this.velY;
          const dTheta = Math.atan2(cross, dot);
          if (Math.abs(dTheta) < 1.15) {
            const instOmega = Math.max(-22, Math.min(22, dTheta / dt));
            this.omegaEst = this.omegaEst * 0.78 + instOmega * 0.22;
          }
        }
      }

      this.lastRadiusPx = this.lastRadiusPx * 0.6 + best.radiusPx * 0.4;
      this.missedFrames = 0;
      this.state = 'locked';
      this.lastActiveBranch = best.branch;

      const pad = Math.ceil(this.lastRadiusPx * 2.2 + 8);
      this.lastRoiBounds = {
        x0: Math.max(0, Math.floor(this.filtX - pad)),
        y0: Math.max(0, Math.floor(this.filtY - pad)),
        x1: Math.min(this.gridW - 1, Math.ceil(this.filtX + pad)),
        y1: Math.min(this.gridH - 1, Math.ceil(this.filtY + pad)),
      };

      const nx = Math.max(0, Math.min(1, (this.filtX + 0.5) / this.gridW));
      const ny = Math.max(0, Math.min(1, (this.filtY + 0.5) / this.gridH));
      const rawNx = Math.max(0, Math.min(1, (best.cx + 0.5) / this.gridW));
      const rawNy = Math.max(0, Math.min(1, (best.cy + 0.5) / this.gridH));

      return {
        point: {
          t: timestampSec,
          nx,
          ny,
          radiusNorm: best.radiusPx / normRadiusDenom,
          confidence: best.confidence,
        },
        detected: true,
        state: 'locked',
        usedRoi,
        roiBox,
        rawCentroid: { nx: rawNx, ny: rawNy },
        blobPixelCount: best.rawPixelCount,
        circularity: best.circularity,
        processingTimeMs: performance.now() - tStart,
        detectionBranch: best.branch,
      };
    }

    // Occlusion / dark-jacket coasting along predicted circular arc
    this.missedFrames += 1;
    this.lastActiveBranch = 'none';

    if (this.state !== 'lost' && this.missedFrames <= this.maxOcclusionFrames) {
      this.filtX = predX;
      this.filtY = predY;
      this.velX = predVx * 0.94;
      this.velY = predVy * 0.94;
      this.state = 'coasting';

      const nx = Math.max(0, Math.min(1, (this.filtX + 0.5) / this.gridW));
      const ny = Math.max(0, Math.min(1, (this.filtY + 0.5) / this.gridH));
      const coastConfidence = Math.max(
        0.05,
        0.22 * (1 - this.missedFrames / (this.maxOcclusionFrames + 1)),
      );

      return {
        point: {
          t: timestampSec,
          nx,
          ny,
          radiusNorm: this.lastRadiusPx / normRadiusDenom,
          confidence: coastConfidence,
        },
        detected: false,
        state: 'coasting',
        usedRoi: false,
        roiBox,
        blobPixelCount: 0,
        circularity: 0,
        processingTimeMs: performance.now() - tStart,
        detectionBranch: 'none',
      };
    }

    this.state = 'lost';
    this.hasVelocity = false;
    this.velX = 0;
    this.velY = 0;
    this.omegaEst = 0;
    this.lastRoiBounds = null;

    return {
      point: {
        t: timestampSec,
        nx: 0.5,
        ny: 0.5,
        radiusNorm: 0,
        confidence: 0,
      },
      detected: false,
      state: 'lost',
      usedRoi: false,
      blobPixelCount: 0,
      circularity: 0,
      processingTimeMs: performance.now() - tStart,
      detectionBranch: 'none',
    };
  }

  /**
   * Separable morphological closing on `srcMask` strictly inside [x0..x1, y0..y1].
   */
  private applyMorphologicalClosing(
    srcMask: Uint8Array,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
  ): void {
    const gridW = this.gridW;
    const dst = this.closedMask;

    if (radius <= 0) {
      for (let gy = y0; gy <= y1; gy++) {
        const row = gy * gridW;
        for (let gx = x0; gx <= x1; gx++) {
          dst[row + gx] = srcMask[row + gx];
        }
      }
      return;
    }

    const tmpA = this.morphTmpA;
    const tmpB = this.morphTmpB;

    // 1. Horizontal dilation
    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * gridW;
      let run = 0;
      const initEnd = Math.min(x1, x0 + radius);
      for (let x = x0; x <= initEnd; x++) run += srcMask[row + x];

      for (let gx = x0; gx <= x1; gx++) {
        tmpA[row + gx] = run > 0 ? 1 : 0;
        const leave = gx - radius;
        if (leave >= x0) run -= srcMask[row + leave];
        const enter = gx + radius + 1;
        if (enter <= x1) run += srcMask[row + enter];
      }
    }

    // 2. Vertical dilation
    for (let gx = x0; gx <= x1; gx++) {
      let run = 0;
      const initEnd = Math.min(y1, y0 + radius);
      for (let y = y0; y <= initEnd; y++) run += tmpA[y * gridW + gx];

      for (let gy = y0; gy <= y1; gy++) {
        tmpB[gy * gridW + gx] = run > 0 ? 1 : 0;
        const leave = gy - radius;
        if (leave >= y0) run -= tmpA[leave * gridW + gx];
        const enter = gy + radius + 1;
        if (enter <= y1) run += tmpA[enter * gridW + gx];
      }
    }

    // 3. Horizontal erosion
    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * gridW;
      let zeroRun = 0;
      const initEnd = Math.min(x1, x0 + radius);
      for (let x = x0; x <= initEnd; x++) {
        if (tmpB[row + x] === 0) zeroRun++;
      }

      for (let gx = x0; gx <= x1; gx++) {
        tmpA[row + gx] = zeroRun === 0 ? 1 : 0;
        const leave = gx - radius;
        if (leave >= x0 && tmpB[row + leave] === 0) zeroRun--;
        const enter = gx + radius + 1;
        if (enter <= x1 && tmpB[row + enter] === 0) zeroRun++;
      }
    }

    // 4. Vertical erosion
    for (let gx = x0; gx <= x1; gx++) {
      let zeroRun = 0;
      const initEnd = Math.min(y1, y0 + radius);
      for (let y = y0; y <= initEnd; y++) {
        if (tmpA[y * gridW + gx] === 0) zeroRun++;
      }

      for (let gy = y0; gy <= y1; gy++) {
        const idx = gy * gridW + gx;
        dst[idx] = zeroRun === 0 || srcMask[idx] === 1 ? 1 : 0;
        const leave = gy - radius;
        if (leave >= y0 && tmpA[leave * gridW + gx] === 0) zeroRun--;
        const enter = gy + radius + 1;
        if (enter <= y1 && tmpA[enter * gridW + gx] === 0) zeroRun++;
      }
    }
  }

  /**
   * Extract compact circular core from a connected component via 2-pass Manhattan distance transform.
   */
  private extractCircularCore(
    srcMask: Uint8Array,
    srcWeights: Uint8Array,
    compCount: number,
    epoch: number,
    minX: number,
    maxX: number,
    minY: number,
    maxY: number,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    minInscribedDist: number,
  ): {
    cx: number;
    cy: number;
    radiusPx: number;
    rawPixelCount: number;
    closedPixelCount: number;
    circularity: number;
    colorScore: number;
    motionRatio: number;
    triMotionRatio: number;
    avgPersistence: number;
    avgEnergy: number;
  } | null {
    const gridW = this.gridW;
    const compMark = this.compMark;
    const distMap = this.distMap;
    const compPixels = this.compPixels;
    const triDiffBuf = this.triDiffBuf;
    const bgDiffBuf = this.bgDiffBuf;
    const persistence = this.persistence;

    const INF = 60000;

    // Pass 1 (top-left -> bottom-right)
    for (let y = minY; y <= maxY; y++) {
      const row = y * gridW;
      for (let x = minX; x <= maxX; x++) {
        const idx = row + x;
        if (compMark[idx] !== epoch) {
          distMap[idx] = 0;
          continue;
        }
        let d = INF;
        if (x === x0 || y === y0) {
          d = 1;
        } else {
          const left = x > minX ? distMap[idx - 1] : 0;
          const top = y > minY ? distMap[idx - gridW] : 0;
          d = (left < top ? left : top) + 1;
        }
        distMap[idx] = d;
      }
    }

    // Pass 2 (bottom-right -> top-left)
    let maxDist = 0;
    for (let y = maxY; y >= minY; y--) {
      const row = y * gridW;
      for (let x = maxX; x >= minX; x--) {
        const idx = row + x;
        if (compMark[idx] !== epoch) continue;
        let d = distMap[idx];
        if (x === x1 || y === y1) {
          if (d > 1) d = 1;
        } else {
          const right = (x < maxX ? distMap[idx + 1] : 0) + 1;
          const bottom = (y < maxY ? distMap[idx + gridW] : 0) + 1;
          const rb = right < bottom ? right : bottom;
          if (rb < d) d = rb;
        }
        distMap[idx] = d;
        if (d > maxDist) maxDist = d;
      }
    }

    if (maxDist < minInscribedDist) {
      return null;
    }

    // Robust inscribed-peak center
    const peakThresh = Math.max(1, maxDist - Math.max(1, Math.floor(maxDist * 0.15)));
    let peakXSum = 0;
    let peakYSum = 0;
    let peakCount = 0;
    for (let i = 0; i < compCount; i++) {
      const idx = compPixels[i];
      if (distMap[idx] >= peakThresh) {
        const py = (idx / gridW) | 0;
        const px = idx - py * gridW;
        peakXSum += px;
        peakYSum += py;
        peakCount++;
      }
    }
    const peakX = peakXSum / Math.max(1, peakCount);
    const peakY = peakYSum / Math.max(1, peakCount);

    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const rawAspect = Math.min(bw, bh) / Math.max(bw, bh);
    const needsCoreTrim = rawAspect < 0.78 || compCount > Math.PI * maxDist * maxDist * 1.6;
    const gateRadius = maxDist * 1.38 + 2.0;
    const gateRadiusSq = gateRadius * gateRadius;

    let coreClosedCount = 0;
    let coreRawCount = 0;
    let motionHitCount = 0;
    let triHitCount = 0;
    let persSum = 0;
    let energySum = 0;
    let weightSum = 0;
    let wxSum = 0;
    let wySum = 0;
    let cMinX = maxX;
    let cMaxX = minX;
    let cMinY = maxY;
    let cMaxY = minY;

    for (let i = 0; i < compCount; i++) {
      const idx = compPixels[i];
      const py = (idx / gridW) | 0;
      const px = idx - py * gridW;

      if (needsCoreTrim) {
        const dx = px - peakX;
        const dy = py - peakY;
        if (dx * dx + dy * dy > gateRadiusSq) continue;
      }

      coreClosedCount++;
      if (px < cMinX) cMinX = px;
      if (px > cMaxX) cMaxX = px;
      if (py < cMinY) cMinY = py;
      if (py > cMaxY) cMaxY = py;

      if (srcMask[idx] === 1) {
        const w = srcWeights[idx];
        coreRawCount++;
        weightSum += w;
        wxSum += px * w;
        wySum += py * w;
        persSum += persistence[idx];
        energySum += triDiffBuf[idx] + bgDiffBuf[idx];
        if (triDiffBuf[idx] >= this.motionDiffThreshold) {
          triHitCount++;
        }
        if (triDiffBuf[idx] >= 12 || bgDiffBuf[idx] >= this.bgDiffThreshold) {
          motionHitCount++;
        }
      }
    }

    if (coreRawCount < this.minBlobPixels || weightSum <= 0) {
      return null;
    }

    const cbw = cMaxX - cMinX + 1;
    const cbh = cMaxY - cMinY + 1;
    const aspect = Math.min(cbw, cbh) / Math.max(cbw, cbh);
    const fillRatio = coreClosedCount / (cbw * cbh);
    const fillCloseness = Math.max(0, 1 - Math.abs(fillRatio - Math.PI / 4) / 0.55);

    const eqRadius = Math.sqrt(coreClosedCount / Math.PI);
    const coreThicknessRatio = Math.min(1, maxDist / Math.max(1, eqRadius * 0.85));

    const coreRetention = coreClosedCount / Math.max(1, compCount);
    const retentionFloor = maxDist >= 4 ? 0.25 : 0.42;
    const retentionFactor = coreRetention >= retentionFloor ? 1.0 : coreRetention / retentionFloor;

    const circularity = Math.max(
      0,
      Math.min(1, (0.4 * aspect + 0.3 * fillCloseness + 0.3 * coreThicknessRatio) * retentionFactor),
    );

    if (circularity < 0.35) {
      return null;
    }

    return {
      cx: wxSum / weightSum,
      cy: wySum / weightSum,
      radiusPx: eqRadius,
      rawPixelCount: coreRawCount,
      closedPixelCount: coreClosedCount,
      circularity,
      colorScore: Math.min(1, weightSum / (coreRawCount * 255)),
      motionRatio: motionHitCount / Math.max(1, coreRawCount),
      triMotionRatio: triHitCount / Math.max(1, coreRawCount),
      avgPersistence: persSum / Math.max(1, coreRawCount),
      avgEnergy: energySum / Math.max(1, coreRawCount),
    };
  }

  /**
   * Run tight-bbox morphological closing + BFS + inscribed-core extraction.
   */
  private extractBestCandidateFromMask(
    srcMask: Uint8Array,
    srcWeights: Uint8Array,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    predX: number,
    predY: number,
    useProximityPrior: boolean,
    branch: 'motion' | 'color',
  ): BlobCandidate | null {
    const gridW = this.gridW;
    const gridH = this.gridH;
    const visited = this.visited;

    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * gridW;
      for (let gx = x0; gx <= x1; gx++) {
        visited[row + gx] = 0;
      }
    }

    this.applyMorphologicalClosing(srcMask, x0, y0, x1, y1, this.morphCloseRadius);

    const closedMask = this.closedMask;
    const queue = this.queue;
    const compPixels = this.compPixels;
    const compMark = this.compMark;
    const maxBlobPixels =
      branch === 'motion'
        ? gridW * gridH * Math.min(0.06, this.maxBlobAreaRatio)
        : gridW * gridH * this.maxBlobAreaRatio;
    const diagNorm = Math.hypot(gridW, gridH);
    const minInscribedDist = branch === 'motion' ? 3 : 2;
    const minRaw = branch === 'motion' ? Math.max(this.minBlobPixels, 18) : this.minBlobPixels;

    let bestCandidate: BlobCandidate | null = null;

    for (let gy = y0; gy <= y1; gy++) {
      const rowBase = gy * gridW;
      for (let gx = x0; gx <= x1; gx++) {
        const startIdx = rowBase + gx;
        if (closedMask[startIdx] === 0 || visited[startIdx] !== 0) continue;

        this.compEpoch = (this.compEpoch + 1) >>> 0;
        if (this.compEpoch === 0) {
          compMark.fill(0);
          this.compEpoch = 1;
        }
        const epoch = this.compEpoch;

        let head = 0;
        let tail = 0;
        queue[tail++] = startIdx;
        visited[startIdx] = 1;

        let compCount = 0;
        let rawCount = 0;
        let minX = gx;
        let maxX = gx;
        let minY = gy;
        let maxY = gy;

        while (head < tail) {
          const curIdx = queue[head++];
          const cy = (curIdx / gridW) | 0;
          const cx = curIdx - cy * gridW;

          compPixels[compCount++] = curIdx;
          compMark[curIdx] = epoch;
          if (srcMask[curIdx] === 1) rawCount++;

          if (cx < minX) minX = cx;
          if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy;
          if (cy > maxY) maxY = cy;

          if (cx > x0) {
            const nIdx = curIdx - 1;
            if (closedMask[nIdx] === 1 && visited[nIdx] === 0) {
              visited[nIdx] = 1;
              queue[tail++] = nIdx;
            }
          }
          if (cx < x1) {
            const nIdx = curIdx + 1;
            if (closedMask[nIdx] === 1 && visited[nIdx] === 0) {
              visited[nIdx] = 1;
              queue[tail++] = nIdx;
            }
          }
          if (cy > y0) {
            const nIdx = curIdx - gridW;
            if (closedMask[nIdx] === 1 && visited[nIdx] === 0) {
              visited[nIdx] = 1;
              queue[tail++] = nIdx;
            }
          }
          if (cy < y1) {
            const nIdx = curIdx + gridW;
            if (closedMask[nIdx] === 1 && visited[nIdx] === 0) {
              visited[nIdx] = 1;
              queue[tail++] = nIdx;
            }
          }
        }

        if (rawCount < minRaw || compCount > maxBlobPixels) {
          continue;
        }

        const core = this.extractCircularCore(
          srcMask,
          srcWeights,
          compCount,
          epoch,
          minX,
          maxX,
          minY,
          maxY,
          x0,
          y0,
          x1,
          y1,
          minInscribedDist,
        );
        if (!core) continue;

        // Motion-branch components must contain active 3-frame temporal motion (rejects slow lighting drift & parked objects)
        if (branch === 'motion' && core.triMotionRatio < 0.18) {
          continue;
        }

        const areaFactor = Math.min(1, Math.log2(core.closedPixelCount / this.minBlobPixels + 1) / 5);
        const confidence = Math.max(
          0,
          Math.min(1, 0.45 * core.circularity + 0.35 * core.colorScore + 0.2 * areaFactor),
        );

        if (confidence < this.minConfidence) continue;

        let proximityWeight = 1.0;
        if (useProximityPrior) {
          const distNorm = Math.hypot(core.cx - predX, core.cy - predY) / diagNorm;
          // Gentler decay in motion mode so fast spins (30-45px/frame) are never penalized relative to slower hand motion
          const decayRate = branch === 'motion' ? 2.2 : 5.0;
          proximityWeight = Math.exp(-distNorm * decayRate);
        }

        let extraWeight = 1.0;
        let effectiveBranch: 'motion' | 'color' | 'hybrid-color-motion' = branch;
        if (branch === 'color' && this.frameCount >= 3) {
          if (core.motionRatio >= 0.25) {
            extraWeight = 2.6 + core.motionRatio;
            effectiveBranch = 'hybrid-color-motion';
          } else {
            extraWeight = 0.32;
          }
        } else if (branch === 'motion') {
          // Strongly favor high-energy, low-persistence sweeping balls over low-contrast wiggling pivots
          const noveltyBoost = 1 / (1 + core.avgPersistence / 22);
          const energyBoost = Math.min(2.5, core.avgEnergy / 90);
          extraWeight = noveltyBoost * (0.4 + energyBoost);
        }

        const score =
          Math.sqrt(core.closedPixelCount) *
          (0.35 + 0.65 * core.circularity) *
          (0.4 + 0.6 * core.colorScore) *
          proximityWeight *
          extraWeight;

        if (bestCandidate === null || score > bestCandidate.score) {
          bestCandidate = {
            cx: core.cx,
            cy: core.cy,
            radiusPx: core.radiusPx,
            rawPixelCount: core.rawPixelCount,
            closedPixelCount: core.closedPixelCount,
            circularity: core.circularity,
            colorScore: core.colorScore,
            motionRatio: core.motionRatio,
            avgPersistence: core.avgPersistence,
            avgEnergy: core.avgEnergy,
            confidence,
            score,
            branch: effectiveBranch,
          };
        }
      }
    }

    // Sub-pixel full-disk centroid refinement for motion blobs:
    // On slower spins where frame displacement < ball diameter, 3-frame diff only lights up
    // the leading crescent (~4-6px ahead of true center), while bgDiff sees the full symmetric disk.
    // Refine strictly inside a tight local window if the bgDiff cluster is compact (not body/wall).
    if (branch === 'motion' && bestCandidate !== null && this.frameCount >= 5) {
      const refR = Math.min(24, Math.max(12, Math.ceil(bestCandidate.radiusPx * 1.75)));
      const rx0 = Math.max(0, Math.floor(bestCandidate.cx - refR));
      const rx1 = Math.min(gridW - 1, Math.ceil(bestCandidate.cx + refR));
      const ry0 = Math.max(0, Math.floor(bestCandidate.cy - refR));
      const ry1 = Math.min(gridH - 1, Math.ceil(bestCandidate.cy + refR));
      const boxArea = (rx1 - rx0 + 1) * (ry1 - ry0 + 1);
      const bgDiffBuf = this.bgDiffBuf;
      const persistence = this.persistence;
      const bgThresh = this.bgDiffThreshold;

      let bgCount = 0;
      let bgWSum = 0;
      let bgXSum = 0;
      let bgYSum = 0;
      for (let y = ry0; y <= ry1; y++) {
        const row = y * gridW;
        for (let x = rx0; x <= rx1; x++) {
          const idx = row + x;
          const bd = bgDiffBuf[idx];
          if (bd >= bgThresh && persistence[idx] < 72) {
            bgCount++;
            bgWSum += bd;
            bgXSum += x * bd;
            bgYSum += y * bd;
          }
        }
      }

      // Only apply refinement when bgDiff forms a compact isolated disk (10%..62% of local box)
      const fillFrac = bgCount / Math.max(1, boxArea);
      if (bgCount >= this.minBlobPixels && fillFrac >= 0.08 && fillFrac <= 0.62 && bgWSum > 0) {
        const refCx = bgXSum / bgWSum;
        const refCy = bgYSum / bgWSum;
        if (Math.hypot(refCx - bestCandidate.cx, refCy - bestCandidate.cy) <= refR * 0.65) {
          bestCandidate.cx = refCx;
          bestCandidate.cy = refCy;
          bestCandidate.radiusPx = Math.sqrt(bgCount / Math.PI);
        }
      }
    }

    return bestCandidate;
  }

  /**
   * Illumination-invariant HSV + rg-chromaticity + CIE-LAB opponent chroma color search
   * inside [x0..x1, y0..y1], computing a tight bounding box before morphological closing.
   */
  private detectColorInRegion(
    frame: RGBAFrame,
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    predX: number,
    predY: number,
    useProximityPrior: boolean,
  ): BlobCandidate | null {
    const srcW = frame.width;
    const srcH = frame.height;
    const data = frame.data;
    const gridW = this.gridW;
    const gridH = this.gridH;
    const scaleX = srcW / gridW;
    const scaleY = srcH / gridH;
    const exactMatch = srcW === gridW && srcH === gridH;

    const {
      hueDeg,
      hueToleranceDeg,
      satMin,
      satMax,
      valMin,
      valMax,
      chromaR,
      chromaG,
      chromaTolerance,
    } = this.target;
    const chromaTolSq = chromaTolerance * chromaTolerance;
    const invHueTol = 1 / Math.max(1, hueToleranceDeg);

    const relaxedValMin = Math.max(0.12, valMin * 0.52);
    const relaxedSatMin = Math.max(0.18, satMin * 0.62);
    const targetLabAngle = this.targetLabAngleDeg;
    const targetLabHueTol = this.targetLabHueTolDeg;
    const hasVividTargetLab = this.targetLabChroma >= 18;

    const mask = this.mask;
    const weights = this.weights;

    let colorMatchCount = 0;
    let cMinX = x1;
    let cMaxX = x0;
    let cMinY = y1;
    let cMaxY = y0;

    for (let gy = y0; gy <= y1; gy++) {
      const sy = exactMatch ? gy : Math.min(srcH - 1, (gy * scaleY) | 0);
      const srcRowBase = sy * srcW;
      const rowBase = gy * gridW;
      for (let gx = x0; gx <= x1; gx++) {
        const idx = rowBase + gx;
        const sIdx = exactMatch ? idx << 2 : (srcRowBase + ((gx * scaleX) | 0)) << 2;
        const r = data[sIdx];
        const g = data[sIdx + 1];
        const b = data[sIdx + 2];

        const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
        const v = maxC * (1 / 255);
        if (v < relaxedValMin || v > valMax) {
          mask[idx] = 0;
          continue;
        }

        const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
        const delta = maxC - minC;
        const s = maxC > 0 ? delta / maxC : 0;
        if (s < relaxedSatMin || s > satMax || delta === 0) {
          mask[idx] = 0;
          continue;
        }

        let h: number;
        if (maxC === r) {
          h = 60 * (((g - b) / delta) % 6);
        } else if (maxC === g) {
          h = 60 * ((b - r) / delta + 2);
        } else {
          h = 60 * ((r - g) / delta + 4);
        }
        if (h < 0) h += 360;

        let hDist = Math.abs(h - hueDeg);
        if (hDist > 180) hDist = 360 - hDist;
        if (hDist > hueToleranceDeg * 1.25) {
          mask[idx] = 0;
          continue;
        }

        const rgbSum = r + g + b;
        const cr = r / rgbSum;
        const cg = g / rgbSum;
        const dcr = cr - chromaR;
        const dcg = cg - chromaG;
        const chromaDistSq = dcr * dcr + dcg * dcg;

        let matched = false;
        let matchScore = 0;

        if (
          v >= valMin &&
          s >= satMin &&
          hDist <= hueToleranceDeg &&
          chromaDistSq <= chromaTolSq
        ) {
          const hueScore = 1 - hDist * invHueTol;
          const chromaScore = 1 - Math.sqrt(chromaDistSq) / Math.max(0.01, chromaTolerance);
          matchScore = 0.55 * hueScore + 0.3 * chromaScore + 0.15 * s;
          matched = true;
        } else if (hasVividTargetLab && hDist <= hueToleranceDeg * 1.15) {
          const lab = rgbToLab(r, g, b);
          const chromaMag = Math.hypot(lab.a, lab.b);
          if (chromaMag >= 14) {
            let labAng = (Math.atan2(lab.b, lab.a) * 180) / Math.PI;
            if (labAng < 0) labAng += 360;
            let labDist = Math.abs(labAng - targetLabAngle);
            if (labDist > 180) labDist = 360 - labDist;
            if (labDist <= targetLabHueTol) {
              const labScore = 1 - labDist / Math.max(1, targetLabHueTol);
              const hueScore = 1 - Math.min(1, hDist / Math.max(1, hueToleranceDeg * 1.15));
              matchScore = 0.5 * labScore + 0.35 * hueScore + 0.15 * Math.min(1, chromaMag / 60);
              matched = true;
            }
          }
        }

        if (matched) {
          mask[idx] = 1;
          weights[idx] = Math.max(1, Math.min(255, Math.round(matchScore * 255)));
          colorMatchCount++;
          if (gx < cMinX) cMinX = gx;
          if (gx > cMaxX) cMaxX = gx;
          if (gy < cMinY) cMinY = gy;
          if (gy > cMaxY) cMaxY = gy;
        } else {
          mask[idx] = 0;
        }
      }
    }

    this.lastColorPixels = colorMatchCount;
    if (colorMatchCount < this.minBlobPixels) {
      return null;
    }

    const pad = this.morphCloseRadius + 1;
    const bx0 = Math.max(x0, cMinX - pad);
    const by0 = Math.max(y0, cMinY - pad);
    const bx1 = Math.min(x1, cMaxX + pad);
    const by1 = Math.min(y1, cMaxY + pad);

    return this.extractBestCandidateFromMask(
      mask,
      weights,
      bx0,
      by0,
      bx1,
      by1,
      predX,
      predY,
      useProximityPrior,
      'color',
    );
  }
}

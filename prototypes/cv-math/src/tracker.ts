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
}

export type ColorPresetId = 'neon-green' | 'hi-vis-orange' | 'bright-red' | 'bright-yellow';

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
  },
};

export interface BallTrackerConfig {
  /** Processing grid width (default 320 for <4ms/frame) */
  gridWidth?: number;
  /** Processing grid height (default 240) */
  gridHeight?: number;
  /** Initial color target */
  target?: ColorTarget;
  /** Minimum raw color-matched pixels in processing grid to accept as a ball */
  minBlobPixels?: number;
  /** Maximum fraction of frame area a single ball blob can occupy */
  maxBlobAreaRatio?: number;
  /**
   * Morphological closing radius in processing-grid pixels (default 2).
   * Bridges dark netting/mesh lines up to 2*radius pixels wide across a netted ball
   * into one unified circular disk without bloating thin lanyards.
   */
  morphCloseRadius?: number;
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
  /** Number of raw color-matched pixels in the winning ball core */
  blobPixelCount: number;
  /** Shape circularity score in [0, 1] */
  circularity: number;
  /** Wall-clock processing time for this frame in milliseconds */
  processingTimeMs: number;
}

interface BlobCandidate {
  cx: number;
  cy: number;
  radiusPx: number;
  rawPixelCount: number;
  closedPixelCount: number;
  circularity: number;
  colorScore: number;
  confidence: number;
  score: number;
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
 * and builds an illumination-tolerant HSV + rg-chromaticity ColorTarget.
 *
 * Netting-aware: automatically filters out dark low-saturation mesh pixels inside
 * the clicked patch whenever vivid pixels are present, so clicking directly on a
 * mesh thread over a bright ball still calibrates the ball cleanly.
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
      allSamples.push({
        r,
        g,
        b,
        h: hsv.h,
        s: hsv.s,
        v: hsv.v,
        cr: chroma.r,
        cg: chroma.g,
        vividness: hsv.s * hsv.v,
      });
    }
  }

  // Keep the vivid core pixels (rejecting dark netting lines inside the clicked patch)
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
  };
}

/**
 * High-speed deterministic HSV + chromaticity ball tracker with:
 * - Downsampled fixed processing grid (default 320x240, zero per-frame allocations)
 * - Separable morphological closing to bridge dark netting/mesh lines into one solid ball
 * - Distance-transform inscribed-core extraction rejecting thin/attached same-color lanyards
 * - Weighted sub-pixel centroid computed strictly on genuine ball color pixels
 * - Motion-gated ROI tracking with automatic full-frame re-acquisition fallback
 * - Phase-accurate alpha-beta predictive smoothing + explicit occlusion coasting
 */
export class BallTracker {
  private readonly gridW: number;
  private readonly gridH: number;
  private readonly minBlobPixels: number;
  private readonly maxBlobAreaRatio: number;
  private readonly morphCloseRadius: number;
  private readonly alpha: number;
  private readonly beta: number;
  private readonly maxOcclusionFrames: number;
  private readonly roiRadiusMultiplier: number;
  private readonly minRoiHalfSizePx: number;
  private readonly minConfidence: number;

  private target: ColorTarget;

  // Preallocated scratch buffers for zero-GC 60fps execution
  private readonly mask: Uint8Array;
  private readonly morphTmpA: Uint8Array;
  private readonly morphTmpB: Uint8Array;
  private readonly closedMask: Uint8Array;
  private readonly weights: Uint8Array;
  private readonly visited: Uint8Array;
  private readonly queue: Int32Array;
  private readonly compPixels: Int32Array;
  private readonly compMark: Uint32Array;
  private readonly distMap: Uint16Array;
  private compEpoch = 1;

  // Kinematic alpha-beta state in processing grid pixel coordinates
  private state: TrackingState = 'lost';
  private hasVelocity = false;
  private filtX = 0;
  private filtY = 0;
  private velX = 0;
  private velY = 0;
  private lastRadiusPx = 10;
  private lastTimestampSec: number | null = null;
  private missedFrames = 0;

  constructor(config: BallTrackerConfig = {}) {
    this.gridW = Math.max(64, Math.round(config.gridWidth ?? 320));
    this.gridH = Math.max(48, Math.round(config.gridHeight ?? 240));
    this.target = { ...(config.target ?? COLOR_PRESETS['neon-green']) };
    this.minBlobPixels = config.minBlobPixels ?? 12;
    this.maxBlobAreaRatio = config.maxBlobAreaRatio ?? 0.25;
    this.morphCloseRadius = Math.max(0, Math.min(3, Math.round(config.morphCloseRadius ?? 2)));
    this.alpha = config.alpha ?? 0.82;
    this.beta = config.beta ?? 0.34;
    this.maxOcclusionFrames = config.maxOcclusionFrames ?? 8;
    this.roiRadiusMultiplier = config.roiRadiusMultiplier ?? 4.0;
    this.minRoiHalfSizePx = config.minRoiHalfSizePx ?? 32;
    this.minConfidence = config.minConfidence ?? 0.3;

    const totalPixels = this.gridW * this.gridH;
    this.mask = new Uint8Array(totalPixels);
    this.morphTmpA = new Uint8Array(totalPixels);
    this.morphTmpB = new Uint8Array(totalPixels);
    this.closedMask = new Uint8Array(totalPixels);
    this.weights = new Uint8Array(totalPixels);
    this.visited = new Uint8Array(totalPixels);
    this.queue = new Int32Array(totalPixels);
    this.compPixels = new Int32Array(totalPixels);
    this.compMark = new Uint32Array(totalPixels);
    this.distMap = new Uint16Array(totalPixels);
  }

  public getColorTarget(): ColorTarget {
    return { ...this.target };
  }

  public setColorTarget(target: ColorTarget): void {
    this.target = { ...target };
  }

  public setPreset(presetId: ColorPresetId): ColorTarget {
    this.target = { ...COLOR_PRESETS[presetId] };
    return this.getColorTarget();
  }

  public calibrateAt(frame: RGBAFrame, nx: number, ny: number): ColorTarget {
    const calibrated = calibrateColorFromFrame(frame, nx, ny);
    this.target = calibrated;
    this.reset();
    return this.getColorTarget();
  }

  public reset(): void {
    this.state = 'lost';
    this.hasVelocity = false;
    this.filtX = 0;
    this.filtY = 0;
    this.velX = 0;
    this.velY = 0;
    this.lastRadiusPx = 10;
    this.lastTimestampSec = null;
    this.missedFrames = 0;
  }

  public processFrame(frame: RGBAFrame, timestampSec: number): TrackFrameResult {
    const tStart = performance.now();

    const rawDt =
      this.lastTimestampSec !== null ? timestampSec - this.lastTimestampSec : 1 / 60;
    const dt = rawDt > 1e-4 && rawDt < 0.5 ? rawDt : 1 / 60;
    this.lastTimestampSec = timestampSec;

    // Predict next position in processing grid pixels
    let predX = this.gridW * 0.5;
    let predY = this.gridH * 0.5;
    let hasPrediction = false;

    if (this.state !== 'lost') {
      predX = Math.max(0, Math.min(this.gridW - 1, this.filtX + this.velX * dt));
      predY = Math.max(0, Math.min(this.gridH - 1, this.filtY + this.velY * dt));
      hasPrediction = true;
    }

    let best: BlobCandidate | null = null;
    let usedRoi = false;
    let roiBox: NormalizedBox | undefined;

    // Stage 1: Motion-gated ROI search when locked or coasting
    if (hasPrediction) {
      const speedPx = Math.hypot(this.velX, this.velY);
      const expansion = 1 + this.missedFrames * 0.35;
      const halfSize = Math.min(
        Math.max(this.gridW, this.gridH) * 0.45,
        Math.max(
          this.minRoiHalfSizePx,
          this.lastRadiusPx * this.roiRadiusMultiplier + speedPx * dt * 2.2,
        ) * expansion,
      );

      const x0 = Math.max(0, Math.floor(predX - halfSize));
      const y0 = Math.max(0, Math.floor(predY - halfSize));
      const x1 = Math.min(this.gridW - 1, Math.ceil(predX + halfSize));
      const y1 = Math.min(this.gridH - 1, Math.ceil(predY + halfSize));

      roiBox = {
        x: x0 / this.gridW,
        y: y0 / this.gridH,
        width: (x1 - x0 + 1) / this.gridW,
        height: (y1 - y0 + 1) / this.gridH,
      };

      best = this.detectInRegion(frame, x0, y0, x1, y1, predX, predY, true);
      if (best !== null) {
        usedRoi = true;
      }
    }

    // Stage 2: Full-frame re-acquisition fallback if ROI missed or tracker was lost
    if (best === null) {
      best = this.detectInRegion(
        frame,
        0,
        0,
        this.gridW - 1,
        this.gridH - 1,
        hasPrediction ? predX : this.gridW * 0.5,
        hasPrediction ? predY : this.gridH * 0.5,
        hasPrediction,
      );
      usedRoi = false;
    }

    const normRadiusDenom = Math.min(this.gridW, this.gridH);

    // Stage 3: Alpha-beta state update or occlusion coasting
    if (best !== null) {
      const wasLost = this.state === 'lost';
      const wasCoasting = this.state === 'coasting';

      if (wasLost) {
        // Immediate snap on initial acquisition to avoid startup phase lag
        this.filtX = best.cx;
        this.filtY = best.cy;
        this.velX = 0;
        this.velY = 0;
        this.hasVelocity = false;
      } else if (!this.hasVelocity || wasCoasting) {
        const invDt = 1 / dt;
        const instantVx = (best.cx - this.filtX) * invDt;
        const instantVy = (best.cy - this.filtY) * invDt;
        this.velX = wasCoasting ? this.velX * 0.35 + instantVx * 0.65 : instantVx;
        this.velY = wasCoasting ? this.velY * 0.35 + instantVy * 0.65 : instantVy;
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
        this.velX = this.velX + (effBeta / dt) * rx;
        this.velY = this.velY + (effBeta / dt) * ry;
      }

      this.lastRadiusPx = this.lastRadiusPx * 0.6 + best.radiusPx * 0.4;
      this.missedFrames = 0;
      this.state = 'locked';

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
      };
    }

    // Occlusion / missed detection handling
    this.missedFrames += 1;

    if (this.state !== 'lost' && this.missedFrames <= this.maxOcclusionFrames) {
      this.filtX = predX;
      this.filtY = predY;
      this.velX *= 0.92;
      this.velY *= 0.92;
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
      };
    }

    this.state = 'lost';
    this.hasVelocity = false;
    this.velX = 0;
    this.velY = 0;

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
    };
  }

  /**
   * Separable morphological closing (dilate H -> dilate V -> erode H -> erode V)
   * on `this.mask` strictly inside [x0..x1, y0..y1], outputting to `this.closedMask`.
   * Bridges dark netting/mesh lines up to 2*radius px wide without inflating outer boundaries.
   */
  private applyMorphologicalClosing(
    x0: number,
    y0: number,
    x1: number,
    y1: number,
    radius: number,
  ): void {
    const gridW = this.gridW;
    const src = this.mask;
    const dst = this.closedMask;

    if (radius <= 0) {
      for (let gy = y0; gy <= y1; gy++) {
        const row = gy * gridW;
        for (let gx = x0; gx <= x1; gx++) {
          dst[row + gx] = src[row + gx];
        }
      }
      return;
    }

    const tmpA = this.morphTmpA;
    const tmpB = this.morphTmpB;

    // 1. Horizontal dilation: src -> tmpA
    for (let gy = y0; gy <= y1; gy++) {
      const row = gy * gridW;
      let run = 0;
      const initEnd = Math.min(x1, x0 + radius);
      for (let x = x0; x <= initEnd; x++) run += src[row + x];

      for (let gx = x0; gx <= x1; gx++) {
        tmpA[row + gx] = run > 0 ? 1 : 0;
        const leave = gx - radius;
        if (leave >= x0) run -= src[row + leave];
        const enter = gx + radius + 1;
        if (enter <= x1) run += src[row + enter];
      }
    }

    // 2. Vertical dilation: tmpA -> tmpB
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

    // 3. Horizontal erosion: tmpB -> tmpA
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

    // 4. Vertical erosion: tmpA -> closedMask (preserve original raw foreground pixels too)
    for (let gx = x0; gx <= x1; gx++) {
      let zeroRun = 0;
      const initEnd = Math.min(y1, y0 + radius);
      for (let y = y0; y <= initEnd; y++) {
        if (tmpA[y * gridW + gx] === 0) zeroRun++;
      }

      for (let gy = y0; gy <= y1; gy++) {
        const idx = gy * gridW + gx;
        dst[idx] = zeroRun === 0 || src[idx] === 1 ? 1 : 0;
        const leave = gy - radius;
        if (leave >= y0 && tmpA[leave * gridW + gx] === 0) zeroRun--;
        const enter = gy + radius + 1;
        if (enter <= y1 && tmpA[enter * gridW + gx] === 0) zeroRun++;
      }
    }
  }

  /**
   * Extract compact circular core from a connected component via a fast 2-pass
   * Manhattan distance transform inside its bounding box.
   *
   * - For a clean or netted ball, the inscribed core matches the entire ball.
   * - If a same-color lanyard is attached to the ball, the thin lanyard tail has
   *   tiny distance-to-boundary (1-2px) and falls outside the inscribed core gate,
   *   so it neither biases the centroid nor spoils circularity.
   * - A standalone thin lanyard has tiny inscribed radius vs area and is rejected.
   */
  private extractCircularCore(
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
  ): {
    cx: number;
    cy: number;
    radiusPx: number;
    rawPixelCount: number;
    closedPixelCount: number;
    circularity: number;
    colorScore: number;
  } | null {
    const gridW = this.gridW;
    const compMark = this.compMark;
    const distMap = this.distMap;
    const mask = this.mask;
    const weights = this.weights;
    const compPixels = this.compPixels;

    const INF = 60000;

    // Pass 1 (top-left -> bottom-right): distance to outside of component
    for (let y = minY; y <= maxY; y++) {
      const row = y * gridW;
      for (let x = minX; x <= maxX; x++) {
        const idx = row + x;
        if (compMark[idx] !== epoch) {
          distMap[idx] = 0;
          continue;
        }
        // Pixels on the outer frame border act as boundary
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

    // Pass 2 (bottom-right -> top-left): finish exact L1 distance transform & find peak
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

    // Reject ultra-thin streaks/lanyards whose inscribed radius is <= 1px
    if (maxDist < 2) {
      return null;
    }

    // Compute robust inscribed-peak center (average of pixels near maxDist)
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

    // Note: on a Euclidean disk of radius R, L1 distance to boundary at center is ~R (between R/sqrt(2) and R)
    // Gate core radius generously to include full circular ball while excluding attached lanyard tails.
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    const rawAspect = Math.min(bw, bh) / Math.max(bw, bh);
    const needsCoreTrim = rawAspect < 0.78 || compCount > Math.PI * maxDist * maxDist * 1.65;
    const gateRadius = maxDist * 1.38 + 2.0;
    const gateRadiusSq = gateRadius * gateRadius;

    let coreClosedCount = 0;
    let coreRawCount = 0;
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

      if (mask[idx] === 1) {
        const w = weights[idx];
        coreRawCount++;
        weightSum += w;
        wxSum += px * w;
        wySum += py * w;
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

    // Compactness of inscribed radius relative to core equivalent radius:
    // For a solid circle, maxDist / sqrt(A/pi) ~= 0.90..1.0; for a thin lanyard, < 0.45.
    const eqRadius = Math.sqrt(coreClosedCount / Math.PI);
    const coreThicknessRatio = Math.min(1, maxDist / Math.max(1, eqRadius * 0.85));

    // Penalize components where only a tiny sliver sits inside the core (standalone long string)
    const coreRetention = coreClosedCount / Math.max(1, compCount);
    const retentionFactor = coreRetention >= 0.45 ? 1.0 : coreRetention / 0.45;

    const circularity = Math.max(
      0,
      Math.min(1, (0.4 * aspect + 0.3 * fillCloseness + 0.3 * coreThicknessRatio) * retentionFactor),
    );

    if (circularity < 0.38) {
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
    };
  }

  /**
   * Scans the requested region [x0..x1, y0..y1] on the processing grid,
   * classifies pixels using HSV + rg-chromaticity, applies morphological closing
   * for mesh/netting resilience, and extracts the best circular core candidate.
   */
  private detectInRegion(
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

    const mask = this.mask;
    const weights = this.weights;
    const visited = this.visited;

    // Pass 1: Color threshold inside [x0..x1, y0..y1]
    let matchCount = 0;
    for (let gy = y0; gy <= y1; gy++) {
      const sy = Math.min(srcH - 1, (gy * scaleY) | 0);
      const srcRowBase = sy * srcW;
      const gridRowBase = gy * gridW;

      for (let gx = x0; gx <= x1; gx++) {
        const gIdx = gridRowBase + gx;
        visited[gIdx] = 0;

        const sx = Math.min(srcW - 1, (gx * scaleX) | 0);
        const sIdx = (srcRowBase + sx) << 2;
        const r = data[sIdx];
        const g = data[sIdx + 1];
        const b = data[sIdx + 2];

        const maxC = r > g ? (r > b ? r : b) : g > b ? g : b;
        const v = maxC * (1 / 255);
        if (v < valMin || v > valMax) {
          mask[gIdx] = 0;
          continue;
        }

        const minC = r < g ? (r < b ? r : b) : g < b ? g : b;
        const delta = maxC - minC;
        const s = maxC > 0 ? delta / maxC : 0;
        if (s < satMin || s > satMax || delta === 0) {
          mask[gIdx] = 0;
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
        if (hDist > hueToleranceDeg) {
          mask[gIdx] = 0;
          continue;
        }

        const rgbSum = r + g + b;
        const cr = r / rgbSum;
        const cg = g / rgbSum;
        const dcr = cr - chromaR;
        const dcg = cg - chromaG;
        const chromaDistSq = dcr * dcr + dcg * dcg;
        if (chromaDistSq > chromaTolSq) {
          mask[gIdx] = 0;
          continue;
        }

        const hueScore = 1 - hDist * invHueTol;
        const chromaScore = 1 - Math.sqrt(chromaDistSq) / Math.max(0.01, chromaTolerance);
        const w = Math.max(
          1,
          Math.min(255, Math.round((0.55 * hueScore + 0.3 * chromaScore + 0.15 * s) * 255)),
        );

        mask[gIdx] = 1;
        weights[gIdx] = w;
        matchCount++;
      }
    }

    if (matchCount < this.minBlobPixels) {
      return null;
    }

    // Pass 2: Morphological closing to merge netted/meshed ball fragments cleanly
    this.applyMorphologicalClosing(x0, y0, x1, y1, this.morphCloseRadius);

    // Pass 3: 4-connected component BFS on closedMask + circular core extraction
    const closedMask = this.closedMask;
    const queue = this.queue;
    const compPixels = this.compPixels;
    const compMark = this.compMark;
    const maxBlobPixels = gridW * gridH * this.maxBlobAreaRatio;
    const diagNorm = Math.hypot(gridW, gridH);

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
          if (mask[curIdx] === 1) rawCount++;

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

        if (rawCount < this.minBlobPixels || compCount > maxBlobPixels) {
          continue;
        }

        const core = this.extractCircularCore(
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
        );
        if (!core) continue;

        const areaFactor = Math.min(1, Math.log2(core.closedPixelCount / this.minBlobPixels + 1) / 5);
        const confidence = Math.max(
          0,
          Math.min(1, 0.45 * core.circularity + 0.35 * core.colorScore + 0.2 * areaFactor),
        );

        if (confidence < this.minConfidence) continue;

        let proximityWeight = 1.0;
        if (useProximityPrior) {
          const distNorm = Math.hypot(core.cx - predX, core.cy - predY) / diagNorm;
          proximityWeight = Math.exp(-distNorm * 5.0);
        }

        const score =
          Math.sqrt(core.closedPixelCount) *
          (0.35 + 0.65 * core.circularity) *
          (0.4 + 0.6 * core.colorScore) *
          proximityWeight;

        if (bestCandidate === null || score > bestCandidate.score) {
          bestCandidate = {
            cx: core.cx,
            cy: core.cy,
            radiusPx: core.radiusPx,
            rawPixelCount: core.rawPixelCount,
            closedPixelCount: core.closedPixelCount,
            circularity: core.circularity,
            colorScore: core.colorScore,
            confidence,
            score,
          };
        }
      }
    }

    return bestCandidate;
  }
}

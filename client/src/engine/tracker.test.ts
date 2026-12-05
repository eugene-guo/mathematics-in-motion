import { describe, expect, it } from 'vitest';
import {
  BallTracker,
  COLOR_PRESETS,
  calibrateColorFromFrame,
  rgbToLab,
  type ColorPresetId,
  type RGBAFrame,
} from './tracker';
import { buildCapturedTrialFromPoints } from './mathEngine';

interface DrawBallSpec {
  cxPx: number;
  cyPx: number;
  radiusPx: number;
  rgb: [number, number, number];
  /** Optional dark netting/mesh overlay across the ball */
  netting?: {
    spacingPx: number;
    lineWidthPx: number;
    diagonal?: boolean;
  };
  /** Optional lanyard string attached to the top of the ball */
  attachedLanyard?: {
    lengthPx: number;
    widthPx: number;
    angleRad: number;
    rgb: [number, number, number];
  };
}

/**
 * Render a synthetic RGBA frame with a mildly textured neutral background,
 * optional colored distractor streak, and an anti-aliased circular ball.
 */
function renderSyntheticFrame(
  width: number,
  height: number,
  ball: DrawBallSpec | null,
  options?: {
    distractorBar?: { x: number; y: number; w: number; h: number; rgb: [number, number, number] };
    staticDisk?: { cxPx: number; cyPx: number; radiusPx: number; rgb: [number, number, number] };
    bgRgb?: [number, number, number];
    exposureScale?: number;
  },
): RGBAFrame {
  const data = new Uint8ClampedArray(width * height * 4);
  const exp = options?.exposureScale ?? 1.0;
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const bgBase = options?.bgRgb ?? [44, 48, 56];

  // Neutral indoor or warm stage backdrop with subtle gradient
  for (let y = 0; y < height; y++) {
    const bgR = bgBase[0] + (((y * 18) / height) | 0);
    const bgG = bgBase[1] + (((y * 16) / height) | 0);
    const bgB = bgBase[2] + (((y * 20) / height) | 0);
    const rowBase = y * width;
    for (let x = 0; x < width; x++) {
      const idx = (rowBase + x) << 2;
      const tex = ((x ^ y) & 7) - 3;
      data[idx] = clamp((bgR + tex) * exp);
      data[idx + 1] = clamp((bgG + tex) * exp);
      data[idx + 2] = clamp((bgB + tex) * exp);
      data[idx + 3] = 255;
    }
  }

  // Optional static circular distractor (e.g., stationary same-color poster/sign)
  if (options?.staticDisk) {
    const sd = options.staticDisk;
    const x0 = Math.max(0, Math.floor(sd.cxPx - sd.radiusPx - 1));
    const x1 = Math.min(width - 1, Math.ceil(sd.cxPx + sd.radiusPx + 1));
    const y0 = Math.max(0, Math.floor(sd.cyPx - sd.radiusPx - 1));
    const y1 = Math.min(height - 1, Math.ceil(sd.cyPx + sd.radiusPx + 1));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        if (Math.hypot(x + 0.5 - sd.cxPx, y + 0.5 - sd.cyPx) <= sd.radiusPx) {
          const idx = (y * width + x) << 2;
          data[idx] = clamp(sd.rgb[0] * exp);
          data[idx + 1] = clamp(sd.rgb[1] * exp);
          data[idx + 2] = clamp(sd.rgb[2] * exp);
          data[idx + 3] = 255;
        }
      }
    }
  }

  // Optional elongated distractor bar (should be rejected by circularity)
  if (options?.distractorBar) {
    const bar = options.distractorBar;
    const x0 = Math.max(0, Math.floor(bar.x));
    const y0 = Math.max(0, Math.floor(bar.y));
    const x1 = Math.min(width - 1, Math.ceil(bar.x + bar.w));
    const y1 = Math.min(height - 1, Math.ceil(bar.y + bar.h));
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const idx = (y * width + x) << 2;
        data[idx] = bar.rgb[0];
        data[idx + 1] = bar.rgb[1];
        data[idx + 2] = bar.rgb[2];
        data[idx + 3] = 255;
      }
    }
  }

  // Anti-aliased shaded circular ball
  if (ball) {
    // Draw optional attached lanyard first so ball core sits cleanly on top
    if (ball.attachedLanyard) {
      const lan = ball.attachedLanyard;
      const cosA = Math.cos(lan.angleRad);
      const sinA = Math.sin(lan.angleRad);
      const halfW = lan.widthPx * 0.5;
      const startR = ball.radiusPx * 0.8;
      const endR = ball.radiusPx + lan.lengthPx;
      for (let s = startR; s <= endR; s += 0.5) {
        const lx = ball.cxPx + cosA * s;
        const ly = ball.cyPx + sinA * s;
        for (let t = -halfW; t <= halfW; t += 0.5) {
          const px = Math.round(lx - sinA * t);
          const py = Math.round(ly + cosA * t);
          if (px >= 0 && px < width && py >= 0 && py < height) {
            const idx = (py * width + px) << 2;
            data[idx] = lan.rgb[0];
            data[idx + 1] = lan.rgb[1];
            data[idx + 2] = lan.rgb[2];
            data[idx + 3] = 255;
          }
        }
      }
    }

    const x0 = Math.max(0, Math.floor(ball.cxPx - ball.radiusPx - 2));
    const x1 = Math.min(width - 1, Math.ceil(ball.cxPx + ball.radiusPx + 2));
    const y0 = Math.max(0, Math.floor(ball.cyPx - ball.radiusPx - 2));
    const y1 = Math.min(height - 1, Math.ceil(ball.cyPx + ball.radiusPx + 2));

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const dx = x + 0.5 - ball.cxPx;
        const dy = y + 0.5 - ball.cyPx;
        const dist = Math.hypot(dx, dy);
        if (dist <= ball.radiusPx + 0.75) {
          const coverage = Math.max(0, Math.min(1, ball.radiusPx + 0.5 - dist));
          // Mild spherical lighting gradient
          const shade = 0.85 + 0.15 * Math.max(0, 1 - dist / ball.radiusPx);
          let r = ball.rgb[0] * shade;
          let g = ball.rgb[1] * shade;
          let b = ball.rgb[2] * shade;

          // Overlay cross-hatched dark netting/mesh cords
          if (ball.netting) {
            const sp = ball.netting.spacingPx;
            const lw = ball.netting.lineWidthPx * 0.5;
            const u = ball.netting.diagonal ? (dx + dy) * Math.SQRT1_2 : dx;
            const v = ball.netting.diagonal ? (dx - dy) * Math.SQRT1_2 : dy;
            const mu = Math.abs((((u % sp) + sp + sp * 0.5) % sp) - sp * 0.5);
            const mv = Math.abs((((v % sp) + sp + sp * 0.5) % sp) - sp * 0.5);
            if (mu <= lw || mv <= lw) {
              // Dark matte cord (low brightness & saturation)
              r = 24;
              g = 26;
              b = 30;
            }
          }

          const idx = (y * width + x) << 2;
          data[idx] = clamp(data[idx] * (1 - coverage) + clamp(r * exp) * coverage);
          data[idx + 1] = clamp(data[idx + 1] * (1 - coverage) + clamp(g * exp) * coverage);
          data[idx + 2] = clamp(data[idx + 2] * (1 - coverage) + clamp(b * exp) * coverage);
          data[idx + 3] = 255;
        }
      }
    }
  }

  return { data, width, height };
}

describe('tracker - Preset Detection & Sub-Pixel Centroid Accuracy', () => {
  const presetColors: Array<{ preset: ColorPresetId; rgb: [number, number, number] }> = [
    { preset: 'neon-green', rgb: [186, 245, 42] },
    { preset: 'hi-vis-orange', rgb: [255, 112, 18] },
    { preset: 'bright-red', rgb: [240, 34, 38] },
    { preset: 'bright-yellow', rgb: [250, 232, 22] },
  ];

  it.each(presetColors)('detects $preset blob with sub-pixel centroid accuracy', ({ preset, rgb }) => {
    const W = 320;
    const H = 240;
    const trueCx = 197.35;
    const trueCy = 84.65;

    const frame = renderSyntheticFrame(
      W,
      H,
      { cxPx: trueCx, cyPx: trueCy, radiusPx: 14, rgb },
      // Add an elongated same-color distractor bar to verify circularity preference
      { distractorBar: { x: 10, y: 20, w: 90, h: 4, rgb } },
    );

    const tracker = new BallTracker({ target: COLOR_PRESETS[preset] });
    const res = tracker.processFrame(frame, 0);

    expect(res.detected).toBe(true);
    expect(res.state).toBe('locked');
    expect(res.point.confidence).toBeGreaterThan(0.75);
    expect(res.circularity).toBeGreaterThan(0.8);

    const errNx = Math.abs(res.point.nx - trueCx / W);
    const errNy = Math.abs(res.point.ny - trueCy / H);
    expect(errNx).toBeLessThan(0.0035); // < ~1.1 px
    expect(errNy).toBeLessThan(0.0035);
  });

  it('supports one-click color calibration for arbitrary custom ball colors', () => {
    const W = 320;
    const H = 240;
    const cyanRgb: [number, number, number] = [24, 215, 238];
    const frame = renderSyntheticFrame(W, H, { cxPx: 112, cyPx: 164, radiusPx: 15, rgb: cyanRgb });

    const calibrated = calibrateColorFromFrame(frame, 112 / W, 164 / H);
    expect(calibrated.hueDeg).toBeGreaterThan(170);
    expect(calibrated.hueDeg).toBeLessThan(205);

    const tracker = new BallTracker();
    tracker.calibrateAt(frame, 112 / W, 164 / H);

    const nextFrame = renderSyntheticFrame(W, H, { cxPx: 128, cyPx: 150, radiusPx: 15, rgb: cyanRgb });
    const res = tracker.processFrame(nextFrame, 1 / 60);

    expect(res.detected).toBe(true);
    expect(Math.abs(res.point.nx - 128 / W)).toBeLessThan(0.004);
    expect(Math.abs(res.point.ny - 150 / H)).toBeLessThan(0.004);
  });
});

describe('tracker - ROI Tracking, Occlusion Coasting & Re-acquisition', () => {
  it('uses motion-gated ROI while locked, coasts through occlusion, and reacquires full-frame', () => {
    const W = 320;
    const H = 240;
    const rgb: [number, number, number] = [184, 255, 44];
    const tracker = new BallTracker({ target: COLOR_PRESETS['neon-green'], maxOcclusionFrames: 4 });

    // Frame 0: initial full-frame acquisition
    const r0 = tracker.processFrame(
      renderSyntheticFrame(W, H, { cxPx: 100, cyPx: 120, radiusPx: 12, rgb }),
      0,
    );
    expect(r0.detected).toBe(true);
    expect(r0.usedRoi).toBe(false);

    // Frame 1 & 2: smooth motion -> must lock inside ROI
    const r1 = tracker.processFrame(
      renderSyntheticFrame(W, H, { cxPx: 106, cyPx: 118, radiusPx: 12, rgb }),
      1 / 60,
    );
    const r2 = tracker.processFrame(
      renderSyntheticFrame(W, H, { cxPx: 112, cyPx: 116, radiusPx: 12, rgb }),
      2 / 60,
    );
    expect(r1.detected).toBe(true);
    expect(r1.usedRoi).toBe(true);
    expect(r2.detected).toBe(true);
    expect(r2.usedRoi).toBe(true);

    // Frames 3..5: occluded (no ball) -> coasts with low confidence
    const empty = renderSyntheticFrame(W, H, null);
    const r3 = tracker.processFrame(empty, 3 / 60);
    const r4 = tracker.processFrame(empty, 4 / 60);
    expect(r3.detected).toBe(false);
    expect(r3.state).toBe('coasting');
    expect(r3.point.confidence).toBeLessThan(0.25);
    expect(r4.state).toBe('coasting');

    // Frames 6..7: exceed maxOcclusionFrames -> transitions to 'lost'
    tracker.processFrame(empty, 5 / 60);
    tracker.processFrame(empty, 6 / 60);
    const r7 = tracker.processFrame(empty, 7 / 60);
    expect(r7.state).toBe('lost');
    expect(r7.point.confidence).toBe(0);

    // Frame 8: ball reappears far away -> full-frame re-acquisition succeeds immediately
    const r8 = tracker.processFrame(
      renderSyntheticFrame(W, H, { cxPx: 255, cyPx: 65, radiusPx: 12, rgb }),
      8 / 60,
    );
    expect(r8.detected).toBe(true);
    expect(r8.state).toBe('locked');
    expect(r8.usedRoi).toBe(false);
    expect(Math.abs(r8.point.nx - 255 / W)).toBeLessThan(0.004);
    expect(Math.abs(r8.point.ny - 65 / H)).toBeLessThan(0.004);
  });
});

describe('tracker - End-to-End 60fps Phase Accuracy & Performance Benchmark', () => {
  it('tracks a 60fps spinning ball with <4ms/frame latency and recovers sine model (R^2 > 0.995)', () => {
    const W = 320;
    const H = 240;
    const fps = 60;
    const frames = 120; // 2.0 seconds = 1 full revolution at B = pi rad/s
    const trueCxPx = 160;
    const trueCyPx = 120;
    const trueRPx = 72; // radiusNorm in height-normalized units = 72 / 240 = 0.30
    const trueOmega = Math.PI;
    const truePhase = 0.25;
    const rgb: [number, number, number] = [255, 110, 12];

    const tracker = new BallTracker({
      gridWidth: 320,
      gridHeight: 240,
      target: COLOR_PRESETS['hi-vis-orange'],
    });

    // Pre-render synthetic sequence so benchmark isolates tracker CPU cost
    const syntheticFrames: RGBAFrame[] = [];
    for (let i = 0; i < frames; i++) {
      const t = i / fps;
      const theta = trueOmega * t + truePhase;
      const cxPx = trueCxPx + trueRPx * Math.cos(theta);
      const cyPx = trueCyPx - trueRPx * Math.sin(theta);
      syntheticFrames.push(renderSyntheticFrame(W, H, { cxPx, cyPx, radiusPx: 11, rgb }));
    }

    const rawPoints = [];
    let totalMs = 0;
    let roiHits = 0;

    for (let i = 0; i < frames; i++) {
      const res = tracker.processFrame(syntheticFrames[i], i / fps);
      rawPoints.push(res.point);
      totalMs += res.processingTimeMs;
      if (res.usedRoi) roiHits++;
    }

    const avgMs = totalMs / frames;
    expect(avgMs).toBeLessThan(4.0);
    expect(roiHits).toBeGreaterThan(frames - 3);

    // Feed tracked points into mathEngine with 4:3 aspect ratio
    const trial = buildCapturedTrialFromPoints(rawPoints, {
      id: 'e2e-track-spin',
      label: 'End-to-End Tracked Spin',
      aspectRatio: W / H,
      targetRadiusUnits: 10,
      strobeIntervalSec: 1 / 12,
    });

    expect(trial.circleFit.quality).toBeGreaterThan(0.97);
    expect(Math.abs(trial.circleFit.radius - trueRPx / H) / (trueRPx / H)).toBeLessThan(0.01);
    expect(trial.fittedModel.amplitude).toBeCloseTo(10, 1);
    expect(trial.fittedModel.angularSpeed).toBeCloseTo(trueOmega, 1);
    // Alpha-beta filter must introduce minimal phase lag (< 0.06 rad ~ 3.4 deg)
    expect(Math.abs(trial.fittedModel.phase - truePhase)).toBeLessThan(0.06);
    expect(trial.fittedModel.rSquared).toBeGreaterThan(0.995);
  });

  it('downsamples 640x480 webcam frames within <4ms/frame average latency', () => {
    const W = 640;
    const H = 480;
    const rgb: [number, number, number] = [184, 255, 44];
    const tracker = new BallTracker({
      gridWidth: 320,
      gridHeight: 240,
      target: COLOR_PRESETS['neon-green'],
    });

    const frames: RGBAFrame[] = [];
    for (let i = 0; i < 40; i++) {
      const theta = (i / 40) * Math.PI * 2;
      frames.push(
        renderSyntheticFrame(W, H, {
          cxPx: 320 + 140 * Math.cos(theta),
          cyPx: 240 - 140 * Math.sin(theta),
          radiusPx: 22,
          rgb,
        }),
      );
    }

    let totalMs = 0;
    let detectedCount = 0;
    for (let i = 0; i < frames.length; i++) {
      const res = tracker.processFrame(frames[i], i / 60);
      totalMs += res.processingTimeMs;
      if (res.detected) detectedCount++;
    }

    expect(detectedCount).toBe(frames.length);
    expect(totalMs / frames.length).toBeLessThan(4.0);
  });
});

describe('tracker - Netted Ball & Same-Color Lanyard Robustness', () => {
  it('merges cross-hatched dark netting across a bright ball into one centroid with <2px error', () => {
    const W = 320;
    const H = 240;
    const trueCx = 164.5;
    const trueCy = 112.25;
    const rgb: [number, number, number] = [184, 255, 44];

    // Cross-hatched 2px dark mesh lines spaced every 7px across a 16px-radius ball
    const frame = renderSyntheticFrame(W, H, {
      cxPx: trueCx,
      cyPx: trueCy,
      radiusPx: 16,
      rgb,
      netting: {
        spacingPx: 7,
        lineWidthPx: 2.0,
        diagonal: true,
      },
    });

    const tracker = new BallTracker({ target: COLOR_PRESETS['neon-green'] });
    const res = tracker.processFrame(frame, 0);

    expect(res.detected).toBe(true);
    expect(res.state).toBe('locked');
    expect(res.point.confidence).toBeGreaterThan(0.7);
    expect(res.circularity).toBeGreaterThan(0.75);

    const errPx = Math.hypot(res.point.nx * W - trueCx, res.point.ny * H - trueCy);
    expect(errPx).toBeLessThan(2.0);
  });

  it('rejects an attached same-color lanyard and standalone lanyard distractor, keeping centroid <2px', () => {
    const W = 320;
    const H = 240;
    const trueCx = 188.0;
    const trueCy = 132.0;
    const rgb: [number, number, number] = [255, 112, 18];

    const frame = renderSyntheticFrame(
      W,
      H,
      {
        cxPx: trueCx,
        cyPx: trueCy,
        radiusPx: 15,
        rgb,
        netting: {
          spacingPx: 7,
          lineWidthPx: 1.8,
          diagonal: false,
        },
        // Same-color 3px-wide lanyard attached directly to the ball
        attachedLanyard: {
          lengthPx: 55,
          widthPx: 3,
          angleRad: -Math.PI * 0.65,
          rgb,
        },
      },
      // Standalone same-color lanyard ribbon elsewhere in frame
      { distractorBar: { x: 24, y: 30, w: 3, h: 110, rgb } },
    );

    const tracker = new BallTracker({ target: COLOR_PRESETS['hi-vis-orange'] });
    const res = tracker.processFrame(frame, 0);

    expect(res.detected).toBe(true);
    expect(res.point.confidence).toBeGreaterThan(0.65);

    const errPx = Math.hypot(res.point.nx * W - trueCx, res.point.ny * H - trueCy);
    expect(errPx).toBeLessThan(2.0);
  });

  it('calibrates cleanly even when clicking directly on a dark mesh intersection over a netted ball', () => {
    const W = 320;
    const H = 240;
    const trueCx = 140;
    const trueCy = 110;
    const magentaRgb: [number, number, number] = [240, 38, 195];

    const frame = renderSyntheticFrame(W, H, {
      cxPx: trueCx,
      cyPx: trueCy,
      radiusPx: 16,
      rgb: magentaRgb,
      netting: {
        spacingPx: 6,
        lineWidthPx: 1.8,
        diagonal: true,
      },
    });

    const tracker = new BallTracker();
    // Click right on center (which sits on the diagonal dark mesh intersection!)
    const calibrated = tracker.calibrateAt(frame, trueCx / W, trueCy / H);
    expect(calibrated.hueDeg).toBeGreaterThan(295);
    expect(calibrated.hueDeg).toBeLessThan(335);

    const res = tracker.processFrame(frame, 0);
    expect(res.detected).toBe(true);
    const errPx = Math.hypot(res.point.nx * W - trueCx, res.point.ny * H - trueCy);
    expect(errPx).toBeLessThan(2.0);
  });
});

describe('tracker - Lighting Invariance, Background Suppression & Universal Motion Lock', () => {
  it('locks onto a moving netted ball while ignoring a larger static same-color background distractor', () => {
    const W = 320;
    const H = 240;
    const rgb: [number, number, number] = [184, 255, 44];
    const tracker = new BallTracker({
      gridWidth: W,
      gridHeight: H,
      target: COLOR_PRESETS['neon-green'],
      trackingMode: 'hybrid',
    });

    // Larger static same-color sign in top-right (would fool pure color tracker)
    const staticDisk = { cxPx: 265, cyPx: 42, radiusPx: 18, rgb };

    let finalErrPx = 999;
    let lockedOnMoving = 0;

    for (let i = 0; i < 36; i++) {
      const t = i / 30;
      const theta = 4.0 * t;
      const bx = 135 + 62 * Math.cos(theta);
      const by = 135 - 62 * Math.sin(theta);

      const frame = renderSyntheticFrame(
        W,
        H,
        {
          cxPx: bx,
          cyPx: by,
          radiusPx: 13,
          rgb,
          netting: { spacingPx: 6, lineWidthPx: 1.6, diagonal: true },
        },
        { staticDisk },
      );

      const res = tracker.processFrame(frame, t);
      if (i >= 5) {
        const errPx = Math.hypot(res.point.nx * W - bx, res.point.ny * H - by);
        if (res.detected && errPx < 4.5) lockedOnMoving++;
        finalErrPx = errPx;
      }
    }

    expect(lockedOnMoving).toBeGreaterThanOrEqual(28);
    expect(finalErrPx).toBeLessThan(3.0);
  });

  it('maintains <2.5px centroid error across sudden +/-35% lighting/exposure swings via CIE-LAB rescue', () => {
    const W = 320;
    const H = 240;
    const rgb: [number, number, number] = [238, 128, 22];
    const lab = rgbToLab(rgb[0], rgb[1], rgb[2]);
    expect(lab.L).toBeGreaterThan(40);
    expect(Math.hypot(lab.a, lab.b)).toBeGreaterThan(30);

    const tracker = new BallTracker({
      gridWidth: W,
      gridHeight: H,
      target: COLOR_PRESETS['hi-vis-orange'],
      trackingMode: 'color',
    });

    const exposures = [1.0, 0.65, 1.35, 0.65, 1.35, 0.8, 1.25];
    for (let i = 0; i < exposures.length; i++) {
      const bx = 110 + i * 12;
      const by = 120 - i * 4;
      const frame = renderSyntheticFrame(
        W,
        H,
        {
          cxPx: bx,
          cyPx: by,
          radiusPx: 15,
          rgb,
          netting: { spacingPx: 7, lineWidthPx: 1.6, diagonal: true },
        },
        { exposureScale: exposures[i] },
      );

      const res = tracker.processFrame(frame, i / 30);
      expect(res.detected).toBe(true);
      const errPx = Math.hypot(res.point.nx * W - bx, res.point.ny * H - by);
      expect(errPx).toBeLessThan(2.5);
    }
  });

  it('tracks a dark low-saturation spinning netted ball via Universal Motion Lock while ignoring EXIT sign & clipped white LED screen edge', () => {
    const W = 320;
    const H = 240;
    const tracker = new BallTracker({
      gridWidth: W,
      gridHeight: H,
      target: COLOR_PRESETS['neon-green'], // intentionally matches static EXIT sign trap!
      trackingMode: 'hybrid',
    });

    const exitSign = { cxPx: 278, cyPx: 28, radiusPx: 14, rgb: [45, 240, 120] as [number, number, number] };
    let totalRoiMs = 0;
    let roiCount = 0;
    let exitLocks = 0;
    let maxErrAfterLock = 0;

    for (let i = 0; i < 48; i++) {
      const t = i / 30;
      const theta = 5.2 * t;
      const bx = 140 + 68 * Math.cos(theta);
      const by = 126 - 68 * Math.sin(theta);

      // Dark black-netted low-saturation ball against warm light-brown stage wood
      const frame = renderSyntheticFrame(
        W,
        H,
        {
          cxPx: bx,
          cyPx: by,
          radiusPx: 13,
          rgb: [36, 42, 46], // dark charcoal/teal washed-out netted ball
        },
        {
          bgRgb: [194, 178, 158], // warm light-brown stage wall
          staticDisk: exitSign,
          // Flickering clipped bright white giant LED screen sliver along right edge
          distractorBar: {
            x: 296,
            y: 60 + (i % 2) * 35,
            w: 22,
            h: 85,
            rgb: [252, 252, 250],
          },
        },
      );

      const res = tracker.processFrame(frame, t);
      if (res.detected && res.point.nx > 0.8 && res.point.ny < 0.2 && i >= 4) {
        exitLocks++;
      }
      if (i >= 6 && res.detected) {
        const errPx = Math.hypot(res.point.nx * W - bx, res.point.ny * H - by);
        if (errPx > maxErrAfterLock) maxErrAfterLock = errPx;
        if (res.usedRoi) {
          totalRoiMs += res.processingTimeMs;
          roiCount++;
        }
      }
    }

    expect(exitLocks).toBe(0);
    expect(roiCount).toBeGreaterThanOrEqual(30);
    expect(maxErrAfterLock).toBeLessThan(3.5);
    expect(totalRoiMs / Math.max(1, roiCount)).toBeLessThan(2.0);

    // Verify diagnostic vision mask overlay helper
    const overlay = tracker.getLastMaskOverlay();
    const stats = tracker.getLastMaskStats();
    expect(overlay).not.toBeNull();
    expect(overlay?.length).toBe(W * H * 4);
    expect(stats.backgroundReady).toBe(true);
    expect(stats.motionPixels).toBeGreaterThan(20);
  });
});

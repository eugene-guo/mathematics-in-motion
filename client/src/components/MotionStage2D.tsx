import React, { useEffect, useRef } from 'react';
import type {
  CapturedTrial,
  StudentPredictionPoint,
  VisualState,
} from '../../../shared/contracts';
import {
  evaluateMotionAtTime,
  getEffectiveModel,
  getEqualTimeStrobeDots,
} from '../data/demoTrials';
import { RECORDED_COACH } from '../copyMode';

export type VisualThemeMode = 'geometry' | 'ferris';

interface MotionStage2DProps {
  trial: CapturedTrial;
  visualState: VisualState;
  visualThemeMode: VisualThemeMode;
  studentPrediction: StudentPredictionPoint[];
  onSeekTime: (t: number) => void;
}

const RISO = {
  paper: '#F7F3EA',
  ink: '#181613',
  muted: '#2D2924',
  cobalt: '#1C4ED8',
  vermilion: '#E63B2E',
  emerald: '#0D8A65',
  ochre: '#D98A00',
  plum: '#7C3AED',
};

export const MotionStage2D: React.FC<MotionStage2DProps> = ({
  trial,
  visualState,
  visualThemeMode,
  studentPrediction,
  onSeekTime,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ trial, visualState, visualThemeMode, studentPrediction });
  stateRef.current = { trial, visualState, visualThemeMode, studentPrediction };

  const edgeCollapseRef = useRef(visualState.perspective === '2d-edge' ? 1 : 0);
  const draggingGraphRef = useRef(false);
  const graphBoundsRef = useRef({ x0: 0, x1: 1, y0: 0, y1: 1 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const draw = () => {
      const {
        trial: tr,
        visualState: vs,
        visualThemeMode: mode,
        studentPrediction: pred,
      } = stateRef.current;
      const eff = getEffectiveModel(tr, vs);
      const motion = evaluateMotionAtTime(tr, vs, vs.currentTimeSec);
      const strobeDots = getEqualTimeStrobeDots(tr, vs, 12);

      const targetEdge = vs.perspective === '2d-edge' ? 1 : 0;
      edgeCollapseRef.current += (targetEdge - edgeCollapseRef.current) * 0.14;
      const edgeCollapse = edgeCollapseRef.current;
      const xScaleFactor = Math.max(0.02, 1 - edgeCollapse * 0.98);

      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      const targetW = Math.round(rect.width * dpr);
      const targetH = Math.round(rect.height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      const w = rect.width;
      const h = rect.height;

      // Full-bleed warm archival cotton paper background
      ctx.fillStyle = RISO.paper;
      ctx.fillRect(0, 0, w, h);

      // Subtle architectural millimeter grid fading gently toward edges
      const showGraphZone =
        vs.stage === 'construct' ||
        vs.stage === 'explain' ||
        vs.stage === 'experiment' ||
        vs.layers.showSineCurve;

      const showVerticalAxis =
        vs.layers.showVerticalProjection ||
        vs.stage === 'project' ||
        vs.stage === 'cluster' ||
        showGraphZone;

      const safeTop = 128;
      const safeBottom = h - 80;
      const centerY = (safeTop + safeBottom) / 2;
      const maxVisibleAmp = Math.max(
        eff.amplitude * 1.48,
        Math.abs(eff.verticalShift) + eff.amplitude + eff.amplitude * 0.42,
        1.0
      );
      const pxPerUnit = Math.min((safeBottom - safeTop) / (2 * maxVisibleAmp), 135);
      const safeDurationSec = Math.max(0.1, tr.durationSec);

      const yToPx = (yVal: number) => centerY - yVal * pxPerUnit;

      const circleCx = showGraphZone
        ? Math.max(185, w * 0.2)
        : showVerticalAxis
          ? w * 0.37
          : w * 0.5;
      const circleCenterPy = yToPx(eff.verticalShift);
      const orbitRadiusPx = eff.amplitude * pxPerUnit;

      const axisX = showGraphZone
        ? Math.max(circleCx + orbitRadiusPx + 58, w * 0.375)
        : circleCx + orbitRadiusPx + 98;

      const graphLeft = axisX + 28;
      const graphRight = w - 44;
      const graphW = Math.max(120, graphRight - graphLeft);
      graphBoundsRef.current = { x0: graphLeft, x1: graphRight, y0: safeTop, y1: safeBottom };

      const tToGraphX = (tSec: number) => graphLeft + (tSec / safeDurationSec) * graphW;

      // Delicate millimeter architectural grid
      const gridStep = Math.max(24, pxPerUnit * 0.5);
      ctx.strokeStyle = 'rgba(24, 22, 19, 0.055)';
      ctx.lineWidth = 1;
      for (let gx = circleCx % gridStep; gx < w; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = centerY % gridStep; gy < h; gy += gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // ──────────────────────────────────────────────────────────────────
      // 1. STAGE 2 EDITORIAL TRACKING RETICLE (when in capture demo mode)
      // ──────────────────────────────────────────────────────────────────
      if (vs.stage === 'capture') {
        const frameW = Math.min(w * 0.54, 540);
        const frameH = Math.min(safeBottom - safeTop + 26, 420);
        const fx = circleCx - frameW / 2;
        const fy = centerY - frameH / 2;

        ctx.save();
        ctx.strokeStyle = 'rgba(24, 22, 19, 0.16)';
        ctx.lineWidth = 1;
        ctx.strokeRect(fx, fy, frameW, frameH);

        // Architectural crop marks
        const cLen = 14;
        ctx.strokeStyle = RISO.ink;
        ctx.lineWidth = 1.5;
        [
          [fx, fy, 1, 1],
          [fx + frameW, fy, -1, 1],
          [fx, fy + frameH, 1, -1],
          [fx + frameW, fy + frameH, -1, -1],
        ].forEach(([x, y, dx, dy]) => {
          ctx.beginPath();
          ctx.moveTo(x + dx * cLen, y);
          ctx.lineTo(x, y);
          ctx.lineTo(x, y + dy * cLen);
          ctx.stroke();
        });

        ctx.fillStyle = RISO.ink;
        ctx.font = '700 13px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('OPTICAL TRACKER · 60 FPS · PRATT CIRCLE FIT', fx + 14, fy + 24);
        ctx.textAlign = 'right';
        ctx.fillStyle = RISO.emerald;
        ctx.fillText(`R² = ${(tr.fittedModel.rSquared ?? 0.998).toFixed(4)}`, fx + frameW - 14, fy + 24);
        ctx.restore();
      }

      // ──────────────────────────────────────────────────────────────────
      // 2. REFERENCE DATUMS (y = 0 & Midline y = C)
      // ──────────────────────────────────────────────────────────────────
      if (Math.abs(eff.verticalShift) > 0.04) {
        const zeroPy = yToPx(0);
        ctx.save();
        ctx.strokeStyle = 'rgba(24, 22, 19, 0.2)';
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.moveTo(circleCx - orbitRadiusPx - 24, zeroPy);
        ctx.lineTo(showGraphZone ? graphRight : axisX + 24, zeroPy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = '#2D2924';
        ctx.font = '600 12px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('h = 0', circleCx - orbitRadiusPx - 22, zeroPy - 6);
        ctx.restore();
      }

      // Midline (y = C) horizontal guide
      ctx.save();
      ctx.strokeStyle =
        vs.highlight.kind === 'vertical-shift'
          ? RISO.ochre
          : 'rgba(24, 22, 19, 0.18)';
      ctx.lineWidth = vs.highlight.kind === 'vertical-shift' ? 1.8 : 1;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(circleCx - orbitRadiusPx * xScaleFactor - 18, circleCenterPy);
      ctx.lineTo(showGraphZone ? graphRight : axisX + 22, circleCenterPy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // ──────────────────────────────────────────────────────────────────
      // 3. ARCHITECTURAL FERRIS WHEEL / GEOMETRIC ORBIT
      // ──────────────────────────────────────────────────────────────────
      // Always clockwise convention: θ=0 at 9 o'clock, rising CW (9->12->3->6) with positive h = A sin(Bt+C) + D
      const cwSign = -1;
      const ballX = circleCx + cwSign * motion.x * pxPerUnit * xScaleFactor;
      const ballY = yToPx(motion.y);

      // Ghost 1× circle when A or C changes
      if (
        vs.layers.showBaselineGhostOverlay &&
        (Math.abs(vs.simOverrides.amplitudeScale - 1) > 0.02 ||
          Math.abs(vs.simOverrides.verticalShiftOffset) > 0.02)
      ) {
        const baseR = eff.baseline.amplitude * pxPerUnit;
        const baseCy = yToPx(eff.baseline.verticalShift);
        ctx.save();
        ctx.strokeStyle = 'rgba(124, 58, 237, 0.35)';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.ellipse(circleCx, baseCy, Math.max(1.5, baseR * xScaleFactor), baseR, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      const isLanyardCapture = vs.stage === 'capture';
      const showFerris = mode === 'ferris' && !isLanyardCapture;

      if (showFerris && vs.layers.showTrajectory) {
        // Ground datum line anchored neatly beneath the wheel (y = C - A - margin)
        const groundPy = yToPx(eff.verticalShift - eff.amplitude) + 20;
        const legSpan = Math.max(26, orbitRadiusPx * 0.62 * xScaleFactor);

        // Ground datum hairline + architectural hatching
        ctx.save();
        ctx.strokeStyle = 'rgba(24, 22, 19, 0.34)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(circleCx - orbitRadiusPx - 20, groundPy);
        ctx.lineTo(circleCx + orbitRadiusPx + 20, groundPy);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(24, 22, 19, 0.16)';
        ctx.lineWidth = 1;
        for (let hx = circleCx - orbitRadiusPx - 14; hx <= circleCx + orbitRadiusPx + 14; hx += 10) {
          ctx.beginPath();
          ctx.moveTo(hx, groundPy);
          ctx.lineTo(hx - 5, groundPy + 6);
          ctx.stroke();
        }

        // Grounded A-frame support legs behind the wheel
        ctx.strokeStyle = 'rgba(24, 22, 19, 0.38)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(circleCx - legSpan, groundPy);
        ctx.lineTo(circleCx, circleCenterPy);
        ctx.lineTo(circleCx + legSpan, groundPy);
        ctx.stroke();

        // Delicate A-frame cross brace
        const braceY = circleCenterPy + (groundPy - circleCenterPy) * 0.68;
        const braceSpan = legSpan * 0.68;
        ctx.strokeStyle = 'rgba(24, 22, 19, 0.2)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(circleCx - braceSpan, braceY);
        ctx.lineTo(circleCx + braceSpan, braceY);
        ctx.stroke();

        // 16 rotating structural spokes (rotating clockwise when cwSign === -1)
        const spokeCount = 16;
        ctx.strokeStyle = 'rgba(28, 78, 216, 0.24)';
        ctx.lineWidth = 1;
        for (let s = 0; s < spokeCount; s++) {
          const a = motion.angleRad + (s / spokeCount) * Math.PI * 2;
          const sx = circleCx + cwSign * orbitRadiusPx * Math.cos(a) * xScaleFactor;
          const sy = circleCenterPy - orbitRadiusPx * Math.sin(a);
          ctx.beginPath();
          ctx.moveTo(circleCx, circleCenterPy);
          ctx.lineTo(sx, sy);
          ctx.stroke();
        }

        // Double rim truss (outer + inner structural rings)
        ctx.strokeStyle = RISO.cobalt;
        ctx.lineWidth = 2.8;
        ctx.beginPath();
        ctx.ellipse(
          circleCx,
          circleCenterPy,
          Math.max(1.5, orbitRadiusPx * xScaleFactor),
          orbitRadiusPx,
          0,
          0,
          Math.PI * 2
        );
        ctx.stroke();

        const innerR = orbitRadiusPx * 0.9;
        ctx.strokeStyle = 'rgba(28, 78, 216, 0.45)';
        ctx.lineWidth = 1.1;
        ctx.beginPath();
        ctx.ellipse(
          circleCx,
          circleCenterPy,
          Math.max(1.2, innerR * xScaleFactor),
          innerR,
          0,
          0,
          Math.PI * 2
        );
        ctx.stroke();

        // Center hub axle
        ctx.fillStyle = RISO.paper;
        ctx.strokeStyle = RISO.ink;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(circleCx, circleCenterPy, 5.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // 11 secondary upright passenger capsules spaced evenly around rim
        const capsuleCount = 12;
        for (let c = 1; c < capsuleCount; c++) {
          const a = motion.angleRad + (c / capsuleCount) * Math.PI * 2;
          const cxPos = circleCx + cwSign * orbitRadiusPx * Math.cos(a) * xScaleFactor;
          const cyPos = circleCenterPy - orbitRadiusPx * Math.sin(a);
          ctx.fillStyle = RISO.paper;
          ctx.strokeStyle = 'rgba(24, 22, 19, 0.48)';
          ctx.lineWidth = 1.15;
          ctx.beginPath();
          ctx.roundRect(cxPos - 5, cyPos - 4.5, 10, 9, 4);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      } else {
        // Pure Geometric Orbit Mode
        ctx.strokeStyle = 'rgba(24, 22, 19, 0.28)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(circleCx - 7, circleCenterPy);
        ctx.lineTo(circleCx + 7, circleCenterPy);
        ctx.moveTo(circleCx, circleCenterPy - 7);
        ctx.lineTo(circleCx, circleCenterPy + 7);
        ctx.stroke();

        if (vs.layers.showTrajectory) {
          ctx.save();
          ctx.strokeStyle = RISO.cobalt;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.ellipse(
            circleCx,
            circleCenterPy,
            Math.max(1.5, orbitRadiusPx * xScaleFactor),
            orbitRadiusPx,
            0,
            0,
            Math.PI * 2
          );
          ctx.stroke();
          ctx.restore();
        }
      }

      // Angular arc sector (sweeps clockwise from 9 o'clock when cwSign === -1)
      if (xScaleFactor > 0.35) {
        const wrappedAngle = ((motion.angleRad % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        const arcR = Math.min(32, orbitRadiusPx * 0.32);
        ctx.save();
        ctx.fillStyle =
          vs.highlight.kind === 'one-revolution'
            ? 'rgba(28, 78, 216, 0.2)'
            : 'rgba(28, 78, 216, 0.08)';
        ctx.strokeStyle = 'rgba(28, 78, 216, 0.6)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(circleCx, circleCenterPy);
        if (cwSign === -1) {
          ctx.arc(circleCx, circleCenterPy, arcR, Math.PI, Math.PI + wrappedAngle, false);
        } else {
          ctx.arc(circleCx, circleCenterPy, arcR, 0, -wrappedAngle, true);
        }
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Subtle motion trail behind ball (in Geometry mode)
      if (vs.layers.showTrajectory && mode === 'geometry') {
        const trailSteps = 16;
        for (let i = 1; i <= trailSteps; i++) {
          const dt = (i / trailSteps) * 0.38;
          const pastT = Math.max(0, vs.currentTimeSec - dt);
          const pm = evaluateMotionAtTime(tr, vs, pastT);
          const px = circleCx + cwSign * pm.x * pxPerUnit * xScaleFactor;
          const py = yToPx(pm.y);
          const alpha = (1 - i / trailSteps) * 0.32;
          ctx.fillStyle = `rgba(230, 59, 46, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, 4 * (1 - i / trailSteps) + 1, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Radius vector from hub to hero capsule / ball
      ctx.save();
      ctx.strokeStyle =
        vs.highlight.kind === 'amplitude' ? RISO.emerald : RISO.vermilion;
      ctx.lineWidth = vs.highlight.kind === 'amplitude' ? 2.8 : 1.8;
      ctx.beginPath();
      ctx.moveTo(circleCx, circleCenterPy);
      ctx.lineTo(ballX, ballY);
      ctx.stroke();
      ctx.restore();

      // Equal-time strobe dots pinned around the circle (equidistant!)
      // In Stage 4 (Cluster), stamp dots LIVE as currentTimeSec reaches d.t during the first revolution.
      if (vs.layers.showStrobeDots) {
        const dtStep = eff.baseline.period / 12;
        const cycleDots = strobeDots.filter((d) => {
          if (d.t >= eff.period - 1e-3) return false;
          if (vs.stage === 'cluster' && vs.currentTimeSec < eff.period - 0.01) {
            return d.t <= vs.currentTimeSec + 0.01;
          }
          return true;
        });
        const modT = eff.period > 1e-3 ? vs.currentTimeSec % eff.period : 0;
        cycleDots.forEach((d) => {
          const dx = circleCx + cwSign * d.x * pxPerUnit * xScaleFactor;
          const dy = yToPx(d.y);
          const isNearCurrent = Math.abs(d.t - modT) < dtStep * 0.6;
          ctx.fillStyle = isNearCurrent ? RISO.vermilion : RISO.ochre;
          ctx.beginPath();
          ctx.arc(dx, dy, isNearCurrent ? 4.4 : 3.2, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      // Hero Vermilion Capsule (Ferris mode), Tracked Netted Ball on Lanyard (Stage 2), or Ball (Geometry)
      ctx.save();
      if (isLanyardCapture) {
        // Center hand-pivot ring
        ctx.fillStyle = RISO.paper;
        ctx.strokeStyle = RISO.ink;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(circleCx, circleCenterPy, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        // Sleek lanyard tether line from pivot to netted ball
        ctx.strokeStyle = '#2D2924';
        ctx.lineWidth = 2.4;
        ctx.beginPath();
        ctx.moveTo(circleCx, circleCenterPy);
        ctx.lineTo(ballX, ballY);
        ctx.stroke();

        // Netted ball body + subtle mesh cross-hatch + red optical crosshair reticle
        ctx.fillStyle = '#0D8A65';
        ctx.beginPath();
        ctx.arc(ballX, ballY, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#181613';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(ballX - 7, ballY - 6);
        ctx.lineTo(ballX + 7, ballY + 6);
        ctx.moveTo(ballX + 7, ballY - 6);
        ctx.lineTo(ballX - 7, ballY + 6);
        ctx.stroke();

        // Red optical crosshair reticle
        ctx.strokeStyle = RISO.vermilion;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(ballX, ballY, 17, 0, Math.PI * 2);
        ctx.moveTo(ballX - 22, ballY);
        ctx.lineTo(ballX - 13, ballY);
        ctx.moveTo(ballX + 13, ballY);
        ctx.lineTo(ballX + 22, ballY);
        ctx.moveTo(ballX, ballY - 22);
        ctx.lineTo(ballX, ballY - 13);
        ctx.moveTo(ballX, ballY + 13);
        ctx.lineTo(ballX, ballY + 22);
        ctx.stroke();
      } else if (showFerris) {
        // Subtle warm halo
        ctx.fillStyle = 'rgba(230, 59, 46, 0.14)';
        ctx.beginPath();
        ctx.arc(ballX, ballY, 15, 0, Math.PI * 2);
        ctx.fill();

        // Upright architectural capsule centered strictly at (ballX, ballY)
        ctx.fillStyle = RISO.vermilion;
        ctx.strokeStyle = RISO.ink;
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.roundRect(ballX - 9, ballY - 7, 18, 14, 6);
        ctx.fill();
        ctx.stroke();

        // Crisp panoramic window slit
        ctx.fillStyle = '#FFF9F0';
        ctx.beginPath();
        ctx.roundRect(ballX - 5.5, ballY - 3, 11, 4.5, 2);
        ctx.fill();
      } else {
        ctx.strokeStyle = 'rgba(230, 59, 46, 0.45)';
        ctx.lineWidth = 1.4;
        ctx.beginPath();
        ctx.arc(ballX, ballY, 12, 0, Math.PI * 2);
        ctx.stroke();

        ctx.fillStyle = RISO.vermilion;
        ctx.beginPath();
        ctx.arc(ballX, ballY, 6.8, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Subtle architectural caption below orbit / wheel
      ctx.fillStyle = '#2B2723';
      ctx.font = '700 13px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        isLanyardCapture
          ? 'TRACKED NETTED BALL ON LANYARD · EQUAL Δt'
          : edgeCollapse > 0.5
            ? 'EDGE-ON VIEW · 1D VERTICAL'
            : showFerris
              ? 'SINGAPORE FLYER MODEL · EQUAL Δt'
              : 'CIRCULAR ORBIT · EQUAL Δt',
        circleCx,
        Math.min(safeBottom + 28, circleCenterPy + orbitRadiusPx + (showFerris ? 42 : 34))
      );

      // ──────────────────────────────────────────────────────────────────
      // 4. VERTICAL NUMBER LINE + PROJECTION BEAM + DOT CLUSTERING
      // ──────────────────────────────────────────────────────────────────
      if (showVerticalAxis) {
        const axisTop = yToPx(eff.verticalShift + eff.amplitude) - 22;
        const axisBot = yToPx(eff.verticalShift - eff.amplitude) + 22;

        ctx.strokeStyle = 'rgba(24, 22, 19, 0.42)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(axisX, axisTop);
        ctx.lineTo(axisX, axisBot);
        ctx.stroke();

        const maxPy = yToPx(eff.verticalShift + eff.amplitude);
        const minPy = yToPx(eff.verticalShift - eff.amplitude);
        const maxVal = eff.verticalShift + eff.amplitude;
        const minVal = eff.verticalShift - eff.amplitude;
        const fmt = (v: number) => `${v > 0.005 ? '+' : ''}${v.toFixed(1)}`;
        [
          { py: maxPy, label: fmt(maxVal) },
          { py: circleCenterPy, label: fmt(eff.verticalShift) },
          { py: minPy, label: fmt(minVal) },
        ].forEach(({ py, label }) => {
          ctx.strokeStyle = 'rgba(24, 22, 19, 0.45)';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.moveTo(axisX - 5, py);
          ctx.lineTo(axisX + 5, py);
          ctx.stroke();

          ctx.fillStyle = '#2B2723';
          ctx.font = '700 12.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'right';
          ctx.fillText(label, axisX - 10, py + 4);
        });

        // Extrema clustering highlight (text callouts only revealed when explicitly highlighted)
        if (vs.highlight.kind === 'extrema-clustering' || vs.stage === 'cluster') {
          const glowAlpha = vs.highlight.kind === 'extrema-clustering' ? 0.22 : 0.1;
          ctx.fillStyle = `rgba(217, 138, 0, ${glowAlpha})`;
          ctx.beginPath();
          ctx.roundRect(axisX - 15, maxPy - 14, 30, 34, 9);
          ctx.roundRect(axisX - 15, minPy - 20, 30, 34, 9);
          ctx.fill();

          if (vs.highlight.kind === 'extrema-clustering' && !showGraphZone) {
            ctx.fillStyle = RISO.ochre;
            ctx.font = '700 13.5px "Plus Jakarta Sans", sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText('← Clustered (slow v_h ≈ 0)', axisX + 26, maxPy + 4);
            ctx.fillText('← Spread out (fast max |v_h|)', axisX + 26, circleCenterPy + 4);
            ctx.fillText('← Clustered (slow v_h ≈ 0)', axisX + 26, minPy + 4);
          }
        }

        if (vs.highlight.kind === 'midpoint-spread') {
          ctx.fillStyle = 'rgba(28, 78, 216, 0.14)';
          ctx.beginPath();
          ctx.roundRect(axisX - 16, circleCenterPy - 34, 32, 68, 10);
          ctx.fill();
        }

        // Crisp Riso Vermilion horizontal projection beam
        ctx.save();
        ctx.strokeStyle = RISO.vermilion;
        ctx.lineWidth = 2.2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(ballX, ballY);
        ctx.lineTo(axisX, ballY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Pinned equal-time strobe dots on vertical axis (live-stamped in Stage 4)
        if (vs.layers.showStrobeDots) {
          const cycleDots = strobeDots.filter((d) => {
            if (d.t >= eff.period - 1e-3) return false;
            if (vs.stage === 'cluster' && vs.currentTimeSec < eff.period - 0.01) {
              return d.t <= vs.currentTimeSec + 0.01;
            }
            return true;
          });
          cycleDots.forEach((d) => {
            const dy = yToPx(d.y);
            ctx.fillStyle = RISO.ochre;
            ctx.beginPath();
            ctx.arc(axisX, dy, 3.8, 0, Math.PI * 2);
            ctx.fill();
          });
        }

        // Live vertical velocity vector v_y
        if (vs.layers.showVelocityVector) {
          const maxVy = Math.max(0.5, eff.amplitude * Math.abs(eff.angularSpeed));
          const arrowLen = (motion.vy / maxVy) * Math.min(72, orbitRadiusPx * 0.65);
          const arrowX = axisX + 16;

          ctx.save();
          ctx.strokeStyle = RISO.vermilion;
          ctx.fillStyle = RISO.vermilion;
          ctx.lineWidth = 2.5;

          if (Math.abs(arrowLen) > 4) {
            const tipY = ballY - arrowLen;
            ctx.beginPath();
            ctx.moveTo(arrowX, ballY);
            ctx.lineTo(arrowX, tipY);
            ctx.stroke();

            const dir = arrowLen > 0 ? -1 : 1;
            ctx.beginPath();
            ctx.moveTo(arrowX, tipY);
            ctx.lineTo(arrowX - 4.5, tipY - dir * 7.5);
            ctx.lineTo(arrowX + 4.5, tipY - dir * 7.5);
            ctx.closePath();
            ctx.fill();
          } else {
            ctx.beginPath();
            ctx.arc(arrowX, ballY, 4.2, 0, Math.PI * 2);
            ctx.stroke();
          }

          if (!showGraphZone) {
            ctx.font = '700 12.5px "JetBrains Mono", monospace';
            ctx.textAlign = 'left';
            ctx.fillText(`v_h = ${motion.vy.toFixed(1)}`, arrowX + 10, ballY + 4);
          }
          ctx.restore();
        }

        // Gliding vertical projection dot
        ctx.save();
        ctx.fillStyle = RISO.vermilion;
        ctx.beginPath();
        ctx.arc(axisX, ballY, 6, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = RISO.paper;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // In Stage 3 (Project), render a crisp live numeric height readout gliding beside the dot
        if (vs.stage === 'project' && !showGraphZone) {
          ctx.fillStyle = RISO.vermilion;
          ctx.font = '700 14.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'left';
          const hSign = motion.y >= 0 ? '+' : '−';
          ctx.fillText(
            `h = ${hSign}${Math.abs(motion.y).toFixed(1)} ${tr.unitLabel}`,
            axisX + 16,
            ballY + 5
          );
        }
        ctx.restore();

        // Axis title
        ctx.fillStyle = RISO.ink;
        ctx.font = '700 13.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        ctx.fillText('HEIGHT h', axisX, axisTop - 12);
      }

      // ──────────────────────────────────────────────────────────────────
      // 5. TIME-HEIGHT GRAPH ZONE (Stages 5, 6, 7)
      // ──────────────────────────────────────────────────────────────────
      if (showGraphZone) {
        const unspool = Math.max(0, Math.min(1, vs.unspoolProgress));

        const timeAxisY = yToPx(0);
        ctx.strokeStyle = 'rgba(24, 22, 19, 0.34)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.moveTo(graphLeft, timeAxisY);
        ctx.lineTo(graphRight, timeAxisY);
        ctx.stroke();

        ctx.fillStyle = '#2B2723';
        ctx.font = '700 12.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        for (let tTick = 0; tTick <= safeDurationSec + 0.01; tTick += 1) {
          const tx = tToGraphX(tTick);
          ctx.strokeStyle = 'rgba(24, 22, 19, 0.3)';
          ctx.beginPath();
          ctx.moveTo(tx, timeAxisY - 5);
          ctx.lineTo(tx, timeAxisY + 5);
          ctx.stroke();
          ctx.fillText(`${tTick.toFixed(0)}s`, tx, timeAxisY + 20);
        }

        // One-cycle highlight band
        if (vs.highlight.kind === 'one-cycle' || vs.highlight.kind === 'period-comparison') {
          const xStart = tToGraphX(0);
          const xEndEff = tToGraphX(Math.min(safeDurationSec, eff.period));
          ctx.save();
          ctx.fillStyle = 'rgba(13, 138, 101, 0.08)';
          ctx.fillRect(xStart, safeTop + 14, xEndEff - xStart, safeBottom - safeTop - 24);
          ctx.strokeStyle = RISO.emerald;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(xStart, safeTop + 22);
          ctx.lineTo(xEndEff, safeTop + 22);
          ctx.stroke();
          ctx.fillStyle = RISO.emerald;
          ctx.font = '700 13px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`1 cycle T = ${eff.period.toFixed(2)}s`, (xStart + xEndEff) / 2, safeTop + 16);

          if (vs.layers.showBaselineGhostOverlay && Math.abs(eff.period - eff.baseline.period) > 0.05) {
            const xEndBase = tToGraphX(Math.min(safeDurationSec, eff.baseline.period));
            ctx.strokeStyle = RISO.plum;
            ctx.lineWidth = 1.6;
            ctx.setLineDash([5, 4]);
            ctx.beginPath();
            ctx.moveTo(xStart, safeTop + 38);
            ctx.lineTo(xEndBase, safeTop + 38);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = RISO.plum;
            ctx.fillText(
              `1× baseline T₀ = ${eff.baseline.period.toFixed(2)}s`,
              (xStart + xEndBase) / 2,
              safeTop + 54
            );
          }
          ctx.restore();
        }

        // 1× Baseline Ghost Overlay (Riso Plum)
        if (vs.layers.showBaselineGhostOverlay) {
          ctx.save();
          ctx.strokeStyle = 'rgba(124, 58, 237, 0.58)';
          ctx.lineWidth = 2.4;
          ctx.setLineDash([7, 5]);
          ctx.beginPath();
          const steps = 180;
          for (let i = 0; i <= steps; i++) {
            const t = (i / steps) * safeDurationSec;
            const y =
              eff.baseline.amplitude * Math.sin(eff.baseline.angularSpeed * t + eff.baseline.phase) +
              eff.baseline.verticalShift;
            const px = tToGraphX(t);
            const py = yToPx(y);
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.fillStyle = RISO.plum;
          ctx.font = '700 12.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'right';
          ctx.fillText('--- 1× Baseline Ghost', graphRight, safeBottom - 8);
          ctx.restore();
        }

        // Student Stage 1 Prediction Overlay (Riso Vermilion dashed)
        if (vs.layers.showStudentPrediction && pred.length > 2) {
          ctx.save();
          ctx.strokeStyle = 'rgba(230, 59, 46, 0.58)';
          ctx.lineWidth = 1.9;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          pred.forEach((p, idx) => {
            const px = graphLeft + p.tNorm * graphW;
            const py = yToPx(eff.verticalShift + p.yNorm * eff.amplitude);
            if (idx === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          });
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = RISO.vermilion;
          ctx.font = '700 12.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'right';
          ctx.fillText('--- Your Stage 1 Prediction', graphRight, safeBottom - 26);
          ctx.restore();
        }

        // Signature Stage 5 Two-Phase Unspooling Choreography:
        // Phase 1 (0.00 -> 0.55): strobe dots glide smoothly to 100% exact final targetX
        // Phase 2 (0.55 -> 1.00): emerald curve threads dead-center through the landed dots
        if (vs.layers.showStrobeDots) {
          const dotGlide = Math.min(1, unspool / 0.55);
          const eased = 1 - Math.pow(1 - dotGlide, 3);
          strobeDots.forEach((d) => {
            const targetX = tToGraphX(d.t);
            const dotY = yToPx(d.y);
            const currentX = axisX + (targetX - axisX) * eased;

            const isPastPlayhead = d.t <= vs.currentTimeSec + 0.02;
            ctx.fillStyle = isPastPlayhead ? RISO.ochre : 'rgba(217, 138, 0, 0.48)';
            ctx.beginPath();
            ctx.arc(currentX, dotY, isPastPlayhead ? 4.4 : 3.2, 0, Math.PI * 2);
            ctx.fill();
          });
        }

        // Riso Emerald Curve (threads through landed dots during Phase 2: 0.55 -> 1.00)
        if (vs.layers.showSineCurve) {
          const curveReveal = Math.max(0, Math.min(1, (unspool - 0.55) / 0.45));
          if (curveReveal > 0.01) {
            ctx.save();
            ctx.strokeStyle = RISO.emerald;
            ctx.lineWidth = 3.5;
            ctx.beginPath();
            const steps = 220;
            const maxStep = Math.floor(steps * curveReveal);
            for (let i = 0; i <= maxStep; i++) {
              const t = (i / steps) * safeDurationSec;
              // In Stage 5 (construct) with measured data, thread directly through evaluateMotionAtTime so every dot is 0.0px dead-center!
              const useExactMeasured = vs.stage === 'construct' && !eff.isSimulated;
              const yVal =
                !useExactMeasured && (vs.layers.showFittedModel || eff.isSimulated)
                  ? eff.amplitude * Math.sin(eff.angularSpeed * t + eff.phase) + eff.verticalShift
                  : evaluateMotionAtTime(tr, vs, t).y;
              const px = tToGraphX(t);
              const py = yToPx(yVal);
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();
            ctx.restore();
          }
        }

        // Playhead cursor + live point on graph
        if (unspool > 0.35) {
          const playX = tToGraphX(vs.currentTimeSec);
          const playY = yToPx(motion.y);

          ctx.strokeStyle = 'rgba(24, 22, 19, 0.16)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(playX, safeTop + 10);
          ctx.lineTo(playX, safeBottom - 10);
          ctx.stroke();

          ctx.strokeStyle = 'rgba(230, 59, 46, 0.32)';
          ctx.setLineDash([3, 4]);
          ctx.beginPath();
          ctx.moveTo(axisX, playY);
          ctx.lineTo(playX, playY);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.save();
          ctx.fillStyle = RISO.emerald;
          ctx.strokeStyle = RISO.paper;
          ctx.lineWidth = 2;
          ctx.beginPath();
          ctx.arc(playX, playY, 6, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
          ctx.restore();

          // Stage 6: Interactive Tangent-Slope Probe / Gradient Lens
          if (vs.layers.showSlopeProbe || vs.stage === 'explain') {
            const slope = motion.vy;
            const maxVy = Math.max(0.5, eff.amplitude * Math.abs(eff.angularSpeed));
            const pxPerSec = graphW / safeDurationSec;
            const pixelSlope = -(slope * pxPerUnit) / pxPerSec;
            const halfLenPx = 56;
            const angle = Math.atan(pixelSlope);
            const dx = Math.cos(angle) * halfLenPx;
            const dy = Math.sin(angle) * halfLenPx;

            ctx.save();
            ctx.strokeStyle = 'rgba(230, 59, 46, 0.45)';
            ctx.fillStyle = 'rgba(230, 59, 46, 0.07)';
            ctx.lineWidth = 1.4;
            ctx.beginPath();
            ctx.arc(playX, playY, 34, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Bold Riso Vermilion tangent line
            ctx.strokeStyle = RISO.vermilion;
            ctx.lineWidth = 3.2;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(playX - dx, playY - dy);
            ctx.lineTo(playX + dx, playY + dy);
            ctx.stroke();

            const absRatio = Math.abs(slope) / maxVy;
            const badgeText =
              absRatio < 0.12
                ? 'FLAT (slope ≈ 0, v_h ≈ 0)'
                : absRatio > 0.82
                  ? `STEEPEST (max |v_h| = ${Math.abs(slope).toFixed(1)})`
                  : `slope = ${slope >= 0 ? '+' : '−'}${Math.abs(slope).toFixed(1)} · v_h = ${slope >= 0 ? '+' : '−'}${Math.abs(slope).toFixed(1)}`;
            ctx.font = '700 13px "JetBrains Mono", monospace';
            const badgeW = Math.ceil(ctx.measureText(badgeText).width) + 18;
            const bx = Math.min(graphRight - badgeW - 4, Math.max(graphLeft + 6, playX - badgeW / 2));
            const by = playY < centerY ? playY + 42 : playY - 62;
            ctx.fillStyle = 'rgba(247, 243, 234, 0.96)';
            ctx.strokeStyle = 'rgba(230, 59, 46, 0.35)';
            ctx.lineWidth = 1.1;
            ctx.beginPath();
            ctx.roundRect(bx, by, badgeW, 27, 6);
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = RISO.vermilion;
            ctx.textAlign = 'left';
            ctx.fillText(badgeText, bx + 9, by + 18);
            ctx.restore();
          }
        }

        if (vs.highlight.kind === 'amplitude') {
          const bx = graphLeft + graphW * 0.25;
          const yMid = yToPx(eff.verticalShift);
          const yTop = yToPx(eff.verticalShift + eff.amplitude);
          ctx.save();
          ctx.strokeStyle = RISO.emerald;
          ctx.lineWidth = 2.2;
          ctx.beginPath();
          ctx.moveTo(bx, yMid);
          ctx.lineTo(bx, yTop);
          ctx.stroke();
          ctx.fillStyle = RISO.emerald;
          ctx.font = '600 11.5px "JetBrains Mono", monospace';
          ctx.textAlign = 'left';
          ctx.fillText(`A = ${eff.amplitude.toFixed(1)} ${tr.unitLabel}`, bx + 8, (yMid + yTop) / 2 + 4);
          ctx.restore();
        }
      }

      // ──────────────────────────────────────────────────────────────────
      // 6. CONSISTENT TOP-LEFT GUIDING QUESTION + GEMINI COACH PROMPT (Stages 3–7)
      // ──────────────────────────────────────────────────────────────────
      const STAGE_GUIDING_QUESTIONS: Partial<Record<VisualState['stage'], string>> = {
        project:
          'Watch only the red dot on the vertical line — how does its up-and-down motion change as the wheel spins steadily?',
        cluster:
          'A dot stamps every equal tick of time. Why do the dots bunch up at the top and bottom, yet spread apart in the middle?',
        construct:
          'Slide the dots out along time — why do they form a smooth wave instead of straight zigzag lines?',
        explain:
          'Compare Peak, Midline, and Trough — how does vertical speed v_h control how flat or steep the curve is?',
        experiment:
          'Try doubling spin speed B, or changing radius A and hub height D — how does each one change the wave and period T?',
      };

      const topQuestion = vs.highlight.annotation || STAGE_GUIDING_QUESTIONS[vs.stage];
      if (topQuestion) {
        ctx.save();
        ctx.font = '700 15px "Plus Jakarta Sans", sans-serif';
        const maxCalloutW = Math.min(470, Math.max(250, w * 0.44));
        const words = topQuestion.split(' ');
        const lines: string[] = [];
        let cur = '';
        for (const word of words) {
          const test = cur ? `${cur} ${word}` : word;
          if (ctx.measureText(test).width > maxCalloutW && cur) {
            lines.push(cur);
            cur = word;
          } else {
            cur = test;
          }
        }
        if (cur) lines.push(cur);

        ctx.fillStyle = RISO.vermilion;
        ctx.beginPath();
        ctx.arc(24, 24, 4.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = RISO.ink;
        ctx.textAlign = 'left';
        const shownLines = lines.slice(0, 2);
        shownLines.forEach((line, idx) => {
          ctx.fillText(line, 37, 29 + idx * 20);
        });

        // Line 2: Prompt students to explain their thinking to Gemini Coach
        const coachPromptY = 29 + shownLines.length * 20 + 2;
        ctx.font = '700 13px "Plus Jakarta Sans", sans-serif';
        ctx.fillStyle = RISO.vermilion;
        ctx.fillText(
          RECORDED_COACH
            ? 'Ask Gemini Coach on the right to hear its recorded answer →'
            : 'Hold [Space] to explain your thinking to Gemini Coach →',
          37,
          coachPromptY,
        );
        ctx.restore();
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  const handlePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const { x0, x1 } = graphBoundsRef.current;
    if (x >= x0 - 10 && x <= x1 + 10 && x1 > x0) {
      const frac = Math.max(0, Math.min(1, (x - x0) / (x1 - x0)));
      onSeekTime(frac * trial.durationSec);
    }
  };

  return (
    <canvas
      ref={canvasRef}
      onPointerDown={(e) => {
        draggingGraphRef.current = true;
        handlePointer(e);
      }}
      onPointerMove={(e) => {
        if (draggingGraphRef.current) handlePointer(e);
      }}
      onPointerUp={() => {
        draggingGraphRef.current = false;
      }}
      onPointerLeave={() => {
        draggingGraphRef.current = false;
      }}
      className="w-full h-full block cursor-pointer select-none"
    />
  );
};

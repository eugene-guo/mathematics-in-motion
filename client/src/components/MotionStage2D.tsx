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

interface MotionStage2DProps {
  trial: CapturedTrial;
  visualState: VisualState;
  studentPrediction: StudentPredictionPoint[];
  onSeekTime: (t: number) => void;
}

export const MotionStage2D: React.FC<MotionStage2DProps> = ({
  trial,
  visualState,
  studentPrediction,
  onSeekTime,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ trial, visualState, studentPrediction });
  stateRef.current = { trial, visualState, studentPrediction };

  // Smoothly animated edge-collapse factor (0 = 2d-front, 1 = 2d-edge)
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
      const { trial: tr, visualState: vs, studentPrediction: pred } = stateRef.current;
      const eff = getEffectiveModel(tr, vs);
      const motion = evaluateMotionAtTime(tr, vs, vs.currentTimeSec);
      const strobeDots = getEqualTimeStrobeDots(tr, vs, 12);

      // Lerp edge-on collapse smoothly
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

      // Deep obsidian studio radial background
      const bgGrad = ctx.createRadialGradient(w * 0.35, h * 0.45, 20, w * 0.5, h * 0.5, w * 0.8);
      bgGrad.addColorStop(0, '#0d1528');
      bgGrad.addColorStop(1, '#070b14');
      ctx.fillStyle = bgGrad;
      ctx.fillRect(0, 0, w, h);

      // Determine layout zones depending on whether the time-graph is shown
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

      // World-to-screen vertical scale: adapts cleanly to any physical unit (cm or normalized)
      const safeTop = 58;
      const safeBottom = h - 108;
      const centerY = (safeTop + safeBottom) / 2;
      const maxVisibleAmp = Math.max(
        eff.amplitude * 1.45,
        Math.abs(eff.verticalShift) + eff.amplitude + eff.amplitude * 0.38,
        1.0
      );
      const pxPerUnit = Math.min((safeBottom - safeTop) / (2 * maxVisibleAmp), 135);
      const safeDurationSec = Math.max(0.1, tr.durationSec);

      const yToPx = (yVal: number) => centerY - yVal * pxPerUnit;

      // Horizontal zone centers
      const circleCx = showGraphZone ? Math.max(175, w * 0.19) : showVerticalAxis ? w * 0.38 : w * 0.5;
      const circleCenterPy = yToPx(eff.verticalShift);
      const orbitRadiusPx = eff.amplitude * pxPerUnit;

      const axisX = showGraphZone
        ? Math.max(circleCx + orbitRadiusPx + 54, w * 0.36)
        : circleCx + orbitRadiusPx + 90;

      const graphLeft = axisX + 26;
      const graphRight = w - 42;
      const graphW = Math.max(120, graphRight - graphLeft);
      graphBoundsRef.current = { x0: graphLeft, x1: graphRight, y0: safeTop, y1: safeBottom };

      const tToGraphX = (tSec: number) => graphLeft + (tSec / safeDurationSec) * graphW;

      // Subtle background grid
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.05)';
      ctx.lineWidth = 1;
      const gridStep = pxPerUnit * 0.5;
      for (let gx = (circleCx % gridStep); gx < w; gx += gridStep) {
        ctx.beginPath();
        ctx.moveTo(gx, 0);
        ctx.lineTo(gx, h);
        ctx.stroke();
      }
      for (let gy = (centerY % gridStep); gy < h; gy += gridStep) {
        ctx.beginPath();
        ctx.moveTo(0, gy);
        ctx.lineTo(w, gy);
        ctx.stroke();
      }

      // ──────────────────────────────────────────────────────────────────
      // 1. STAGE 2 CAMERA VIEWPORT FRAME (when in capture stage)
      // ──────────────────────────────────────────────────────────────────
      if (vs.stage === 'capture') {
        const frameW = Math.min(w * 0.56, 560);
        const frameH = Math.min(safeBottom - safeTop + 20, 420);
        const fx = circleCx - frameW / 2;
        const fy = centerY - frameH / 2;

        ctx.save();
        ctx.fillStyle = 'rgba(9, 14, 26, 0.72)';
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.25)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.roundRect(fx, fy, frameW, frameH, 16);
        ctx.fill();
        ctx.stroke();

        // Camera corner reticles
        const cLen = 18;
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.75)';
        ctx.lineWidth = 2;
        const corners = [
          [fx + 14, fy + 14, 1, 1],
          [fx + frameW - 14, fy + 14, -1, 1],
          [fx + 14, fy + frameH - 14, 1, -1],
          [fx + frameW - 14, fy + frameH - 14, -1, -1],
        ];
        corners.forEach(([x, y, dx, dy]) => {
          ctx.beginPath();
          ctx.moveTo(x + dx * cLen, y);
          ctx.lineTo(x, y);
          ctx.lineTo(x, y + dy * cLen);
          ctx.stroke();
        });

        // Camera HUD label
        ctx.fillStyle = 'rgba(34, 211, 238, 0.9)';
        ctx.font = '600 11px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('● DEMO TRACKER · 60 FPS · HSV LOCK', fx + 24, fy + 34);
        ctx.fillStyle = 'rgba(148, 163, 184, 0.7)';
        ctx.textAlign = 'right';
        ctx.fillText(`R² = ${(tr.fittedModel.rSquared ?? 0.998).toFixed(4)}`, fx + frameW - 24, fy + 34);
        ctx.restore();
      }

      // ──────────────────────────────────────────────────────────────────
      // 2. CIRCULAR ORBIT ZONE (with smooth 2d-edge collapse!)
      // ──────────────────────────────────────────────────────────────────
      // Reference y = 0 horizontal dashed guide if verticalShift != 0
      if (Math.abs(eff.verticalShift) > 0.04) {
        const zeroPy = yToPx(0);
        ctx.save();
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
        ctx.setLineDash([4, 6]);
        ctx.beginPath();
        ctx.moveTo(circleCx - orbitRadiusPx - 22, zeroPy);
        ctx.lineTo(showGraphZone ? graphRight : axisX + 24, zeroPy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = 'rgba(148, 163, 184, 0.55)';
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'left';
        ctx.fillText('y = 0', circleCx - orbitRadiusPx - 20, zeroPy - 5);
        ctx.restore();
      }

      // Midline (y = C) horizontal guide
      ctx.save();
      ctx.strokeStyle =
        vs.highlight.kind === 'vertical-shift'
          ? 'rgba(52, 211, 153, 0.75)'
          : 'rgba(148, 163, 184, 0.22)';
      ctx.lineWidth = vs.highlight.kind === 'vertical-shift' ? 2 : 1;
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(circleCx - orbitRadiusPx * xScaleFactor - 18, circleCenterPy);
      ctx.lineTo(showGraphZone ? graphRight : axisX + 22, circleCenterPy);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();

      // Circle crosshair at center
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.32)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(circleCx - 8, circleCenterPy);
      ctx.lineTo(circleCx + 8, circleCenterPy);
      ctx.moveTo(circleCx, circleCenterPy - 8);
      ctx.lineTo(circleCx, circleCenterPy + 8);
      ctx.stroke();

      // Ghost 1× circle if amplitudeScale OR verticalShiftOffset changed
      if (
        vs.layers.showBaselineGhostOverlay &&
        (Math.abs(vs.simOverrides.amplitudeScale - 1) > 0.02 ||
          Math.abs(vs.simOverrides.verticalShiftOffset) > 0.02)
      ) {
        const baseR = eff.baseline.amplitude * pxPerUnit;
        const baseCy = yToPx(eff.baseline.verticalShift);
        ctx.save();
        ctx.strokeStyle = 'rgba(167, 139, 250, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([5, 5]);
        ctx.beginPath();
        ctx.ellipse(circleCx, baseCy, Math.max(1.5, baseR * xScaleFactor), baseR, 0, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Main luminous cyan circular orbit (or collapsed 1D slit in 2d-edge)
      if (vs.layers.showTrajectory) {
        ctx.save();
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
        ctx.lineWidth = 2;
        ctx.shadowColor = 'rgba(34, 211, 238, 0.35)';
        ctx.shadowBlur = 10;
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

      // Current ball coordinates on circle
      const ballX = circleCx + motion.x * pxPerUnit * xScaleFactor;
      const ballY = yToPx(motion.y);

      // Angular arc sector (in 2d-front)
      if (xScaleFactor > 0.35) {
        const wrappedAngle = ((motion.angleRad % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
        const arcR = Math.min(34, orbitRadiusPx * 0.34);
        ctx.save();
        ctx.fillStyle =
          vs.highlight.kind === 'one-revolution'
            ? 'rgba(34, 211, 238, 0.25)'
            : 'rgba(34, 211, 238, 0.12)';
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.65)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(circleCx, circleCenterPy);
        ctx.arc(circleCx, circleCenterPy, arcR, 0, -wrappedAngle, true);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.restore();
      }

      // Motion trail behind ball (last 0.45s)
      if (vs.layers.showTrajectory) {
        const trailSteps = 18;
        for (let i = 1; i <= trailSteps; i++) {
          const dt = (i / trailSteps) * 0.42;
          const pastT = Math.max(0, vs.currentTimeSec - dt);
          const pm = evaluateMotionAtTime(tr, vs, pastT);
          const px = circleCx + pm.x * pxPerUnit * xScaleFactor;
          const py = yToPx(pm.y);
          const alpha = (1 - i / trailSteps) * 0.45;
          ctx.fillStyle = `rgba(34, 211, 238, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(px, py, 4.5 * (1 - i / trailSteps) + 1, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Radius vector from center to ball
      ctx.save();
      ctx.strokeStyle =
        vs.highlight.kind === 'amplitude' ? '#34d399' : 'rgba(34, 211, 238, 0.85)';
      ctx.lineWidth = vs.highlight.kind === 'amplitude' ? 3 : 2;
      ctx.beginPath();
      ctx.moveTo(circleCx, circleCenterPy);
      ctx.lineTo(ballX, ballY);
      ctx.stroke();
      ctx.restore();

      // Equal-time strobe dots pinned around the circle (equidistant!)
      if (vs.layers.showStrobeDots) {
        const dtStep = eff.baseline.period / 12;
        const cycleDots = strobeDots.filter((d) => d.t < eff.period - 1e-3);
        const modT = eff.period > 1e-3 ? vs.currentTimeSec % eff.period : 0;
        cycleDots.forEach((d) => {
          const dx = circleCx + d.x * pxPerUnit * xScaleFactor;
          const dy = yToPx(d.y);
          const isNearCurrent = Math.abs(d.t - modT) < dtStep * 0.6;
          ctx.fillStyle = isNearCurrent ? '#fde68a' : 'rgba(251, 191, 36, 0.72)';
          ctx.beginPath();
          ctx.arc(dx, dy, isNearCurrent ? 5 : 3.4, 0, Math.PI * 2);
          ctx.fill();
        });
      }

      // Orbiting ball + reticle
      ctx.save();
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(ballX, ballY, 13, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#22d3ee';
      ctx.shadowColor = 'rgba(34, 211, 238, 0.95)';
      ctx.shadowBlur = 16;
      ctx.beginPath();
      ctx.arc(ballX, ballY, 7.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Zone label under circle
      ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
      ctx.font = '500 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        edgeCollapse > 0.5 ? 'Edge-On View (1D Vertical)' : 'Circular Orbit (Equal Δt)',
        circleCx,
        Math.min(safeBottom + 24, circleCenterPy + orbitRadiusPx + 30)
      );

      // ──────────────────────────────────────────────────────────────────
      // 3. VERTICAL NUMBER LINE + PROJECTION BEAM + DOT CLUSTERING
      // ──────────────────────────────────────────────────────────────────
      if (showVerticalAxis) {
        const axisTop = yToPx(eff.verticalShift + eff.amplitude) - 22;
        const axisBot = yToPx(eff.verticalShift - eff.amplitude) + 22;

        // Vertical axis line
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.48)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(axisX, axisTop);
        ctx.lineTo(axisX, axisBot);
        ctx.stroke();

        // Max / Mid / Min ticks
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
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.55)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(axisX - 6, py);
          ctx.lineTo(axisX + 6, py);
          ctx.stroke();

          ctx.fillStyle = 'rgba(148, 163, 184, 0.72)';
          ctx.font = '500 10px "JetBrains Mono", monospace';
          ctx.textAlign = 'right';
          ctx.fillText(label, axisX - 10, py + 3);
        });

        // Highlight clustering zones at extrema — only reveal text callouts when explicitly highlighted (no Stage 4 spoilers!)
        if (vs.highlight.kind === 'extrema-clustering' || vs.stage === 'cluster') {
          const glowAlpha = vs.highlight.kind === 'extrema-clustering' ? 0.28 : 0.1;
          ctx.fillStyle = `rgba(251, 191, 36, ${glowAlpha})`;
          ctx.beginPath();
          ctx.roundRect(axisX - 16, maxPy - 14, 32, 34, 10);
          ctx.roundRect(axisX - 16, minPy - 20, 32, 34, 10);
          ctx.fill();

          if (vs.highlight.kind === 'extrema-clustering' && !showGraphZone) {
            ctx.fillStyle = '#fbbf24';
            ctx.font = '600 11px Inter, sans-serif';
            ctx.textAlign = 'left';
            ctx.fillText('← Clustered (slow v_y ≈ 0)', axisX + 24, maxPy + 4);
            ctx.fillText('← Spread out (fast max |v_y|)', axisX + 24, circleCenterPy + 4);
            ctx.fillText('← Clustered (slow v_y ≈ 0)', axisX + 24, minPy + 4);
          }
        }

        if (vs.highlight.kind === 'midpoint-spread') {
          ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
          ctx.beginPath();
          ctx.roundRect(axisX - 18, circleCenterPy - 34, 36, 68, 12);
          ctx.fill();
        }

        // Luminous horizontal projection beam connecting circle ball -> vertical dot
        ctx.save();
        const beamGrad = ctx.createLinearGradient(ballX, ballY, axisX, ballY);
        beamGrad.addColorStop(0, 'rgba(34, 211, 238, 0.75)');
        beamGrad.addColorStop(1, 'rgba(251, 191, 36, 0.95)');
        ctx.strokeStyle = beamGrad;
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(ballX, ballY);
        ctx.lineTo(axisX, ballY);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();

        // Pinned equal-time strobe dots on vertical axis (visibly clustering at max/min!)
        if (vs.layers.showStrobeDots) {
          const cycleDots = strobeDots.filter((d) => d.t < eff.period - 1e-3);
          cycleDots.forEach((d) => {
            const dy = yToPx(d.y);
            ctx.fillStyle = 'rgba(251, 191, 36, 0.85)';
            ctx.beginPath();
            ctx.arc(axisX, dy, 4, 0, Math.PI * 2);
            ctx.fill();
          });
        }

        // Live vertical velocity vector v_y
        if (vs.layers.showVelocityVector) {
          const maxVy = Math.max(0.5, eff.amplitude * Math.abs(eff.angularSpeed));
          const arrowLen = (motion.vy / maxVy) * Math.min(72, orbitRadiusPx * 0.65);
          const arrowX = axisX + 16;

          ctx.save();
          ctx.strokeStyle = '#fb7185';
          ctx.fillStyle = '#fb7185';
          ctx.lineWidth = 3;
          ctx.shadowColor = 'rgba(251, 113, 133, 0.7)';
          ctx.shadowBlur = 10;

          if (Math.abs(arrowLen) > 4) {
            const tipY = ballY - arrowLen;
            ctx.beginPath();
            ctx.moveTo(arrowX, ballY);
            ctx.lineTo(arrowX, tipY);
            ctx.stroke();

            // Arrowhead
            const dir = arrowLen > 0 ? -1 : 1;
            ctx.beginPath();
            ctx.moveTo(arrowX, tipY);
            ctx.lineTo(arrowX - 5, tipY - dir * 8);
            ctx.lineTo(arrowX + 5, tipY - dir * 8);
            ctx.closePath();
            ctx.fill();
          } else {
            // Zero-velocity ring at extrema
            ctx.beginPath();
            ctx.arc(arrowX, ballY, 4.5, 0, Math.PI * 2);
            ctx.stroke();
          }

          ctx.shadowBlur = 0;
          ctx.font = '600 10px "JetBrains Mono", monospace';
          ctx.textAlign = 'left';
          ctx.fillText(`v_y = ${motion.vy.toFixed(2)}`, arrowX + 9, ballY + 3);
          ctx.restore();
        }

        // Gliding vertical dot
        ctx.save();
        ctx.fillStyle = '#fbbf24';
        ctx.shadowColor = 'rgba(251, 191, 36, 0.95)';
        ctx.shadowBlur = 16;
        ctx.beginPath();
        ctx.arc(axisX, ballY, 7, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();

        // Axis title
        ctx.fillStyle = 'rgba(251, 191, 36, 0.85)';
        ctx.font = '600 11px Inter, sans-serif';
        ctx.textAlign = 'center';
        ctx.fillText('Height y(t)', axisX, axisTop - 10);
      }

      // ──────────────────────────────────────────────────────────────────
      // 4. TIME-HEIGHT GRAPH ZONE (Stages 5, 6, 7)
      // ──────────────────────────────────────────────────────────────────
      if (showGraphZone) {
        const unspool = Math.max(0, Math.min(1, vs.unspoolProgress));

        // Time axis baseline
        const timeAxisY = yToPx(0);
        ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(graphLeft, timeAxisY);
        ctx.lineTo(graphRight, timeAxisY);
        ctx.stroke();

        // Time ticks
        ctx.fillStyle = 'rgba(148, 163, 184, 0.65)';
        ctx.font = '500 10px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        for (let tTick = 0; tTick <= tr.durationSec + 0.01; tTick += 1) {
          const tx = tToGraphX(tTick);
          ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
          ctx.beginPath();
          ctx.moveTo(tx, timeAxisY - 4);
          ctx.lineTo(tx, timeAxisY + 4);
          ctx.stroke();
          ctx.fillText(`${tTick.toFixed(0)}s`, tx, timeAxisY + 16);
        }

        // One-cycle highlight band (if highlighted)
        if (vs.highlight.kind === 'one-cycle' || vs.highlight.kind === 'period-comparison') {
          const xStart = tToGraphX(0);
          const xEndEff = tToGraphX(Math.min(tr.durationSec, eff.period));
          ctx.save();
          ctx.fillStyle = 'rgba(52, 211, 153, 0.09)';
          ctx.fillRect(xStart, safeTop + 10, xEndEff - xStart, safeBottom - safeTop - 20);
          ctx.strokeStyle = 'rgba(52, 211, 153, 0.65)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(xStart, safeTop + 18);
          ctx.lineTo(xEndEff, safeTop + 18);
          ctx.stroke();
          ctx.fillStyle = '#34d399';
          ctx.font = '600 11px "JetBrains Mono", monospace';
          ctx.textAlign = 'center';
          ctx.fillText(`1 cycle T = ${eff.period.toFixed(2)}s`, (xStart + xEndEff) / 2, safeTop + 12);

          if (vs.layers.showBaselineGhostOverlay && Math.abs(eff.period - eff.baseline.period) > 0.05) {
            const xEndBase = tToGraphX(Math.min(tr.durationSec, eff.baseline.period));
            ctx.strokeStyle = 'rgba(167, 139, 250, 0.75)';
            ctx.setLineDash([4, 4]);
            ctx.beginPath();
            ctx.moveTo(xStart, safeTop + 34);
            ctx.lineTo(xEndBase, safeTop + 34);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = '#a78bfa';
            ctx.fillText(
              `1× baseline T₀ = ${eff.baseline.period.toFixed(2)}s`,
              (xStart + xEndBase) / 2,
              safeTop + 47
            );
          }
          ctx.restore();
        }

        // 1× Baseline Ghost Overlay (soft violet)
        if (vs.layers.showBaselineGhostOverlay) {
          ctx.save();
          ctx.strokeStyle = 'rgba(167, 139, 250, 0.55)';
          ctx.lineWidth = 2.2;
          ctx.setLineDash([6, 5]);
          ctx.beginPath();
          const steps = 180;
          for (let i = 0; i <= steps; i++) {
            const t = (i / steps) * tr.durationSec;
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

          // Compact legend label at bottom-right (unobstructed by top-right Angular HUD)
          ctx.fillStyle = 'rgba(167, 139, 250, 0.9)';
          ctx.font = '500 10px "JetBrains Mono", monospace';
          ctx.textAlign = 'right';
          ctx.fillText('--- 1× Baseline Ghost', graphRight, safeBottom - 14);
          ctx.restore();
        }

        // Optional Student Stage 1 Prediction Overlay (rose/magenta)
        if (vs.layers.showStudentPrediction && pred.length > 2) {
          ctx.save();
          ctx.strokeStyle = 'rgba(251, 113, 133, 0.65)';
          ctx.lineWidth = 2.2;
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
          ctx.fillStyle = 'rgba(251, 113, 133, 0.92)';
          ctx.font = '500 10px "JetBrains Mono", monospace';
          ctx.textAlign = 'right';
          ctx.fillText('--- Your Stage 1 Prediction', graphRight, safeBottom - 29);
          ctx.restore();
        }

        // Signature Stage 5 Unspooling Choreography:
        // Strobe dots glide horizontally from axisX to graphX(t_i) while keeping exact height y_i!
        if (vs.layers.showStrobeDots) {
          strobeDots.forEach((d) => {
            const targetX = tToGraphX(d.t);
            const dotY = yToPx(d.y);
            // Smooth ease-out cubic per dot
            const eased = 1 - Math.pow(1 - unspool, 3);
            const currentX = axisX + (targetX - axisX) * eased;

            // Luminous horizontal glide rail while unspooling (0.02 < unspool < 0.98)
            if (unspool > 0.02 && unspool < 0.99) {
              ctx.strokeStyle = 'rgba(251, 191, 36, 0.14)';
              ctx.lineWidth = 1;
              ctx.beginPath();
              ctx.moveTo(axisX, dotY);
              ctx.lineTo(currentX, dotY);
              ctx.stroke();
            }

            // Strobe dot
            const isPastPlayhead = d.t <= vs.currentTimeSec + 0.02;
            ctx.fillStyle = isPastPlayhead ? '#fbbf24' : 'rgba(251, 191, 36, 0.45)';
            ctx.beginPath();
            ctx.arc(currentX, dotY, isPastPlayhead ? 4.2 : 3.2, 0, Math.PI * 2);
            ctx.fill();
          });
        }

        // Emerald Fitted / Simulated Sine Curve (traces through dots as unspoolProgress sweeps 0.4 → 1.0)
        if (vs.layers.showSineCurve) {
          const curveReveal = Math.max(0, Math.min(1, (unspool - 0.35) / 0.65));
          if (curveReveal > 0.01) {
            ctx.save();
            ctx.strokeStyle = '#34d399';
            ctx.lineWidth = 3;
            ctx.shadowColor = 'rgba(52, 211, 153, 0.55)';
            ctx.shadowBlur = 12;
            ctx.beginPath();
            const steps = 220;
            const maxStep = Math.floor(steps * curveReveal);
            for (let i = 0; i <= maxStep; i++) {
              const t = (i / steps) * safeDurationSec;
              // When Fitted Model or Simulated is active, draw exact mathematical A sin(B t + φ) + C
              const yVal =
                vs.layers.showFittedModel || eff.isSimulated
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

        // Playhead vertical cursor + live glowing point on graph
        if (unspool > 0.35) {
          const playX = tToGraphX(vs.currentTimeSec);
          const playY = yToPx(motion.y);

          ctx.strokeStyle = 'rgba(251, 191, 36, 0.25)';
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(playX, safeTop + 10);
          ctx.lineTo(playX, safeBottom - 10);
          ctx.stroke();

          // Horizontal trace from vertical axis dot to playhead
          ctx.strokeStyle = 'rgba(251, 191, 36, 0.38)';
          ctx.setLineDash([3, 4]);
          ctx.beginPath();
          ctx.moveTo(axisX, playY);
          ctx.lineTo(playX, playY);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.save();
          ctx.fillStyle = '#34d399';
          ctx.shadowColor = 'rgba(52, 211, 153, 0.95)';
          ctx.shadowBlur = 14;
          ctx.beginPath();
          ctx.arc(playX, playY, 6.5, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();

          // ──────────────────────────────────────────────────────────────
          // STAGE 6: INTERACTIVE TANGENT-SLOPE PROBE / GRADIENT LENS
          // ──────────────────────────────────────────────────────────────
          if (vs.layers.showSlopeProbe) {
            const slope = motion.vy; // dy/dt in trial units/sec
            const maxVy = Math.max(0.5, eff.amplitude * Math.abs(eff.angularSpeed));
            const pxPerSec = graphW / safeDurationSec;
            const pixelSlope = -(slope * pxPerUnit) / pxPerSec;
            const halfLenPx = 48;
            const angle = Math.atan(pixelSlope);
            const dx = Math.cos(angle) * halfLenPx;
            const dy = Math.sin(angle) * halfLenPx;

            ctx.save();
            // Magnifying gradient lens ring
            ctx.strokeStyle = 'rgba(251, 113, 133, 0.5)';
            ctx.fillStyle = 'rgba(251, 113, 133, 0.08)';
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(playX, playY, 34, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();

            // Glowing rose tangent line
            ctx.strokeStyle = '#fb7185';
            ctx.lineWidth = 3;
            ctx.shadowColor = 'rgba(251, 113, 133, 0.85)';
            ctx.shadowBlur = 12;
            ctx.beginPath();
            ctx.moveTo(playX - dx, playY - dy);
            ctx.lineTo(playX + dx, playY + dy);
            ctx.stroke();
            ctx.shadowBlur = 0;

            // Floating gradient readout badge (relative zero-slope threshold + physical unit)
            const badgeText =
              Math.abs(slope) < 0.08 * maxVy
                ? `dy/dt ≈ 0.00  (Flat Peak/Trough)`
                : `dy/dt = ${slope >= 0 ? '+' : ''}${slope.toFixed(2)} ${tr.unitLabel}/s`;
            const bx = Math.min(graphRight - 145, Math.max(graphLeft + 10, playX - 65));
            const by = playY < centerY ? playY + 46 : playY - 56;
            ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
            ctx.strokeStyle = 'rgba(251, 113, 133, 0.55)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.roundRect(bx, by, 185, 24, 8);
            ctx.fill();
            ctx.stroke();

            ctx.fillStyle = '#fda4af';
            ctx.font = '600 11px "JetBrains Mono", monospace';
            ctx.textAlign = 'center';
            ctx.fillText(badgeText, bx + 92.5, by + 15.5);
            ctx.restore();
          }
        }

        // Amplitude A bracket when highlighted
        if (vs.highlight.kind === 'amplitude') {
          const bx = graphLeft + graphW * 0.25;
          const yMid = yToPx(eff.verticalShift);
          const yTop = yToPx(eff.verticalShift + eff.amplitude);
          ctx.save();
          ctx.strokeStyle = '#34d399';
          ctx.lineWidth = 2.5;
          ctx.beginPath();
          ctx.moveTo(bx, yMid);
          ctx.lineTo(bx, yTop);
          ctx.stroke();
          ctx.fillStyle = '#34d399';
          ctx.font = '600 12px "JetBrains Mono", monospace';
          ctx.textAlign = 'left';
          ctx.fillText(`A = ${eff.amplitude.toFixed(2)}`, bx + 8, (yMid + yTop) / 2 + 4);
          ctx.restore();
        }
      }

      // ──────────────────────────────────────────────────────────────────
      // 5. NON-INTRUSIVE CANVAS CALLOUT ANNOTATION (anchored top-left so it never collides with HUD/Tutor)
      // ──────────────────────────────────────────────────────────────────
      if (vs.highlight.annotation) {
        const text = vs.highlight.annotation;
        ctx.save();
        ctx.font = '600 12px Inter, sans-serif';
        const textW = ctx.measureText(text).width;
        const pillW = Math.min(w - 40, textW + 28);
        const pillX = 18;
        const pillY = 14;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.92)';
        ctx.strokeStyle = 'rgba(34, 211, 238, 0.55)';
        ctx.lineWidth = 1.25;
        ctx.beginPath();
        ctx.roundRect(pillX, pillY, pillW, 30, 999);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#e0f2fe';
        ctx.textAlign = 'left';
        ctx.fillText(text, pillX + 14, pillY + 19);
        ctx.restore();
      }

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Allow scrubbing playhead / slope probe directly on the graph canvas!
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

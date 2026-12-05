import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BallTracker,
  COLOR_PRESETS,
  type ColorPresetId,
  type ColorTarget,
  type TrackingMode,
} from '../../engine/tracker';
import type { RawTrackingPoint } from '../../../../shared/contracts';
import {
  FLIGHT_PRESET_SPECS,
  buildFlightTrialFromPoints,
  createFlightPresetTrial,
  createSimulatedFlightTrial,
  evaluateQuadratic,
  interpolateFlightSample,
  type FlightPresetId,
  type FlightTrial,
} from './flightEngine';

export interface FlightModuleProps {
  /** Optional callback whenever the active flight trial or source changes */
  onSummaryChange?: (summary: {
    id: string;
    source: 'measured' | 'simulated';
    vertexX: number;
    vertexH: number;
    rSquared: number;
  }) => void;
}

const RECORD_DURATION_SEC = 3.0;
const PRESET_ORDER: FlightPresetId[] = ['arc_lob', 'high_toss', 'fast_pass'];
const COLOR_PRESET_ORDER: ColorPresetId[] = [
  'neon-green',
  'hi-vis-orange',
  'bright-red',
  'bright-yellow',
];

function formatSigned(val: number, digits = 2): string {
  const abs = Math.abs(val).toFixed(digits);
  return val >= 0 ? `+ ${abs}` : `− ${abs}`;
}

export const FlightModule: React.FC<FlightModuleProps> = ({ onSummaryChange }) => {
  // Default to Live Webcam front-and-centre!
  const [inputMode, setInputMode] = useState<'webcam' | 'analysis'>('webcam');
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('hybrid');
  const [showVisionMask, setShowVisionMask] = useState<boolean>(false);
  const showVisionMaskRef = useRef<boolean>(false);
  showVisionMaskRef.current = showVisionMask;

  const [activePresetColor, setActivePresetColor] = useState<ColorPresetId>('neon-green');
  const [activeColor, setActiveColor] = useState<ColorTarget>(COLOR_PRESETS['neon-green']);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [confidence, setConfidence] = useState<number>(0);
  const [latencyMs, setLatencyMs] = useState<number>(0);
  const [isRecording, setIsRecording] = useState<boolean>(false);
  const [recordProgress, setRecordProgress] = useState<number>(0);
  const [captureStatus, setCaptureStatus] = useState<string | null>(null);

  // Active measured trial (defaults to seeded Arc Lob until student records a live throw)
  const [measuredTrial, setMeasuredTrial] = useState<FlightTrial>(() =>
    createFlightPresetTrial('arc_lob'),
  );
  const [equationForm, setEquationForm] = useState<'standard' | 'vertex'>('standard');
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [playTimeSec, setPlayTimeSec] = useState<number>(0);

  // Interactive simulated quadratic overrides (null/0/1 = unmodified measured throw)
  const [simAScale, setSimAScale] = useState<number>(1.0);
  const [simVertexXOffset, setSimVertexXOffset] = useState<number>(0);
  const [simVertexHOffset, setSimVertexHOffset] = useState<number>(0);

  const isSimulated =
    Math.abs(simAScale - 1.0) > 0.005 ||
    Math.abs(simVertexXOffset) > 0.25 ||
    Math.abs(simVertexHOffset) > 0.25;

  const activeTrial = useMemo(() => {
    if (!isSimulated) return measuredTrial;
    return createSimulatedFlightTrial(measuredTrial, {
      aScale: simAScale,
      vertexXOffsetCm: simVertexXOffset,
      vertexHOffsetCm: simVertexHOffset,
    });
  }, [isSimulated, measuredTrial, simAScale, simVertexHOffset, simVertexXOffset]);

  const onSummaryChangeRef = useRef(onSummaryChange);
  onSummaryChangeRef.current = onSummaryChange;

  useEffect(() => {
    onSummaryChangeRef.current?.({
      id: activeTrial.id,
      source: isSimulated ? 'simulated' : 'measured',
      vertexX: activeTrial.spatialFit.vertexX,
      vertexH: activeTrial.spatialFit.vertexH,
      rSquared: activeTrial.spatialFit.rSquared,
    });
  }, [activeTrial, isSimulated]);

  // Webcam & tracker refs (strictly stable across renders so webcam NEVER flashes)
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const webcamCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const analysisCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameRef = useRef<ImageData | null>(null);
  const trailRef = useRef<Array<{ nx: number; ny: number }>>([]);
  const recordingRef = useRef<{
    active: boolean;
    startTimeMs: number;
    points: RawTrackingPoint[];
  }>({ active: false, startTimeMs: 0, points: [] });

  const trackerRef = useRef<BallTracker>(
    new BallTracker({
      gridWidth: 320,
      gridHeight: 240,
      target: COLOR_PRESETS['neon-green'],
      morphCloseRadius: 2,
      trackingMode: 'hybrid',
    }),
  );

  // Live Webcam Capture Loop — deps strictly [inputMode] ONLY (zero teardown/flashing!)
  useEffect(() => {
    if (inputMode !== 'webcam') return;

    let stream: MediaStream | null = null;
    let rafId = 0;
    let cancelled = false;
    setCameraError(null);
    trackerRef.current.reset();
    trailRef.current = [];

    const procCanvas = document.createElement('canvas');
    procCanvas.width = 320;
    procCanvas.height = 240;
    const procCtx = procCanvas.getContext('2d', { willReadFrequently: true });

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = 320;
    maskCanvas.height = 240;
    const maskCtx = maskCanvas.getContext('2d');

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (!cancelled) {
          setCameraError(
            'Webcam API is unavailable in this browser. Pick any recorded throw below to explore the parabola.',
          );
        }
        return;
      }

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: 'user',
            width: { ideal: 640 },
            height: { ideal: 480 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();

        const t0 = performance.now();
        let lastHudUpdateMs = 0;

        const loop = (now: number) => {
          if (cancelled) return;
          const display = webcamCanvasRef.current;
          const dCtx = display?.getContext('2d');

          if (video.readyState >= 2 && procCtx && display && dCtx) {
            // Mirror offscreen 320x240 frame BEFORE tracking so click-to-calibrate aligns 1:1
            procCtx.save();
            procCtx.scale(-1, 1);
            procCtx.drawImage(video, -320, 0, 320, 240);
            procCtx.restore();

            const frame = procCtx.getImageData(0, 0, 320, 240);
            lastFrameRef.current = frame;

            const tSec = (now - t0) / 1000;
            const res = trackerRef.current.processFrame(frame, tSec);

            // Throttle HUD React updates to 10Hz
            if (now - lastHudUpdateMs >= 100) {
              lastHudUpdateMs = now;
              setConfidence(res.point.confidence);
              setLatencyMs(res.processingTimeMs);
              if (recordingRef.current.active) {
                const elapsed = (now - recordingRef.current.startTimeMs) / 1000;
                setRecordProgress(Math.min(1, elapsed / RECORD_DURATION_SEC));
              }
            }

            if (res.point.confidence >= 0.35) {
              trailRef.current.push({ nx: res.point.nx, ny: res.point.ny });
              if (trailRef.current.length > 75) trailRef.current.shift();
            }

            if (recordingRef.current.active) {
              const elapsed = (now - recordingRef.current.startTimeMs) / 1000;
              recordingRef.current.points.push({
                ...res.point,
                t: elapsed,
              });

              if (elapsed >= RECORD_DURATION_SEC) {
                recordingRef.current.active = false;
                setIsRecording(false);
                setRecordProgress(1);

                const pts = recordingRef.current.points;
                const validCount = pts.filter((p) => p.confidence >= 0.35).length;
                if (validCount < 8) {
                  setCaptureStatus(
                    `Only ${validCount} tracked frames — toss the ball cleanly across the frame or switch to Motion Lock.`,
                  );
                } else {
                  const captured = buildFlightTrialFromPoints(pts, {
                    id: `flight-webcam-${Date.now()}`,
                    presetId: 'live',
                    label: `Live Ball Throw (${new Date().toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })})`,
                    description: 'Measured live projectile throw fitted with least-squares quadratic regression.',
                    source: 'measured',
                    trimToArc: true,
                    targetStrobeCount: 11,
                  });
                  setMeasuredTrial(captured);
                  setSimAScale(1.0);
                  setSimVertexXOffset(0);
                  setSimVertexHOffset(0);
                  setPlayTimeSec(0);
                  setIsPlaying(true);
                  setCaptureStatus(
                    `Captured! Vertex (${captured.spatialFit.vertexX.toFixed(0)} cm, ${captured.spatialFit.vertexH.toFixed(0)} cm), R² = ${captured.spatialFit.rSquared.toFixed(3)}`,
                  );
                  setInputMode('analysis');
                  return;
                }
              }
            }

            const rect = display.getBoundingClientRect();
            if (rect.width >= 4 && rect.height >= 4) {
              const dpr = Math.min(window.devicePixelRatio || 1, 2);
              const targetW = Math.round(rect.width * dpr);
              const targetH = Math.round(rect.height * dpr);
              if (display.width !== targetW || display.height !== targetH) {
                display.width = targetW;
                display.height = targetH;
              }
              dCtx.save();
              dCtx.scale(dpr, dpr);
              const w = rect.width;
              const h = rect.height;

              dCtx.save();
              dCtx.scale(-1, 1);
              dCtx.drawImage(video, -w, 0, w, h);
              dCtx.restore();

              // Optional live Vision Mask overlay
              if (showVisionMaskRef.current && maskCtx) {
                const maskData = trackerRef.current.getLastMaskOverlay();
                if (maskData && maskData.length === 320 * 240 * 4) {
                  const img = new ImageData(new Uint8ClampedArray(maskData), 320, 240);
                  maskCtx.putImageData(img, 0, 0);
                  dCtx.save();
                  dCtx.globalAlpha = 0.62;
                  dCtx.drawImage(maskCanvas, 0, 0, w, h);
                  dCtx.restore();
                }
              }

              // Draw recent parabolic throw trail
              if (trailRef.current.length > 2) {
                dCtx.strokeStyle = '#0D8A65';
                dCtx.lineWidth = 3;
                dCtx.beginPath();
                trailRef.current.forEach((pt, idx) => {
                  const px = pt.nx * w;
                  const py = pt.ny * h;
                  if (idx === 0) dCtx.moveTo(px, py);
                  else dCtx.lineTo(px, py);
                });
                dCtx.stroke();
              }

              // Draw tracking reticle
              if (res.state !== 'lost') {
                const cx = res.point.nx * w;
                const cy = res.point.ny * h;
                const rad = Math.max(12, res.point.radiusNorm * Math.min(w, h));
                dCtx.strokeStyle = res.detected ? '#E63B2E' : '#D98A00';
                dCtx.lineWidth = 2.5;
                dCtx.beginPath();
                dCtx.arc(cx, cy, rad, 0, Math.PI * 2);
                dCtx.stroke();

                dCtx.beginPath();
                dCtx.moveTo(cx - 10, cy);
                dCtx.lineTo(cx + 10, cy);
                dCtx.moveTo(cx, cy - 10);
                dCtx.lineTo(cx, cy + 10);
                dCtx.stroke();
              }

              // Subtle toss guide arc hint when not yet recording
              if (!recordingRef.current.active && trailRef.current.length < 4) {
                dCtx.strokeStyle = 'rgba(247, 243, 234, 0.45)';
                dCtx.lineWidth = 1.8;
                dCtx.setLineDash([7, 6]);
                dCtx.beginPath();
                dCtx.moveTo(w * 0.14, h * 0.78);
                dCtx.quadraticCurveTo(w * 0.5, h * 0.06, w * 0.86, h * 0.78);
                dCtx.stroke();
                dCtx.setLineDash([]);
              }

              dCtx.restore();
            }
          }

          rafId = requestAnimationFrame(loop);
        };

        rafId = requestAnimationFrame(loop);
      } catch {
        if (!cancelled) {
          setCameraError(
            'Camera permission declined or no webcam found — pick any recorded throw below to explore the parabola.',
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [inputMode]);

  // Smooth 60fps playback loop in Analysis mode
  useEffect(() => {
    if (inputMode !== 'analysis' || !isPlaying) return;
    let rafId = 0;
    let lastMs = performance.now();

    const step = (nowMs: number) => {
      const dt = Math.min(0.05, (nowMs - lastMs) / 1000);
      lastMs = nowMs;
      setPlayTimeSec((prev) => {
        const next = prev + dt * 0.75; // Gentle 0.75x visual replay so vertex v_h = 0 is unmistakable
        return next > activeTrial.durationSec + 0.45 ? 0 : next;
      });
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [activeTrial.durationSec, inputMode, isPlaying]);

  // Render high-DPI Editorial Risograph Parabolic Analysis Canvas
  useEffect(() => {
    if (inputMode !== 'analysis') return;
    const canvas = analysisCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(360, Math.round(rect.width || 760));
    const cssH = Math.max(300, Math.round(rect.height || 410));

    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Warm archival cotton paper
    ctx.fillStyle = '#F7F3EA';
    ctx.fillRect(0, 0, cssW, cssH);

    const padL = 62;
    const padR = 28;
    const padT = 36;
    const padB = 46;
    const plotW = cssW - padL - padR;
    const plotH = cssH - padT - padB;

    const fit = activeTrial.spatialFit;
    const baseFit = measuredTrial.spatialFit;

    const xMin = Math.min(0, activeTrial.xMinCm - 15);
    const xMax = Math.max(220, activeTrial.xMaxCm + 15);
    const hMax = Math.max(175, fit.vertexH * 1.18, baseFit.vertexH * 1.15);
    const hMin = 0;

    const toX = (xCm: number) => padL + ((xCm - xMin) / (xMax - xMin)) * plotW;
    const toY = (hCm: number) => padT + (1 - (hCm - hMin) / (hMax - hMin)) * plotH;

    // Fine millimeter architectural grid
    ctx.font = '600 12px "JetBrains Mono", ui-monospace, monospace';
    for (let h = 0; h <= hMax; h += 40) {
      const y = toY(h);
      ctx.strokeStyle = h === 0 ? 'rgba(24, 22, 19, 0.35)' : 'rgba(24, 22, 19, 0.08)';
      ctx.lineWidth = h === 0 ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(cssW - padR, y);
      ctx.stroke();

      ctx.fillStyle = '#2D2924';
      ctx.textAlign = 'right';
      ctx.fillText(`${h}`, padL - 10, y + 4);
    }

    for (let x = 0; x <= xMax; x += 40) {
      const px = toX(x);
      ctx.strokeStyle = 'rgba(24, 22, 19, 0.07)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(px, padT);
      ctx.lineTo(px, cssH - padB);
      ctx.stroke();

      ctx.fillStyle = '#2D2924';
      ctx.textAlign = 'center';
      ctx.fillText(`${x}`, px, cssH - padB + 20);
    }

    // Axis titles (projector-readable)
    ctx.fillStyle = '#181613';
    ctx.font = '700 13px "Plus Jakarta Sans", -apple-system, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('HEIGHT h (cm)', padL, padT - 14);
    ctx.textAlign = 'right';
    ctx.fillText('HORIZONTAL DISTANCE x (cm)', cssW - padR, cssH - 8);

    // Ghost measured parabola when exploring Simulated overrides
    if (isSimulated) {
      ctx.strokeStyle = 'rgba(124, 58, 237, 0.55)';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([7, 5]);
      ctx.beginPath();
      let started = false;
      for (let i = 0; i <= 140; i++) {
        const xCm = measuredTrial.xMinCm + (i / 140) * (measuredTrial.xMaxCm - measuredTrial.xMinCm);
        const hCm = evaluateQuadratic(baseFit, xCm);
        if (hCm < hMin - 10 || hCm > hMax + 20) continue;
        const px = toX(xCm);
        const py = toY(hCm);
        if (!started) {
          ctx.moveTo(px, py);
          started = true;
        } else {
          ctx.lineTo(px, py);
        }
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Cobalt dashed Axis of Symmetry x = -b / (2a)
    if (fit.axisOfSymmetryX >= xMin && fit.axisOfSymmetryX <= xMax) {
      const axisPx = toX(fit.axisOfSymmetryX);
      ctx.strokeStyle = '#1C4ED8';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.moveTo(axisPx, padT);
      ctx.lineTo(axisPx, cssH - padB);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = '#1C4ED8';
      ctx.font = '700 12.5px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`Axis x = ${fit.axisOfSymmetryX.toFixed(1)} cm`, axisPx, cssH - padB - 10);
    }

    // Fitted Emerald Quadratic Curve h = ax^2 + bx + c
    ctx.strokeStyle = isSimulated ? '#7C3AED' : '#0D8A65';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    let startedCurve = false;
    const curveStartX = Math.max(xMin, activeTrial.xMinCm - 6);
    const curveEndX = Math.min(xMax, activeTrial.xMaxCm + 6);
    for (let i = 0; i <= 160; i++) {
      const xCm = curveStartX + (i / 160) * (curveEndX - curveStartX);
      const hCm = evaluateQuadratic(fit, xCm);
      if (hCm < hMin - 12 || hCm > hMax + 15) continue;
      const px = toX(xCm);
      const py = toY(hCm);
      if (!startedCurve) {
        ctx.moveTo(px, py);
        startedCurve = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();

    // Measured / Strobe dots (Ochre) showing equal-time Δt spacing & constant Δ²h
    const clampedT = Math.min(playTimeSec, activeTrial.durationSec);
    for (const s of activeTrial.samples) {
      if (!s.isStrobe) continue;
      const px = toX(s.x);
      const py = toY(s.h);
      const revealed = s.t <= clampedT + 0.02;

      ctx.fillStyle = revealed ? '#D98A00' : 'rgba(217, 138, 0, 0.25)';
      ctx.beginPath();
      ctx.arc(px, py, revealed ? 5.2 : 3.8, 0, Math.PI * 2);
      ctx.fill();

      if (revealed) {
        ctx.strokeStyle = '#F7F3EA';
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }
    }

    // Vermilion Vertex Marker (x_v, k) where v_h = 0
    if (fit.vertexX >= xMin && fit.vertexX <= xMax && fit.vertexH >= hMin && fit.vertexH <= hMax) {
      const vxPx = toX(fit.vertexX);
      const vyPx = toY(fit.vertexH);

      // Horizontal tangent segment at vertex proving dh/dx = 0 & v_h = 0
      ctx.strokeStyle = 'rgba(230, 59, 46, 0.65)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(vxPx - 28, vyPx);
      ctx.lineTo(vxPx + 28, vyPx);
      ctx.stroke();

      ctx.fillStyle = '#E63B2E';
      ctx.beginPath();
      ctx.arc(vxPx, vyPx, 6.5, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = '#E63B2E';
      ctx.font = '700 13px "JetBrains Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(
        `Vertex (${fit.vertexX.toFixed(1)}, ${fit.vertexH.toFixed(1)}) · vₕ = 0`,
        vxPx,
        Math.max(padT + 14, vyPx - 14),
      );
    }

    // Animated replay ball + live vertical velocity arrow v_h
    const cur = interpolateFlightSample(activeTrial.samples, clampedT);
    const ballX = toX(cur.x);
    const ballY = toY(cur.h);

    // Live vertical velocity vector v_h
    const vhLenPx = Math.max(-54, Math.min(54, -cur.vh * 0.16));
    if (Math.abs(vhLenPx) > 4) {
      ctx.strokeStyle = '#E63B2E';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(ballX, ballY);
      ctx.lineTo(ballX, ballY + vhLenPx);
      ctx.stroke();
    }

    ctx.fillStyle = '#E63B2E';
    ctx.beginPath();
    ctx.arc(ballX, ballY, 8.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#181613';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.restore();
  }, [activeTrial, inputMode, isSimulated, measuredTrial, playTimeSec]);

  const handleWebcamClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const frame = lastFrameRef.current;
    const canvas = webcamCanvasRef.current;
    if (!frame || !canvas) return;
    const rect = canvas.getBoundingClientRect();
    const nx = (e.clientX - rect.left) / rect.width;
    const ny = (e.clientY - rect.top) / rect.height;
    const calibrated = trackerRef.current.calibrateAt(frame, nx, ny);
    setActiveColor(calibrated);
    setCaptureStatus(`Calibrated target (${calibrated.swatchHex}) — toss the ball across the frame!`);
  };

  const handleSelectColorPreset = (id: ColorPresetId) => {
    setActivePresetColor(id);
    const target = trackerRef.current.setPreset(id);
    setActiveColor(target);
  };

  const handleSelectTrackingMode = (next: TrackingMode) => {
    setTrackingMode(next);
    trackerRef.current.setTrackingMode(next);
  };

  const handleStartRecordThrow = () => {
    if (isRecording) return;
    setCaptureStatus(null);
    trailRef.current = [];
    recordingRef.current = {
      active: true,
      startTimeMs: performance.now(),
      points: [],
    };
    setRecordProgress(0);
    setIsRecording(true);
  };

  const handleLoadDemoThrow = (presetId: FlightPresetId) => {
    const trial = createFlightPresetTrial(presetId);
    setMeasuredTrial(trial);
    setSimAScale(1.0);
    setSimVertexXOffset(0);
    setSimVertexHOffset(0);
    setPlayTimeSec(0);
    setIsPlaying(true);
    setCaptureStatus(null);
    setInputMode('analysis');
  };

  const resetSimulatedOverrides = () => {
    setSimAScale(1.0);
    setSimVertexXOffset(0);
    setSimVertexHOffset(0);
  };

  const fit = activeTrial.spatialFit;

  return (
    <div className="w-full h-full overflow-y-auto bg-[#F7F3EA] text-[#181613] px-6 py-4">
      <div className="max-w-[1380px] mx-auto flex flex-col gap-5">
        {/* Borderless Editorial Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-3 border-b border-[#181613]/12">
          <div>
            <div className="flex items-center gap-3">
              <h2 className="font-serif italic text-2xl text-[#181613] leading-none">
                Mathematics in Flight
              </h2>
              <span
                className={`text-xs font-mono font-bold tracking-wide uppercase ${
                  inputMode === 'webcam'
                    ? 'text-[#E63B2E]'
                    : isSimulated
                      ? 'text-[#7C3AED]'
                      : 'text-[#0D8A65]'
                }`}
              >
                •{' '}
                {inputMode === 'webcam'
                  ? 'Live Webcam Sensor'
                  : isSimulated
                    ? 'Simulated Quadratic'
                    : 'Measured Throw'}
              </span>
            </div>
            <p className="text-sm text-[#4A453E] mt-1">
              Toss a ball across the camera to uncover the quadratic parabola{' '}
              <span className="font-mono font-semibold text-[#181613]">h = ax² + bx + c</span>,
              vertex <span className="font-mono font-semibold text-[#E63B2E]">(xᵥ, k)</span>, and
              constant second difference{' '}
              <span className="font-mono font-semibold text-[#1C4ED8]">Δ²h</span>.
            </p>
          </div>

          {/* Primary Mode Switcher (Webcam-first!) */}
          <div className="flex items-center gap-5 text-sm font-semibold">
            <button
              type="button"
              onClick={() => setInputMode('webcam')}
              className={`pb-1.5 transition border-b-2 ${
                inputMode === 'webcam'
                  ? 'border-[#E63B2E] text-[#181613]'
                  : 'border-transparent text-[#4A453E] hover:text-[#181613]'
              }`}
            >
              Live Webcam Throw
            </button>
            <button
              type="button"
              onClick={() => setInputMode('analysis')}
              className={`pb-1.5 transition border-b-2 ${
                inputMode === 'analysis'
                  ? 'border-[#0D8A65] text-[#181613]'
                  : 'border-transparent text-[#4A453E] hover:text-[#181613]'
              }`}
            >
              Quadratic Analysis
            </button>
          </div>
        </div>

        {/* MAIN STAGE: LIVE WEBCAM (DEFAULT) OR PARABOLIC ANALYSIS */}
        {inputMode === 'webcam' ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Live Mirrored Webcam Viewport */}
            <div className="lg:col-span-8 flex flex-col gap-3">
              <div className="relative rounded-xl overflow-hidden bg-[#181613] aspect-[4/3] w-full">
                <video ref={videoRef} autoPlay playsInline muted className="hidden" />
                <canvas
                  ref={webcamCanvasRef}
                  onClick={handleWebcamClick}
                  className="w-full h-full block cursor-crosshair"
                />

                {cameraError && (
                  <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center bg-[#181613]/92 text-[#F7F3EA]">
                    <p className="font-serif italic text-xl mb-2">Webcam Not Active</p>
                    <p className="text-sm text-[#F7F3EA]/80 max-w-md mb-4">{cameraError}</p>
                    <button
                      type="button"
                      onClick={() => handleLoadDemoThrow('arc_lob')}
                      className="px-4 py-2 rounded-full bg-[#E63B2E] text-[#F7F3EA] text-sm font-semibold hover:brightness-110 transition"
                    >
                      Explore Recorded Arc Lob →
                    </button>
                  </div>
                )}

                {isRecording && (
                  <div className="absolute top-3 left-3 right-3 flex items-center gap-3 bg-[#181613]/85 text-[#F7F3EA] px-3.5 py-2 rounded-lg">
                    <span className="w-2.5 h-2.5 rounded-full bg-[#E63B2E] animate-pulse" />
                    <span className="text-xs font-mono font-bold uppercase tracking-wider">
                      Recording 3s Throw — Toss Ball Across Frame
                    </span>
                    <div className="flex-1 h-1.5 rounded-full bg-white/20 overflow-hidden">
                      <div
                        className="h-full bg-[#E63B2E] transition-all duration-75"
                        style={{ width: `${Math.round(recordProgress * 100)}%` }}
                      />
                    </div>
                  </div>
                )}
              </div>

              {captureStatus && (
                <p className="text-sm font-medium text-[#0D8A65]">{captureStatus}</p>
              )}
            </div>

            {/* Right: Borderless Optical Sensing Controls */}
            <div className="lg:col-span-4 flex flex-col gap-5 lg:pl-5 lg:border-l border-[#181613]/12">
              <div>
                <button
                  type="button"
                  onClick={handleStartRecordThrow}
                  disabled={isRecording || Boolean(cameraError)}
                  className="w-full py-3 px-4 rounded-full bg-[#E63B2E] text-[#F7F3EA] font-semibold text-sm tracking-wide hover:brightness-110 disabled:opacity-45 transition"
                >
                  {isRecording
                    ? `Capturing Throw… ${Math.round(recordProgress * 100)}%`
                    : 'Record 3s Throw'}
                </button>
                <p className="text-xs text-[#4A453E] mt-2 leading-relaxed">
                  Stand back so your toss arcs cleanly from left to right. Click the ball to
                  calibrate colour, or use Motion Lock with zero calibration.
                </p>
              </div>

              {/* Tracking Mode Selector */}
              <div className="pt-4 border-t border-[#181613]/12 flex flex-col gap-2">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#4A453E]">
                  Optical Tracking Mode
                </span>
                <div className="flex items-center gap-4 text-sm font-semibold">
                  {(
                    [
                      ['hybrid', 'Hybrid (Auto)'],
                      ['motion', 'Motion Lock'],
                      ['color', 'Colour'],
                    ] as const
                  ).map(([m, label]) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => handleSelectTrackingMode(m)}
                      className={`pb-1 border-b-2 transition ${
                        trackingMode === m
                          ? 'border-[#1C4ED8] text-[#181613]'
                          : 'border-transparent text-[#4A453E] hover:text-[#181613]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Vision Mask & Color Presets */}
              <div className="pt-4 border-t border-[#181613]/12 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#4A453E]">
                    Target Colour &amp; Mask
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowVisionMask((v) => !v)}
                    className={`text-xs font-mono font-bold underline underline-offset-4 ${
                      showVisionMask ? 'text-[#0D8A65]' : 'text-[#4A453E] hover:text-[#181613]'
                    }`}
                  >
                    {showVisionMask ? 'Vision Mask: ON' : 'Vision Mask: OFF'}
                  </button>
                </div>
                <div className="flex items-center gap-3">
                  {COLOR_PRESET_ORDER.map((id) => {
                    const p = COLOR_PRESETS[id];
                    const selected = activePresetColor === id && activeColor.id === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => handleSelectColorPreset(id)}
                        title={p.name}
                        className={`w-7 h-7 rounded-full transition ${
                          selected ? 'ring-2 ring-offset-2 ring-[#181613] ring-offset-[#F7F3EA]' : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: p.swatchHex }}
                      />
                    );
                  })}
                  <span className="text-xs font-mono text-[#4A453E] ml-auto">
                    {activeColor.name}
                  </span>
                </div>
              </div>

              {/* Live Sensor Telemetry */}
              <div className="pt-4 border-t border-[#181613]/12 grid grid-cols-2 gap-4 font-mono">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[#4A453E]">
                    Ball Lock
                  </div>
                  <div className="text-lg font-bold text-[#181613]">
                    {Math.round(confidence * 100)}%
                  </div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[#4A453E]">
                    CV Latency
                  </div>
                  <div className="text-lg font-bold text-[#0D8A65]">
                    {latencyMs.toFixed(1)} ms
                  </div>
                </div>
              </div>
            </div>
          </div>
        ) : (
          /* PARABOLIC QUADRATIC ANALYSIS VIEW */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left: Parabolic Trajectory & Vertex Canvas */}
            <div className="lg:col-span-8 flex flex-col gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#4A453E]">
                  {activeTrial.label} · {activeTrial.secondDiffs.strobeCount} Equal-Time Strobe Dots
                </span>
                <div className="flex items-center gap-4 text-xs font-mono font-bold">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    className="text-[#1C4ED8] hover:underline underline-offset-4"
                  >
                    {isPlaying ? 'Pause Replay' : 'Play Replay'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPlayTimeSec(0);
                      setIsPlaying(true);
                    }}
                    className="text-[#4A453E] hover:text-[#181613]"
                  >
                    Restart
                  </button>
                  <button
                    type="button"
                    onClick={() => setInputMode('webcam')}
                    className="text-[#E63B2E] hover:underline underline-offset-4"
                  >
                    ← Toss New Ball
                  </button>
                </div>
              </div>

              <div className="w-full border-y border-[#181613]/12">
                <canvas ref={analysisCanvasRef} className="w-full h-[410px] block" />
              </div>

              <div className="flex flex-wrap items-center gap-5 text-xs font-mono text-[#4A453E]">
                <span>
                  <span className="text-[#D98A00]">●</span> Equal-Δt Strobe Dots
                </span>
                <span>
                  <span className="text-[#0D8A65]">━</span> Fitted Parabola
                </span>
                <span>
                  <span className="text-[#1C4ED8]">┄</span> Axis of Symmetry
                </span>
                <span>
                  <span className="text-[#E63B2E]">●</span> Vertex (vₕ = 0)
                </span>
                {isSimulated && (
                  <span>
                    <span className="text-[#7C3AED]">┄</span> Measured Baseline Ghost
                  </span>
                )}
              </div>
            </div>

            {/* Right: Projector-Readable Equations, Metrics & Simulation Sliders */}
            <div className="lg:col-span-4 flex flex-col gap-5 lg:pl-5 lg:border-l border-[#181613]/12">
              {/* Centerpiece Quadratic Equation */}
              <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#4A453E]">
                    Quadratic Model
                  </span>
                  <div className="flex items-center gap-3 text-xs font-mono font-bold">
                    <button
                      type="button"
                      onClick={() => setEquationForm('standard')}
                      className={
                        equationForm === 'standard'
                          ? 'text-[#0D8A65] underline underline-offset-4'
                          : 'text-[#4A453E] hover:text-[#181613]'
                      }
                    >
                      ax² + bx + c
                    </button>
                    <button
                      type="button"
                      onClick={() => setEquationForm('vertex')}
                      className={
                        equationForm === 'vertex'
                          ? 'text-[#1C4ED8] underline underline-offset-4'
                          : 'text-[#4A453E] hover:text-[#181613]'
                      }
                    >
                      a(x − xᵥ)² + k
                    </button>
                  </div>
                </div>

                <div className="font-mono text-lg font-bold text-[#181613] leading-snug pt-1">
                  {equationForm === 'standard' ? (
                    <>
                      h = <span className="text-[#0D8A65]">{fit.a.toFixed(4)}</span>x²{' '}
                      <span className="text-[#1C4ED8]">{formatSigned(fit.b, 2)}</span>x{' '}
                      <span className="text-[#D98A00]">{formatSigned(fit.c, 1)}</span>
                    </>
                  ) : (
                    <>
                      h = <span className="text-[#0D8A65]">{fit.a.toFixed(4)}</span>(x −{' '}
                      <span className="text-[#1C4ED8]">{fit.vertexX.toFixed(1)}</span>)²{' '}
                      <span className="text-[#E63B2E]">{formatSigned(fit.vertexH, 1)}</span>
                    </>
                  )}
                </div>
                <div className="text-xs font-mono text-[#4A453E]">
                  Fit quality R² = <strong className="text-[#181613]">{fit.rSquared.toFixed(4)}</strong>
                </div>
              </div>

              {/* Key Geometric Properties */}
              <div className="pt-4 border-t border-[#181613]/12 grid grid-cols-2 gap-4 font-mono">
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[#4A453E]">
                    Vertex (xᵥ, k)
                  </div>
                  <div className="text-base font-bold text-[#E63B2E]">
                    ({fit.vertexX.toFixed(1)}, {fit.vertexH.toFixed(1)})
                  </div>
                  <div className="text-[11px] text-[#4A453E]">Peak where vₕ = 0</div>
                </div>
                <div>
                  <div className="text-[11px] uppercase tracking-wider text-[#4A453E]">
                    Axis of Symmetry
                  </div>
                  <div className="text-base font-bold text-[#1C4ED8]">
                    x = {fit.axisOfSymmetryX.toFixed(1)} cm
                  </div>
                  <div className="text-[11px] text-[#4A453E]">x = −b / (2a)</div>
                </div>
                <div className="col-span-2 pt-2 border-t border-[#181613]/8">
                  <div className="flex items-baseline justify-between">
                    <span className="text-[11px] uppercase tracking-wider text-[#4A453E]">
                      Second Difference Δ²h (Equal Δt)
                    </span>
                    <span className="text-sm font-bold text-[#0D8A65]">
                      {activeTrial.secondDiffs.meanSecondDiff.toFixed(1)} cm / step²
                    </span>
                  </div>
                  <div className="text-[11px] text-[#4A453E] mt-0.5">
                    Constancy {(activeTrial.secondDiffs.constancyScore * 100).toFixed(0)}% · Constant
                    negative Δ²h proves constant gravity!
                  </div>
                </div>
              </div>

              {/* Interactive Simulated Parameter Exploration */}
              <div className="pt-4 border-t border-[#181613]/12 flex flex-col gap-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-mono font-bold uppercase tracking-wider text-[#4A453E]">
                    Explore Quadratic Parameters
                  </span>
                  {isSimulated && (
                    <button
                      type="button"
                      onClick={resetSimulatedOverrides}
                      className="text-xs font-mono font-bold text-[#0D8A65] underline underline-offset-4"
                    >
                      Reset to Measured
                    </button>
                  )}
                </div>

                <label className="flex flex-col gap-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-[#2D2924]">Curvature Scale a</span>
                    <strong className="text-[#0D8A65]">{simAScale.toFixed(2)}×</strong>
                  </div>
                  <input
                    type="range"
                    min={0.4}
                    max={2.0}
                    step={0.05}
                    value={simAScale}
                    onChange={(e) => setSimAScale(Number(e.target.value))}
                    className="w-full accent-[#0D8A65]"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-[#2D2924]">Horizontal Shift Δxᵥ</span>
                    <strong className="text-[#1C4ED8]">
                      {simVertexXOffset >= 0 ? `+${simVertexXOffset}` : simVertexXOffset} cm
                    </strong>
                  </div>
                  <input
                    type="range"
                    min={-40}
                    max={40}
                    step={2}
                    value={simVertexXOffset}
                    onChange={(e) => setSimVertexXOffset(Number(e.target.value))}
                    className="w-full accent-[#1C4ED8]"
                  />
                </label>

                <label className="flex flex-col gap-1">
                  <div className="flex justify-between text-xs font-mono">
                    <span className="text-[#2D2924]">Peak Height Shift Δk</span>
                    <strong className="text-[#E63B2E]">
                      {simVertexHOffset >= 0 ? `+${simVertexHOffset}` : simVertexHOffset} cm
                    </strong>
                  </div>
                  <input
                    type="range"
                    min={-40}
                    max={30}
                    step={2}
                    value={simVertexHOffset}
                    onChange={(e) => setSimVertexHOffset(Number(e.target.value))}
                    className="w-full accent-[#E63B2E]"
                  />
                </label>
              </div>
            </div>
          </div>
        )}

        {/* Secondary 1-Click Fallback Recorded Throws Bar */}
        <div className="pt-3 border-t border-[#181613]/12 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-4 text-sm">
            <span className="text-[#4A453E] font-medium">
              No ball handy? Try a recorded throw:
            </span>
            {PRESET_ORDER.map((id) => {
              const spec = FLIGHT_PRESET_SPECS[id];
              const isSelected = inputMode === 'analysis' && measuredTrial.presetId === id && !isSimulated;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleLoadDemoThrow(id)}
                  className={`font-semibold pb-0.5 border-b-2 transition ${
                    isSelected
                      ? 'border-[#0D8A65] text-[#181613]'
                      : 'border-transparent text-[#2D2924] hover:border-[#181613]/40'
                  }`}
                >
                  {spec.shortLabel}
                </button>
              );
            })}
          </div>
          <span className="text-xs font-mono text-[#4A453E]">
            Symmetry · Vertex · Constant Δ²h
          </span>
        </div>
      </div>
    </div>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CircleDot,
  Crosshair,
  Sparkles,
  CheckCircle2,
  AlertCircle,
  ArrowRight,
} from 'lucide-react';
import type {
  CapturedTrial,
  RawTrackingPoint,
  StudentPredictionPoint,
  VisualState,
} from '../../../shared/contracts';
import {
  BallTracker,
  COLOR_PRESETS,
  type ColorPresetId,
  type ColorTarget,
} from '../engine/tracker';
import { buildCapturedTrialFromPoints } from '../engine/mathEngine';
import { DEMO_TRIAL_SPECS, type DemoTrialPresetId } from '../engine/demoTrials';
import { MotionStage2D } from './MotionStage2D';

interface CaptureStage2Props {
  trial: CapturedTrial;
  visualState: VisualState;
  studentPrediction: StudentPredictionPoint[];
  onSeekTime: (t: number) => void;
  onSelectDemoPreset: (presetId: DemoTrialPresetId) => void;
  onTrialCaptured: (trial: CapturedTrial) => void;
  onAdvanceToProject: () => void;
}

const RECORD_DURATION_SEC = 4.0;

export const CaptureStage2: React.FC<CaptureStage2Props> = ({
  trial,
  visualState,
  studentPrediction,
  onSeekTime,
  onSelectDemoPreset,
  onTrialCaptured,
  onAdvanceToProject,
}) => {
  const [mode, setMode] = useState<'demo' | 'webcam'>('demo');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<ColorPresetId>('neon-green');
  const [activeColor, setActiveColor] = useState<ColorTarget>(COLOR_PRESETS['neon-green']);
  const [confidence, setConfidence] = useState(0);
  const [latencyMs, setLatencyMs] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordProgress, setRecordProgress] = useState(0);
  const [captureStatus, setCaptureStatus] = useState<string | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const procCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trackerRef = useRef<BallTracker>(
    new BallTracker({
      gridWidth: 320,
      gridHeight: 240,
      target: COLOR_PRESETS['neon-green'],
      morphCloseRadius: 2,
    })
  );
  const lastFrameRef = useRef<ImageData | null>(null);
  const trailRef = useRef<Array<{ nx: number; ny: number }>>([]);
  const recordingRef = useRef<{
    active: boolean;
    startTimeMs: number;
    points: RawTrackingPoint[];
  }>({ active: false, startTimeMs: 0, points: [] });

  useEffect(() => {
    if (mode !== 'webcam') return;

    let stream: MediaStream | null = null;
    let rafId = 0;
    let cancelled = false;
    setCameraError(null);
    setCaptureStatus(null);
    trackerRef.current.reset();
    trailRef.current = [];

    const procCanvas = document.createElement('canvas');
    procCanvas.width = 320;
    procCanvas.height = 240;
    procCanvasRef.current = procCanvas;
    const procCtx = procCanvas.getContext('2d', { willReadFrequently: true });

    const startCamera = async () => {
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

        const loop = (now: number) => {
          if (cancelled) return;
          const display = displayCanvasRef.current;
          const dCtx = display?.getContext('2d');
          if (video.readyState >= 2 && procCtx && display && dCtx) {
            // Draw mirrored video to 320x240 processing canvas
            procCtx.save();
            procCtx.scale(-1, 1);
            procCtx.drawImage(video, -320, 0, 320, 240);
            procCtx.restore();

            const frame = procCtx.getImageData(0, 0, 320, 240);
            lastFrameRef.current = frame;

            const tSec = (now - t0) / 1000;
            const res = trackerRef.current.processFrame(frame, tSec);
            setConfidence(res.point.confidence);
            setLatencyMs(res.processingTimeMs);

            if (res.point.confidence > 0.35) {
              trailRef.current.push({ nx: res.point.nx, ny: res.point.ny });
              if (trailRef.current.length > 90) trailRef.current.shift();
            }

            // Record 4s spin if active
            if (recordingRef.current.active) {
              const elapsed = (now - recordingRef.current.startTimeMs) / 1000;
              setRecordProgress(Math.min(1, elapsed / RECORD_DURATION_SEC));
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
                if (validCount < 18) {
                  setCaptureStatus(
                    `Only ${validCount} tracked frames — click directly on the ball to calibrate and try again.`
                  );
                } else {
                  try {
                    const captured = buildCapturedTrialFromPoints(pts, {
                      id: `webcam-${Date.now()}`,
                      label: `Live Webcam Spin (${new Date().toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })})`,
                      source: 'measured',
                      unitLabel: 'cm',
                      aspectRatio: 320 / 240,
                      targetRadiusUnits: 10,
                      verticalShiftUnits: 0,
                      strobeIntervalSec: 1 / 12,
                    });
                    onTrialCaptured(captured);
                    setCaptureStatus(
                      `Captured! Pratt circle fit quality ${(captured.circleFit.quality * 100).toFixed(0)}%, R² = ${(captured.fittedModel.rSquared ?? 0).toFixed(3)}, T = ${captured.fittedModel.period.toFixed(2)}s`
                    );
                  } catch (err) {
                    setCaptureStatus(
                      `Fit failed: ${err instanceof Error ? err.message : 'Spin smoothly in a full circle.'}`
                    );
                  }
                }
              }
            }

            // Render mirrored video + luminous tracking reticle onto display canvas
            const rect = display.getBoundingClientRect();
            const dpr = window.devicePixelRatio || 1;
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

            // Subtle obsidian vignette overlay
            dCtx.fillStyle = 'rgba(7, 11, 20, 0.22)';
            dCtx.fillRect(0, 0, w, h);

            // Draw motion trail
            if (trailRef.current.length > 2) {
              dCtx.strokeStyle = 'rgba(34, 211, 238, 0.65)';
              dCtx.lineWidth = 2.5;
              dCtx.beginPath();
              trailRef.current.forEach((pt, idx) => {
                const px = pt.nx * w;
                const py = pt.ny * h;
                if (idx === 0) dCtx.moveTo(px, py);
                else dCtx.lineTo(px, py);
              });
              dCtx.stroke();
            }

            // Draw live ball reticle
            if (res.point.confidence > 0.3) {
              const bx = res.point.nx * w;
              const by = res.point.ny * h;
              const br = Math.max(14, res.point.radiusNorm * Math.min(w, h));

              dCtx.strokeStyle = '#22d3ee';
              dCtx.lineWidth = 2.5;
              dCtx.shadowColor = 'rgba(34, 211, 238, 0.9)';
              dCtx.shadowBlur = 12;
              dCtx.beginPath();
              dCtx.arc(bx, by, br, 0, Math.PI * 2);
              dCtx.stroke();

              dCtx.fillStyle = '#fbbf24';
              dCtx.beginPath();
              dCtx.arc(bx, by, 4.5, 0, Math.PI * 2);
              dCtx.fill();
              dCtx.shadowBlur = 0;
            }

            dCtx.restore();
          }

          rafId = requestAnimationFrame(loop);
        };

        rafId = requestAnimationFrame(loop);
      } catch (err) {
        setCameraError(
          err instanceof Error
            ? err.message
            : 'Camera permission denied or unavailable. Use Demo Trial mode below.'
        );
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [mode, onTrialCaptured]);

  const handleCanvasClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = displayCanvasRef.current;
    const frame = lastFrameRef.current;
    if (!canvas || !frame) return;
    const rect = canvas.getBoundingClientRect();
    const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height));
    const calibrated = trackerRef.current.calibrateAt(frame, nx, ny);
    setActiveColor(calibrated);
    trailRef.current = [];
    setCaptureStatus('Calibrated target colour from clicked ball! Spin in a steady circle.');
  };

  const handleSelectColorPreset = (presetId: ColorPresetId) => {
    setActivePreset(presetId);
    const t = trackerRef.current.setPreset(presetId);
    setActiveColor(t);
    trailRef.current = [];
  };

  const startRecording = () => {
    trailRef.current = [];
    setCaptureStatus(null);
    setRecordProgress(0);
    setIsRecording(true);
    recordingRef.current = {
      active: true,
      startTimeMs: performance.now(),
      points: [],
    };
  };

  return (
    <div className="relative w-full h-full flex flex-col">
      {/* Mode Switcher Pill (top-left of Stage 2 workspace) */}
      <div className="absolute top-3 left-4 z-20 flex items-center gap-1.5 studio-glass rounded-xl p-1">
        <button
          onClick={() => setMode('demo')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
            mode === 'demo'
              ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/45'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
          Demo Trials
        </button>
        <button
          onClick={() => setMode('webcam')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
            mode === 'webcam'
              ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/45'
              : 'text-slate-400 hover:text-slate-200'
          }`}
        >
          <Camera className="w-3.5 h-3.5" />
          Live Webcam (Netted Ball)
        </button>
      </div>

      {mode === 'demo' ? (
        <div className="relative flex-1 w-full h-full">
          <MotionStage2D
            trial={trial}
            visualState={visualState}
            studentPrediction={studentPrediction}
            onSeekTime={onSeekTime}
          />
          {/* Quick Trial Info Pill */}
          <div className="absolute top-16 left-4 z-20 studio-glass-subtle rounded-xl px-3 py-2 max-w-xs text-[11px] text-slate-300">
            <div className="font-semibold text-cyan-300">{trial.label}</div>
            <div className="mt-0.5 text-slate-400">
              {DEMO_TRIAL_SPECS[trial.id.replace('demo-', '') as DemoTrialPresetId]?.description ??
                `Measured trial · A = ${trial.fittedModel.amplitude.toFixed(1)} ${trial.unitLabel}, T = ${trial.fittedModel.period.toFixed(2)}s`}
            </div>
            <div className="mt-2 flex items-center gap-1.5 flex-wrap">
              {(['standard', 'large_radius', 'shifted_up', 'fast_spin'] as DemoTrialPresetId[]).map(
                (id) => (
                  <button
                    key={id}
                    onClick={() => onSelectDemoPreset(id)}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-medium border transition ${
                      trial.id === `demo-${id}` || trial.id === id
                        ? 'bg-cyan-500/25 text-cyan-200 border-cyan-400/50'
                        : 'bg-slate-900/70 text-slate-400 border-slate-700/60 hover:text-slate-200'
                    }`}
                  >
                    {id === 'standard'
                      ? 'Standard'
                      : id === 'large_radius'
                        ? 'Large R'
                        : id === 'shifted_up'
                          ? 'Shifted +C'
                          : 'Fast Spin'}
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 w-full flex flex-col lg:flex-row gap-4 px-5 pt-16 pb-20 min-h-0">
          {/* Left: Live Mirrored Webcam Viewport */}
          <div className="flex-1 studio-glass rounded-2xl overflow-hidden relative flex items-center justify-center bg-slate-950">
            <video ref={videoRef} playsInline muted className="hidden" />
            {cameraError ? (
              <div className="max-w-md text-center p-6">
                <CameraOff className="w-10 h-10 text-rose-400 mx-auto mb-3" />
                <div className="text-sm font-semibold text-slate-200">Webcam Unavailable</div>
                <p className="mt-1.5 text-xs text-slate-400 leading-relaxed">{cameraError}</p>
                <button
                  onClick={() => setMode('demo')}
                  className="mt-4 px-4 py-2 rounded-xl text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition"
                >
                  Switch to Demo Trials
                </button>
              </div>
            ) : (
              <>
                <canvas
                  ref={displayCanvasRef}
                  onClick={handleCanvasClick}
                  className="w-full h-full object-contain cursor-crosshair"
                  title="Click directly on the coloured ball to calibrate"
                />
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-lg bg-slate-950/75 border border-cyan-500/30 text-[11px] font-mono text-cyan-200 flex items-center gap-2">
                  <Crosshair className="w-3.5 h-3.5 text-cyan-400" />
                  Click on ball to calibrate · {latencyMs.toFixed(1)} ms/frame
                </div>
                {isRecording && (
                  <div className="absolute bottom-4 left-4 right-4 bg-slate-950/85 border border-rose-500/50 rounded-xl p-3">
                    <div className="flex items-center justify-between text-xs font-medium text-rose-300 mb-1.5">
                      <span className="flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                        Recording 4s Spin — keep spinning steadily!
                      </span>
                      <span className="font-mono">{Math.round(recordProgress * 100)}%</span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-rose-500 to-amber-400 transition-all duration-75"
                        style={{ width: `${recordProgress * 100}%` }}
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right: Calibration & Record Controls */}
          <div className="lg:w-[320px] studio-glass rounded-2xl p-4 flex flex-col justify-between gap-4">
            <div className="flex flex-col gap-4">
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-emerald-400">
                  Netted Ball Tracker
                </div>
                <p className="mt-1 text-xs text-slate-400 leading-relaxed">
                  Morphological closing merges dark mesh lines across the ball while rejecting thin
                  lanyards. Click your ball in the video or choose a preset:
                </p>
              </div>

              {/* 4 Color Presets */}
              <div className="grid grid-cols-2 gap-1.5">
                {(Object.keys(COLOR_PRESETS) as ColorPresetId[]).map((id) => {
                  const p = COLOR_PRESETS[id];
                  return (
                    <button
                      key={id}
                      onClick={() => handleSelectColorPreset(id)}
                      className={`px-2.5 py-2 rounded-xl text-xs font-medium border flex items-center gap-2 transition ${
                        activePreset === id
                          ? 'bg-slate-800 text-slate-100 border-cyan-400/50'
                          : 'bg-slate-900/70 text-slate-400 border-slate-800 hover:text-slate-200'
                      }`}
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0 border border-white/20"
                        style={{ backgroundColor: p.swatchHex }}
                      />
                      <span className="truncate">{p.name.split(' ')[0]}</span>
                    </button>
                  );
                })}
              </div>

              {/* Tracking Confidence Meter */}
              <div className="rounded-xl bg-slate-900/80 border border-slate-800 p-3">
                <div className="flex items-center justify-between text-xs mb-1.5">
                  <span className="text-slate-400">Ball Lock Confidence</span>
                  <span
                    className={`font-mono font-semibold ${
                      confidence > 0.6
                        ? 'text-emerald-300'
                        : confidence > 0.35
                          ? 'text-amber-300'
                          : 'text-rose-400'
                    }`}
                  >
                    {Math.round(confidence * 100)}%
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-100"
                    style={{ width: `${Math.round(confidence * 100)}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center gap-2 text-[11px] text-slate-400">
                  <span
                    className="w-3 h-3 rounded-full border border-white/20"
                    style={{ backgroundColor: activeColor.swatchHex }}
                  />
                  Target: <span className="text-slate-200 font-medium">{activeColor.name}</span>
                </div>
              </div>

              {captureStatus && (
                <div className="rounded-xl bg-slate-900/90 border border-cyan-500/35 p-3 text-xs text-cyan-200 flex items-start gap-2">
                  {captureStatus.startsWith('Captured!') ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                  )}
                  <span>{captureStatus}</span>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2">
              <button
                onClick={startRecording}
                disabled={isRecording || Boolean(cameraError)}
                className="w-full py-2.5 rounded-xl text-xs font-semibold bg-rose-500 hover:bg-rose-400 disabled:opacity-45 text-white flex items-center justify-center gap-2 transition shadow-[0_0_16px_rgba(244,63,94,0.35)]"
              >
                <CircleDot className="w-4 h-4" />
                {isRecording ? 'Recording Spin...' : 'Record 4s Spin'}
              </button>

              <button
                onClick={onAdvanceToProject}
                className="w-full py-2 rounded-xl text-xs font-semibold bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 border border-cyan-400/45 flex items-center justify-center gap-1.5 transition"
              >
                Continue to Stage 3 (Project)
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

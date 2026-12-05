import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  CircleDot,
  Crosshair,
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
  type TrackingMode,
} from '../engine/tracker';
import { buildCapturedTrialFromPoints } from '../engine/mathEngine';
import { DEMO_TRIAL_SPECS, type DemoTrialPresetId } from '../engine/demoTrials';
import { MotionStage2D, type VisualThemeMode } from './MotionStage2D';
import { RECORDED_COACH } from '../copyMode';

interface CaptureStage2Props {
  trial: CapturedTrial;
  visualState: VisualState;
  visualThemeMode: VisualThemeMode;
  studentPrediction: StudentPredictionPoint[];
  onSeekTime: (t: number) => void;
  onSelectDemoPreset: (presetId: DemoTrialPresetId) => void;
  onTrialCaptured: (trial: CapturedTrial) => void;
  onAdvanceToProject: () => void;
}

const RECORD_DURATION_SEC = 3.5;

function playCountdownBeep(freqHz: number, durationMs = 120) {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.value = freqHz;
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000 + 0.02);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, durationMs + 100);
  } catch {
    // Ignore audio errors if blocked or unavailable
  }
}

export const CaptureStage2: React.FC<CaptureStage2Props> = ({
  trial,
  visualState,
  visualThemeMode,
  studentPrediction,
  onSeekTime,
  onSelectDemoPreset,
  onTrialCaptured,
  onAdvanceToProject,
}) => {
  const [mode, setMode] = useState<'demo' | 'webcam'>('webcam');
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('hybrid');
  const [showVisionMask, setShowVisionMask] = useState(false);
  const showVisionMaskRef = useRef(false);
  showVisionMaskRef.current = showVisionMask;
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [activePreset, setActivePreset] = useState<ColorPresetId>('neon-green');
  const [activeColor, setActiveColor] = useState<ColorTarget>(COLOR_PRESETS['neon-green']);
  const [confidence, setConfidence] = useState(0);
  const [latencyMs, setLatencyMs] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [countdownLabel, setCountdownLabel] = useState<'3' | '2' | '1' | 'SPIN!' | null>(null);
  const [recordProgress, setRecordProgress] = useState(0);
  const [captureStatus, setCaptureStatus] = useState<string | null>(null);
  const countdownTimersRef = useRef<number[]>([]);

  const onTrialCapturedRef = useRef(onTrialCaptured);
  onTrialCapturedRef.current = onTrialCaptured;

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const procCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const trackerRef = useRef<BallTracker>(
    new BallTracker({
      gridWidth: 320,
      gridHeight: 240,
      target: COLOR_PRESETS['neon-green'],
      morphCloseRadius: 2,
      trackingMode: 'hybrid',
    })
  );
  const maskCanvasRef = useRef<HTMLCanvasElement | null>(null);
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

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = 320;
    maskCanvas.height = 240;
    maskCanvasRef.current = maskCanvas;
    const maskCtx = maskCanvas.getContext('2d');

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
        let lastHudUpdateMs = 0;

        const loop = (now: number) => {
          if (cancelled) return;
          const display = displayCanvasRef.current;
          const dCtx = display?.getContext('2d');
          if (video.readyState >= 2 && procCtx && display && dCtx) {
            procCtx.save();
            procCtx.scale(-1, 1);
            procCtx.drawImage(video, -320, 0, 320, 240);
            procCtx.restore();

            const frame = procCtx.getImageData(0, 0, 320, 240);
            lastFrameRef.current = frame;

            const tSec = (now - t0) / 1000;
            const res = trackerRef.current.processFrame(frame, tSec);
            if (now - lastHudUpdateMs >= 100) {
              lastHudUpdateMs = now;
              setConfidence(res.point.confidence);
              setLatencyMs(res.processingTimeMs);
            }

            if (res.point.confidence > 0.35) {
              trailRef.current.push({ nx: res.point.nx, ny: res.point.ny });
              if (trailRef.current.length > 90) trailRef.current.shift();
            }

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
                    onTrialCapturedRef.current(captured);
                    if (!RECORDED_COACH) {
                      fetch('/api/debug/capture', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                          pointsCount: pts.length,
                          validCount,
                          durationSec: captured.durationSec,
                          circleFit: captured.circleFit,
                          fittedModel: captured.fittedModel,
                          sampleHead: captured.samples.slice(0, 6),
                        }),
                      }).catch(() => {});
                    }
                    setCaptureStatus(
                      `Captured! Pratt circle fit ${(captured.circleFit.quality * 100).toFixed(0)}%, R² = ${(captured.fittedModel.rSquared ?? 0).toFixed(3)}, T = ${captured.fittedModel.period.toFixed(2)}s`
                    );
                  } catch (err) {
                    setCaptureStatus(
                      `Fit failed: ${err instanceof Error ? err.message : 'Spin smoothly in a full circle.'}`
                    );
                  }
                }
              }
            }

            const rect = display.getBoundingClientRect();
            if (rect.width >= 4 && rect.height >= 4) {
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

            // Optional diagnostic Vision Mask overlay (shows color/motion/hybrid pixels live!)
            if (showVisionMaskRef.current && maskCtx) {
              const maskData = trackerRef.current.getLastMaskOverlay();
              if (maskData && maskData.length === 320 * 240 * 4) {
                const img = new ImageData(new Uint8ClampedArray(maskData), 320, 240);
                maskCtx.putImageData(img, 0, 0);
                dCtx.save();
                dCtx.globalAlpha = 0.65;
                dCtx.drawImage(maskCanvas, 0, 0, w, h);
                dCtx.restore();
              }
            }

            if (trailRef.current.length > 2) {
              dCtx.strokeStyle = '#1C4ED8';
              dCtx.lineWidth = 2.4;
              dCtx.beginPath();
              trailRef.current.forEach((pt, idx) => {
                const px = pt.nx * w;
                const py = pt.ny * h;
                if (idx === 0) dCtx.moveTo(px, py);
                else dCtx.lineTo(px, py);
              });
              dCtx.stroke();
            }

            if (res.point.confidence > 0.3) {
              const bx = res.point.nx * w;
              const by = res.point.ny * h;
              const br = Math.max(14, res.point.radiusNorm * Math.min(w, h));

              dCtx.strokeStyle = '#E63B2E';
              dCtx.lineWidth = 2.5;
              dCtx.beginPath();
              dCtx.arc(bx, by, br, 0, Math.PI * 2);
              dCtx.stroke();

              dCtx.fillStyle = '#D98A00';
              dCtx.beginPath();
              dCtx.arc(bx, by, 4.5, 0, Math.PI * 2);
              dCtx.fill();
            }

            dCtx.restore();
            }
          }

          rafId = requestAnimationFrame(loop);
        };

        rafId = requestAnimationFrame(loop);
      } catch (err) {
        setCameraError(
          err instanceof Error
            ? err.message
            : 'Camera permission denied or unavailable. Use Demo Trials below.'
        );
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [mode]);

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

  const clearCountdownTimers = () => {
    countdownTimersRef.current.forEach((id) => window.clearTimeout(id));
    countdownTimersRef.current = [];
  };

  useEffect(() => () => clearCountdownTimers(), []);

  const cancelCountdown = () => {
    clearCountdownTimers();
    setCountdownLabel(null);
    recordingRef.current.active = false;
    setIsRecording(false);
    setRecordProgress(0);
  };

  const beginCaptureNow = () => {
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

  const startRecording = () => {
    clearCountdownTimers();
    setCaptureStatus(null);
    setRecordProgress(0);
    setCountdownLabel('3');
    playCountdownBeep(440, 120);

    const t1 = window.setTimeout(() => {
      setCountdownLabel('2');
      playCountdownBeep(440, 120);
    }, 1000);
    const t2 = window.setTimeout(() => {
      setCountdownLabel('1');
      playCountdownBeep(440, 120);
    }, 2000);
    const t3 = window.setTimeout(() => {
      setCountdownLabel('SPIN!');
      playCountdownBeep(880, 180);
      beginCaptureNow();
    }, 3000);
    const t4 = window.setTimeout(() => {
      setCountdownLabel(null);
    }, 3550);

    countdownTimersRef.current = [t1, t2, t3, t4];
  };

  return (
    <div className="relative w-full h-full flex flex-col atelier-paper">
      {/* Borderless Editorial Mode Switcher (Live Webcam FIRST on left!) */}
      <div className="absolute top-4 left-6 z-20 flex items-center gap-4 text-[14px]">
        <button
          onClick={() => setMode('webcam')}
          className={`pb-0.5 flex items-center gap-1.5 transition cursor-pointer ${
            mode === 'webcam'
              ? 'font-bold text-[#E63B2E] border-b-2 border-[#E63B2E]'
              : 'font-semibold text-[#2D2924] hover:text-[#181613]'
          }`}
        >
          <Camera className="w-4 h-4" />
          Live Webcam (Netted Ball)
        </button>
        <span className="text-[#181613]/25">/</span>
        <button
          onClick={() => setMode('demo')}
          className={`pb-0.5 transition cursor-pointer ${
            mode === 'demo'
              ? 'font-bold text-[#181613] border-b-2 border-[#181613]'
              : 'font-semibold text-[#2D2924] hover:text-[#181613]'
          }`}
        >
          Demo Trials
        </button>
      </div>

      {mode === 'demo' ? (
        <div className="relative flex-1 w-full h-full">
          <MotionStage2D
            trial={trial}
            visualState={visualState}
            visualThemeMode={visualThemeMode}
            studentPrediction={studentPrediction}
            onSeekTime={onSeekTime}
          />
          {/* Minimal Floating Trial Notes (projector contrast) */}
          <div className="absolute top-14 left-6 z-20 max-w-sm">
            <div className="font-mono text-[13px] font-bold text-[#1C4ED8]">{trial.label}</div>
            <p className="mt-1 text-[13px] leading-relaxed text-[#2D2924] font-medium">
              {DEMO_TRIAL_SPECS[trial.id.replace('demo-', '') as DemoTrialPresetId]?.description ??
                `Measured trial · A = ${trial.fittedModel.amplitude.toFixed(1)} ${trial.unitLabel}, T = ${trial.fittedModel.period.toFixed(2)}s`}
            </p>
            <div className="mt-2.5 flex items-center gap-3.5 text-[13px]">
              {(['standard', 'large_radius', 'shifted_up', 'fast_spin'] as DemoTrialPresetId[]).map(
                (id) => (
                  <button
                    key={id}
                    onClick={() => onSelectDemoPreset(id)}
                    className={`pb-0.5 transition cursor-pointer ${
                      trial.id === `demo-${id}` || trial.id === id
                        ? 'font-bold text-[#181613] border-b-2 border-[#181613]'
                        : 'font-semibold text-[#2D2924] hover:text-[#181613]'
                    }`}
                  >
                    {id === 'standard'
                      ? 'Standard'
                      : id === 'large_radius'
                        ? 'Large A'
                        : id === 'shifted_up'
                          ? 'Shifted +D'
                          : 'Fast B'}
                  </button>
                )
              )}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex-1 w-full grid grid-cols-1 lg:grid-cols-12 pt-14 pb-6 px-6 gap-8 min-h-0">
          {/* Left 8 cols: Clean Webcam Viewport */}
          <div className="lg:col-span-8 relative flex items-center justify-center bg-[#EFEAE0] border border-[#181613]/14 overflow-hidden">
            <video ref={videoRef} playsInline muted autoPlay className="hidden" />
            {cameraError ? (
              <div className="max-w-md text-center p-8">
                <CameraOff className="w-9 h-9 text-[#E63B2E] mx-auto mb-3" />
                <div className="font-serif-editorial text-2xl text-[#181613]">Webcam Unavailable</div>
                <p className="mt-1.5 text-[12.5px] text-[#2D2924] leading-relaxed">{cameraError}</p>
                <button
                  onClick={() => setMode('demo')}
                  className="mt-4 px-5 py-2 rounded-full text-xs font-semibold bg-[#181613] hover:bg-[#E63B2E] text-[#F7F3EA] transition cursor-pointer"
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
                <div className="absolute top-3 left-3 px-2.5 py-1 bg-[#F7F3EA]/90 text-[10.5px] font-mono text-[#181613] flex items-center gap-2">
                  <Crosshair className="w-3.5 h-3.5 text-[#E63B2E]" />
                  Click on ball to calibrate · {latencyMs.toFixed(1)} ms/frame
                </div>
                {countdownLabel && (
                  <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-[#181613]/40 backdrop-blur-[2px]">
                    <div className="font-serif-editorial text-[112px] leading-none font-bold text-[#F7F3EA] drop-shadow-md select-none">
                      {countdownLabel}
                    </div>
                    <div className="mt-2 font-mono text-[13px] font-bold uppercase tracking-[0.14em] text-[#F7F3EA]/90">
                      {countdownLabel === 'SPIN!'
                        ? 'Recording 3.5s of steady rotation…'
                        : 'Step back & start spinning steadily'}
                    </div>
                    {countdownLabel !== 'SPIN!' && (
                      <button
                        onClick={cancelCountdown}
                        className="mt-5 px-5 py-1.5 rounded-full bg-[#F7F3EA]/90 hover:bg-[#F7F3EA] text-[#181613] text-[13px] font-bold transition cursor-pointer"
                      >
                        Cancel
                      </button>
                    )}
                  </div>
                )}
                {isRecording && (
                  <div className="absolute bottom-4 left-4 right-4 bg-[#F7F3EA]/95 border border-[#E63B2E] p-3">
                    <div className="flex items-center justify-between text-xs font-medium text-[#E63B2E] mb-1.5">
                      <span>Recording 3.5s Spin — keep spinning steadily</span>
                      <span className="font-mono">{Math.round(recordProgress * 100)}%</span>
                    </div>
                    <div className="w-full h-1 bg-[#181613]/15 overflow-hidden">
                      <div
                        className="h-full bg-[#E63B2E] transition-all duration-75"
                        style={{ width: `${recordProgress * 100}%` }}
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Right 4 cols: Borderless Calibration Column */}
          <div className="lg:col-span-4 lg:border-l border-[#181613]/12 lg:pl-7 flex flex-col justify-between gap-6">
            <div className="flex flex-col gap-5">
              <div>
                <div className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-[#0D8A65]">
                  Optical Sensing · Netted Ball Ready
                </div>

                {/* Borderless Tracking Mode Switcher: Hybrid (Auto) | Motion Lock | Colour */}
                <div className="mt-2.5 flex items-center gap-3 text-[13px]">
                  {(
                    [
                      { id: 'hybrid', label: 'Hybrid (Auto)' },
                      { id: 'motion', label: 'Motion Lock' },
                      { id: 'color', label: 'Colour' },
                    ] as const
                  ).map((tm) => (
                    <button
                      key={tm.id}
                      onClick={() => {
                        setTrackingMode(tm.id);
                        trackerRef.current.setTrackingMode(tm.id);
                        trailRef.current = [];
                      }}
                      className={`pb-0.5 transition cursor-pointer ${
                        trackingMode === tm.id
                          ? 'font-bold text-[#181613] border-b-2 border-[#E63B2E]'
                          : 'font-semibold text-[#2D2924] hover:text-[#181613]'
                      }`}
                    >
                      {tm.label}
                    </button>
                  ))}
                </div>

                <p className="mt-2 text-[13px] text-[#2D2924] leading-relaxed">
                  Motion Lock tracks any spinning object under stage lighting with zero colour
                  calibration.
                </p>

                <div className="mt-2.5">
                  <button
                    onClick={() => setShowVisionMask((v) => !v)}
                    className={`font-mono text-[12px] font-bold pb-0.5 transition cursor-pointer ${
                      showVisionMask
                        ? 'text-[#1C4ED8] border-b-2 border-[#1C4ED8]'
                        : 'text-[#2D2924] hover:text-[#181613]'
                    }`}
                  >
                    {showVisionMask ? '● Vision Mask: ON' : '○ Vision Mask: OFF'}
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-3 border-t border-[#181613]/12 pt-4">
                {(Object.keys(COLOR_PRESETS) as ColorPresetId[]).map((id) => {
                  const p = COLOR_PRESETS[id];
                  return (
                    <button
                      key={id}
                      onClick={() => handleSelectColorPreset(id)}
                      className={`flex items-center gap-1.5 text-[12px] pb-0.5 transition cursor-pointer ${
                        activePreset === id
                          ? 'font-semibold text-[#181613] border-b border-[#181613]'
                          : 'text-[#2D2924] hover:text-[#181613]'
                      }`}
                    >
                      <span
                        className="w-2.5 h-2.5 rounded-full border border-black/20"
                        style={{ backgroundColor: p.swatchHex }}
                      />
                      <span>{p.name.split(' ')[0]}</span>
                    </button>
                  );
                })}
              </div>

              <div className="border-t border-[#181613]/12 pt-4">
                <div className="flex items-center justify-between text-[11.5px] mb-1.5">
                  <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#2D2924]">
                    Ball Lock Confidence
                  </span>
                  <span className="font-mono font-semibold text-[#0D8A65]">
                    {Math.round(confidence * 100)}%
                  </span>
                </div>
                <div className="w-full h-1 bg-[#181613]/12 overflow-hidden">
                  <div
                    className="h-full bg-[#0D8A65] transition-all duration-100"
                    style={{ width: `${Math.round(confidence * 100)}%` }}
                  />
                </div>
                <div className="mt-2 font-mono text-[10.5px] text-[#2D2924]">
                  Active target: <span className="text-[#181613]">{activeColor.name}</span>
                </div>
              </div>

              {captureStatus && (
                <div className="border-l-2 border-[#0D8A65] pl-3 py-0.5 text-[12px] text-[#181613] flex items-start gap-2">
                  {captureStatus.startsWith('Captured!') ? (
                    <CheckCircle2 className="w-4 h-4 text-[#0D8A65] shrink-0 mt-0.5" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-[#D98A00] shrink-0 mt-0.5" />
                  )}
                  <span>{captureStatus}</span>
                </div>
              )}
            </div>

            <div className="flex flex-col gap-2.5 border-t border-[#181613]/15 pt-4">
              <button
                onClick={startRecording}
                disabled={isRecording || countdownLabel !== null || Boolean(cameraError)}
                className="w-full py-2.5 rounded-full text-[14.5px] font-bold bg-[#E63B2E] hover:bg-[#181613] disabled:opacity-40 text-[#F7F3EA] flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <CircleDot className="w-4 h-4" />
                {countdownLabel
                  ? `Get Ready (${countdownLabel})…`
                  : isRecording
                    ? 'Recording Spin...'
                    : 'Record 4s Spin'}
              </button>

              <button
                onClick={onAdvanceToProject}
                className="w-full py-2 text-[14px] font-bold text-[#181613] hover:text-[#1C4ED8] flex items-center justify-center gap-1.5 transition cursor-pointer"
              >
                Continue to 03 Project
                <ArrowRight className="w-4 h-4" />
              </button>

              {/* Secondary 1-click recorded demo fallback */}
              <div className="pt-2 border-t border-[#181613]/12">
                <div className="font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#2D2924] mb-1.5">
                  No ball handy? Try a recorded spin:
                </div>
                <div className="flex flex-wrap gap-3 text-[13.5px]">
                  {(['standard', 'large_radius', 'shifted_up', 'fast_spin'] as DemoTrialPresetId[]).map(
                    (id) => (
                      <button
                        key={id}
                        onClick={() => {
                          onSelectDemoPreset(id);
                          setMode('demo');
                        }}
                        className="font-semibold text-[#1C4ED8] hover:text-[#E63B2E] underline underline-offset-4 cursor-pointer"
                      >
                        {id === 'standard'
                          ? 'Standard'
                          : id === 'large_radius'
                            ? 'Large A'
                            : id === 'shifted_up'
                              ? 'Shifted +D'
                              : 'Fast B'}
                      </button>
                    )
                  )}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

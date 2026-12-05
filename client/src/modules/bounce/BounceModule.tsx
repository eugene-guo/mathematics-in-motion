import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Camera, CameraOff, CircleDot, Crosshair } from 'lucide-react';
import type { RawTrackingPoint } from '../../../../shared/contracts';
import {
  BallTracker,
  COLOR_PRESETS,
  type ColorPresetId,
  type TrackingMode,
} from '../../engine/tracker';
import {
  BOUNCE_PRESET_SPECS,
  GRAVITY_CM_PER_SEC2,
  createBouncePresetTrial,
  createSimulatedBounceTrial,
  detectBouncePeaks,
  evaluateBounceHeight,
  fitGeometricDecay,
  interpolateBounceHeight,
  type BouncePresetId,
  type BounceSample,
  type BounceTrial,
} from './bounceEngine';

export interface BounceModuleProps {
  /** Optional callback whenever the active ratio or preset changes */
  onSummaryChange?: (summary: {
    presetId: BouncePresetId;
    source: 'measured' | 'simulated';
    commonRatio: number;
    energyLostPct: number;
  }) => void;
}

const PRESET_ORDER: BouncePresetId[] = ['tennis', 'basketball', 'ping_pong'];

export const BounceModule: React.FC<BounceModuleProps> = ({ onSummaryChange }) => {
  const [mode, setMode] = useState<'webcam' | 'analysis'>('webcam');
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('hybrid');
  const [showVisionMask, setShowVisionMask] = useState(false);
  const showVisionMaskRef = useRef(false);
  showVisionMaskRef.current = showVisionMask;
  const [activePresetColor, setActivePresetColor] = useState<ColorPresetId>('neon-green');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [confidence, setConfidence] = useState(0);
  const [latencyMs, setLatencyMs] = useState(0);
  const [isRecording, setIsRecording] = useState(false);
  const [recordProgress, setRecordProgress] = useState(0);
  const [captureNote, setCaptureNote] = useState<string | null>(null);
  const [capturedTrial, setCapturedTrial] = useState<BounceTrial | null>(null);

  const [presetId, setPresetId] = useState<BouncePresetId>('tennis');
  const [simRatio, setSimRatio] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [playTimeSec, setPlayTimeSec] = useState<number>(0);
  const [revealFormula, setRevealFormula] = useState<boolean>(false);
  const [selectedBounceIdx, setSelectedBounceIdx] = useState<number>(1);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const camCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameRef = useRef<ImageData | null>(null);
  const trackerRef = useRef<BallTracker>(
    new BallTracker({
      gridWidth: 320,
      gridHeight: 240,
      target: COLOR_PRESETS['neon-green'],
      morphCloseRadius: 2,
      trackingMode: 'hybrid',
    })
  );
  const recRef = useRef<{ active: boolean; startMs: number; points: RawTrackingPoint[] }>({
    active: false,
    startMs: 0,
    points: [],
  });

  const measuredTrial = useMemo(
    () => capturedTrial ?? createBouncePresetTrial(presetId),
    [capturedTrial, presetId]
  );
  const presetSpec = BOUNCE_PRESET_SPECS[presetId];

  // Live Webcam Ball-Drop Tracker (deps strictly [mode] + 10Hz HUD throttle — ZERO flashing!)
  useEffect(() => {
    if (mode !== 'webcam') return;
    let stream: MediaStream | null = null;
    let rafId = 0;
    let cancelled = false;
    setCameraError(null);
    trackerRef.current.reset();

    const procCanvas = document.createElement('canvas');
    procCanvas.width = 320;
    procCanvas.height = 240;
    const procCtx = procCanvas.getContext('2d', { willReadFrequently: true });

    const maskCanvas = document.createElement('canvas');
    maskCanvas.width = 320;
    maskCanvas.height = 240;
    const maskCtx = maskCanvas.getContext('2d');

    const startCam = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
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
        let lastHudMs = 0;

        const loop = (now: number) => {
          if (cancelled) return;
          const display = camCanvasRef.current;
          const dCtx = display?.getContext('2d');
          if (video.readyState >= 2 && procCtx && display && dCtx) {
            procCtx.save();
            procCtx.scale(-1, 1);
            procCtx.drawImage(video, -320, 0, 320, 240);
            procCtx.restore();

            const frame = procCtx.getImageData(0, 0, 320, 240);
            lastFrameRef.current = frame;

            const res = trackerRef.current.processFrame(frame, (now - t0) / 1000);
            if (now - lastHudMs >= 100) {
              lastHudMs = now;
              setConfidence(res.point.confidence);
              setLatencyMs(res.processingTimeMs);
            }

            if (recRef.current.active) {
              const elapsed = (now - recRef.current.startMs) / 1000;
              setRecordProgress(Math.min(1, elapsed / 4.0));
              recRef.current.points.push({ ...res.point, t: elapsed });

              if (elapsed >= 4.0) {
                recRef.current.active = false;
                setIsRecording(false);
                setRecordProgress(1);

                const valid = recRef.current.points.filter((p) => p.confidence >= 0.35);
                if (valid.length < 18) {
                  setCaptureNote(
                    `Only ${valid.length} tracked frames — drop the ball cleanly in front of the camera and try again.`
                  );
                } else {
                  const maxNy = Math.max(...valid.map((p) => p.ny));
                  const minNy = Math.min(...valid.map((p) => p.ny));
                  const span = Math.max(0.08, maxNy - minNy);
                  const tStart = valid[0].t;
                  const samples: BounceSample[] = valid.map((p) => ({
                    t: p.t - tStart,
                    y: Math.max(0, ((maxNy - p.ny) / span) * 160),
                  }));
                  const peaks = detectBouncePeaks(samples);
                  if (peaks.length >= 2) {
                    const decayFit = fitGeometricDecay(peaks);
                    const liveTrial: BounceTrial = {
                      id: `webcam-bounce-${Date.now()}`,
                      presetId: 'tennis',
                      label: `Live Ball Drop (r ≈ ${decayFit.commonRatio.toFixed(2)})`,
                      description: 'Measured live via webcam ball-drop tracking.',
                      source: 'measured',
                      gravityCmPerSec2: GRAVITY_CM_PER_SEC2,
                      durationSec: samples[samples.length - 1].t,
                      samples,
                      peaks,
                      decayFit,
                    };
                    setCapturedTrial(liveTrial);
                    setSimRatio(null);
                    setPlayTimeSec(0);
                    setIsPlaying(true);
                    setMode('analysis');
                    setCaptureNote(null);
                  } else {
                    setCaptureNote(
                      'Need at least 2 bounce peaks — drop from higher so 2+ rebounds stay in frame!'
                    );
                  }
                }
              }
            }

            const rect = display.getBoundingClientRect();
            if (rect.width >= 4 && rect.height >= 4) {
              const dpr = window.devicePixelRatio || 1;
              const tw = Math.round(rect.width * dpr);
              const th = Math.round(rect.height * dpr);
              if (display.width !== tw || display.height !== th) {
                display.width = tw;
                display.height = th;
              }
              dCtx.save();
              dCtx.scale(dpr, dpr);
              const w = rect.width;
              const h = rect.height;

              dCtx.save();
              dCtx.scale(-1, 1);
              dCtx.drawImage(video, -w, 0, w, h);
              dCtx.restore();

              if (showVisionMaskRef.current && maskCtx) {
                const mask = trackerRef.current.getLastMaskOverlay();
                if (mask && mask.length === 320 * 240 * 4) {
                  maskCtx.putImageData(new ImageData(new Uint8ClampedArray(mask), 320, 240), 0, 0);
                  dCtx.save();
                  dCtx.globalAlpha = 0.65;
                  dCtx.drawImage(maskCanvas, 0, 0, w, h);
                  dCtx.restore();
                }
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
            : 'Camera permission unavailable. Use a recorded ball drop below.'
        );
      }
    };

    void startCam();
    return () => {
      cancelled = true;
      cancelAnimationFrame(rafId);
      if (stream) stream.getTracks().forEach((t) => t.stop());
    };
  }, [mode]);

  const activeTrial = useMemo(() => {
    if (simRatio === null) return measuredTrial;
    return createSimulatedBounceTrial({
      h0Cm: measuredTrial.decayFit.h0,
      commonRatio: simRatio,
      numBounces: 7,
      presetId,
      label: `Simulated ${presetSpec.shortLabel} (r = ${simRatio.toFixed(2)})`,
    });
  }, [measuredTrial, presetId, presetSpec.shortLabel, simRatio]);

  const isSimulated = simRatio !== null;
  const effectiveRatio = activeTrial.decayFit.commonRatio;
  const effectiveEnergyLoss = activeTrial.decayFit.energyLostPct;

  useEffect(() => {
    onSummaryChange?.({
      presetId,
      source: isSimulated ? 'simulated' : 'measured',
      commonRatio: effectiveRatio,
      energyLostPct: effectiveEnergyLoss,
    });
  }, [effectiveEnergyLoss, effectiveRatio, isSimulated, onSummaryChange, presetId]);

  // Smooth 60fps playback loop
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastMs = performance.now();

    const step = (nowMs: number) => {
      const dt = Math.min(0.05, (nowMs - lastMs) / 1000);
      lastMs = nowMs;
      setPlayTimeSec((prev) => {
        const next = prev + dt;
        return next > activeTrial.durationSec + 0.6 ? 0 : next;
      });
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [activeTrial.durationSec, isPlaying]);

  // Render high-DPI parabolic trajectory & vertical drop column
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const rect = canvas.getBoundingClientRect();
    const cssW = Math.max(320, Math.round(rect.width || 680));
    const cssH = Math.max(240, Math.round(rect.height || 340));

    if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
      canvas.width = Math.round(cssW * dpr);
      canvas.height = Math.round(cssH * dpr);
    }

    ctx.save();
    ctx.scale(dpr, dpr);

    // Obsidian canvas background
    const bgGrad = ctx.createLinearGradient(0, 0, 0, cssH);
    bgGrad.addColorStop(0, '#F7F3EA');
    bgGrad.addColorStop(1, '#F7F3EA');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, cssW, cssH);

    const dropColX = 56;
    const padL = 114;
    const padR = 26;
    const padT = 28;
    const padB = 38;
    const plotW = cssW - padL - padR;
    const plotH = cssH - padT - padB;
    const floorY = cssH - padB;

    const maxH = Math.max(180, activeTrial.decayFit.h0 * 1.12);
    const maxT = Math.max(2.0, activeTrial.durationSec * 1.03);

    const toX = (t: number) => padL + (t / maxT) * plotW;
    const toY = (cm: number) => floorY - (cm / maxH) * plotH;

    // Horizontal height grid lines (every 40 cm)
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    for (let h = 0; h <= maxH; h += 40) {
      const y = toY(h);
      ctx.strokeStyle = h === 0 ? 'rgba(24, 22, 19, 0.28)' : 'rgba(148, 163, 184, 0.1)';
      ctx.lineWidth = h === 0 ? 1.5 : 1;
      ctx.beginPath();
      ctx.moveTo(dropColX - 24, y);
      ctx.lineTo(cssW - padR, y);
      ctx.stroke();

      ctx.fillStyle = '#2D2924';
      ctx.fillText(`${h}`, padL - 32, y + 4);
    }

    // Time ticks along floor
    for (let s = 0; s <= Math.floor(maxT); s++) {
      const x = toX(s);
      ctx.strokeStyle = 'rgba(24, 22, 19, 0.06)';
      ctx.beginPath();
      ctx.moveTo(x, padT);
      ctx.lineTo(x, floorY);
      ctx.stroke();
      ctx.fillStyle = '#64748b';
      ctx.fillText(`${s}s`, x - 6, floorY + 18);
    }

    // Drop column vertical track
    ctx.strokeStyle = 'rgba(24, 22, 19, 0.28)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(dropColX, padT);
    ctx.lineTo(dropColX, floorY);
    ctx.stroke();
    ctx.fillStyle = '#64748b';
    ctx.fillText('DROP', dropColX - 15, floorY + 18);

    // Ghost measured peaks when in Simulated mode
    if (isSimulated) {
      ctx.strokeStyle = 'rgba(167, 139, 250, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      measuredTrial.samples.forEach((s, idx) => {
        const px = toX(s.t);
        const py = toY(s.y);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.setLineDash([]);

      for (const pk of measuredTrial.peaks) {
        ctx.fillStyle = 'rgba(167, 139, 250, 0.55)';
        ctx.beginPath();
        ctx.arc(toX(pk.t), toY(pk.heightCm), 3.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // Active parabolic trajectory (full faint + revealed up to playTimeSec)
    const clampedT = Math.min(playTimeSec, activeTrial.durationSec);
    const accent = isSimulated ? '#7C3AED' : presetSpec.accentHex;

    // Faint future path
    ctx.strokeStyle = isSimulated ? 'rgba(167, 139, 250, 0.22)' : 'rgba(56, 189, 248, 0.2)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    activeTrial.samples.forEach((s, idx) => {
      const px = toX(s.t);
      const py = toY(s.y);
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();

    // Bright traced path up to current time
    ctx.strokeStyle = accent;
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    let started = false;
    for (const s of activeTrial.samples) {
      if (s.t > clampedT) break;
      const px = toX(s.t);
      const py = toY(s.y);
      if (!started) {
        ctx.moveTo(px, py);
        started = true;
      } else {
        ctx.lineTo(px, py);
      }
    }
    ctx.stroke();

    // Smooth decay envelope connecting successive peaks when formula is revealed
    if (revealFormula && activeTrial.peaks.length >= 2) {
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.72)';
      ctx.lineWidth = 1.6;
      ctx.setLineDash([6, 4]);
      ctx.beginPath();
      activeTrial.peaks.forEach((pk, idx) => {
        const fittedH = evaluateBounceHeight(activeTrial.decayFit, pk.bounceIndex);
        const px = toX(pk.t);
        const py = toY(fittedH);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.setLineDash([]);
    }

    // Peak markers h_0, h_1, ...
    for (const pk of activeTrial.peaks) {
      if (pk.t > clampedT + 0.02) continue;
      const px = toX(pk.t);
      const py = toY(pk.heightCm);
      const isSelected = pk.bounceIndex === selectedBounceIdx;

      // Vertical drop stem from peak to floor
      ctx.strokeStyle = isSelected ? 'rgba(251, 191, 36, 0.55)' : 'rgba(24, 22, 19, 0.10)';
      ctx.lineWidth = isSelected ? 1.6 : 1;
      ctx.beginPath();
      ctx.moveTo(px, py);
      ctx.lineTo(px, floorY);
      ctx.stroke();

      ctx.fillStyle = isSelected ? '#D98A00' : '#0D8A65';
      ctx.beginPath();
      ctx.arc(px, py, isSelected ? 5.5 : 4, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = isSelected ? '#fde68a' : '#2D2924';
      ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
      ctx.fillText(`h${pk.bounceIndex}`, px - 8, py - 10);
    }

    // Current ball position on both drop column and trajectory curve
    const curYcm = interpolateBounceHeight(activeTrial.samples, clampedT);
    const curPy = toY(curYcm);
    const curPx = toX(clampedT);

    // Amber projection beam connecting drop column to curve
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.45)';
    ctx.setLineDash([4, 4]);
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(dropColX, curPy);
    ctx.lineTo(curPx, curPy);
    ctx.stroke();
    ctx.setLineDash([]);

    // Glowing ball in drop column
    ctx.save();
    ctx.shadowColor = accent;
    ctx.shadowBlur = 14;
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(dropColX, curPy, 9, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Active dot on parabolic graph
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(curPx, curPy, 5, 0, Math.PI * 2);
    ctx.fill();

    // Top-right axis label
    ctx.fillStyle = '#2D2924';
    ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
    ctx.fillText('Height h [cm]', padL + 6, padT - 10);

    ctx.restore();
  }, [
    activeTrial,
    isSimulated,
    measuredTrial,
    playTimeSec,
    presetSpec.accentHex,
    revealFormula,
    selectedBounceIdx,
  ]);

  const handleSelectPreset = (id: BouncePresetId) => {
    setPresetId(id);
    setSimRatio(null);
    setPlayTimeSec(0);
    setIsPlaying(true);
    setSelectedBounceIdx(1);
  };

  const maxPeakH = Math.max(1, activeTrial.peaks[0]?.heightCm ?? 160);
  const selectedPeak =
    activeTrial.peaks[Math.min(selectedBounceIdx, activeTrial.peaks.length - 1)] ?? null;

  return (
    <div className="flex flex-col gap-4 text-[#181613]">
      {/* Module Top Header */}
      <div className="px-6 py-4 border-b border-[#181613]/15 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="font-serif-editorial text-[28px] leading-none text-[#181613]">
              Mathematics in <em className="italic text-[#0D8A65]">Bounce</em>
            </h2>
            <span
              className={`font-mono text-[12px] font-bold ${
                isSimulated ? 'text-[#7C3AED]' : 'text-[#0D8A65]'
              }`}
            >
              ● {isSimulated ? 'SIMULATED' : 'MEASURED'}
            </span>
          </div>
          <p className="text-[14px] font-medium text-[#2D2924] mt-1">
            Drop a ball in front of your webcam to discover geometric height decay hₙ = h₀ · rⁿ
          </p>
        </div>

        <div className="flex items-center gap-4 text-[14.5px]">
          <button
            type="button"
            onClick={() => setMode('webcam')}
            className={`pb-0.5 flex items-center gap-1.5 transition cursor-pointer ${
              mode === 'webcam'
                ? 'font-bold text-[#E63B2E] border-b-2 border-[#E63B2E]'
                : 'font-semibold text-[#2D2924] hover:text-[#181613]'
            }`}
          >
            <Camera className="w-4 h-4" />
            Live Webcam (Ball Drop)
          </button>
          <span className="text-[#181613]/25">/</span>
          <button
            type="button"
            onClick={() => setMode('analysis')}
            className={`pb-0.5 transition cursor-pointer ${
              mode === 'analysis'
                ? 'font-bold text-[#181613] border-b-2 border-[#181613]'
                : 'font-semibold text-[#2D2924] hover:text-[#181613]'
            }`}
          >
            Trajectory &amp; Peak Analysis
          </button>
        </div>
      </div>

      {mode === 'webcam' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 px-6 py-5">
          <div className="lg:col-span-8 relative min-h-[420px] flex items-center justify-center bg-[#EFEAE0] border border-[#181613]/15 overflow-hidden">
            <video ref={videoRef} playsInline muted autoPlay className="hidden" />
            {cameraError ? (
              <div className="max-w-md text-center p-8">
                <CameraOff className="w-10 h-10 text-[#E63B2E] mx-auto mb-3" />
                <div className="font-serif-editorial text-2xl text-[#181613]">Webcam Unavailable</div>
                <p className="mt-1.5 text-[14px] text-[#2D2924] leading-relaxed">{cameraError}</p>
                <button
                  type="button"
                  onClick={() => setMode('analysis')}
                  className="mt-4 px-5 py-2 rounded-full text-[14px] font-bold bg-[#181613] hover:bg-[#E63B2E] text-[#F7F3EA] transition cursor-pointer"
                >
                  Open Recorded Ball Drops
                </button>
              </div>
            ) : (
              <>
                <canvas
                  ref={camCanvasRef}
                  onClick={(e) => {
                    const c = camCanvasRef.current;
                    const frame = lastFrameRef.current;
                    if (!c || !frame) return;
                    const r = c.getBoundingClientRect();
                    trackerRef.current.calibrateAt(
                      frame,
                      Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)),
                      Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))
                    );
                    setCaptureNote('Calibrated target colour — drop the ball cleanly in frame!');
                  }}
                  className="w-full h-[440px] object-contain cursor-crosshair"
                />
                <div className="absolute top-3 left-3 px-3 py-1 bg-[#F7F3EA]/92 text-[12px] font-mono font-bold text-[#181613] flex items-center gap-2">
                  <Crosshair className="w-3.5 h-3.5 text-[#E63B2E]" />
                  Click ball to calibrate · {latencyMs.toFixed(1)} ms/frame
                </div>
                {isRecording && (
                  <div className="absolute bottom-4 left-4 right-4 bg-[#F7F3EA]/95 border border-[#E63B2E] p-3">
                    <div className="flex items-center justify-between text-[13px] font-bold text-[#E63B2E] mb-1.5">
                      <span>Recording 4s Bounce — drop the ball now!</span>
                      <span className="font-mono">{Math.round(recordProgress * 100)}%</span>
                    </div>
                    <div className="w-full h-1.5 bg-[#181613]/15 overflow-hidden">
                      <div
                        className="h-full bg-[#E63B2E]"
                        style={{ width: `${recordProgress * 100}%` }}
                      />
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="lg:col-span-4 lg:border-l border-[#181613]/15 lg:pl-7 flex flex-col justify-between gap-6">
            <div className="flex flex-col gap-5">
              <div>
                <div className="font-mono text-[11.5px] font-bold uppercase tracking-[0.12em] text-[#0D8A65]">
                  Live Ball-Drop Sensor
                </div>
                <div className="mt-2.5 flex items-center gap-3.5 text-[14px]">
                  {(
                    [
                      { id: 'hybrid', label: 'Hybrid (Auto)' },
                      { id: 'motion', label: 'Motion Lock' },
                      { id: 'color', label: 'Colour' },
                    ] as const
                  ).map((tm) => (
                    <button
                      key={tm.id}
                      type="button"
                      onClick={() => {
                        setTrackingMode(tm.id);
                        trackerRef.current.setTrackingMode(tm.id);
                      }}
                      className={`pb-0.5 transition cursor-pointer ${
                        trackingMode === tm.id
                          ? 'font-bold text-[#181613] border-b-2 border-[#E63B2E]'
                          : 'font-semibold text-[#2D2924]'
                      }`}
                    >
                      {tm.label}
                    </button>
                  ))}
                </div>
                <p className="mt-2 text-[14px] text-[#2D2924] leading-relaxed">
                  Drop a ball cleanly in front of the camera so 2+ rebounds stay in view.
                </p>
                <button
                  type="button"
                  onClick={() => setShowVisionMask((v) => !v)}
                  className={`mt-2 font-mono text-[12.5px] font-bold pb-0.5 cursor-pointer ${
                    showVisionMask ? 'text-[#1C4ED8] border-b-2 border-[#1C4ED8]' : 'text-[#2D2924]'
                  }`}
                >
                  {showVisionMask ? '● Vision Mask: ON' : '○ Vision Mask: OFF'}
                </button>
              </div>

              <div className="flex flex-wrap gap-3 border-t border-[#181613]/12 pt-4">
                {(Object.keys(COLOR_PRESETS) as ColorPresetId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => {
                      setActivePresetColor(id);
                      trackerRef.current.setPreset(id);
                    }}
                    className={`flex items-center gap-1.5 text-[13px] pb-0.5 cursor-pointer ${
                      activePresetColor === id
                        ? 'font-bold text-[#181613] border-b-2 border-[#181613]'
                        : 'font-semibold text-[#2D2924]'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-black/25"
                      style={{ backgroundColor: COLOR_PRESETS[id].swatchHex }}
                    />
                    <span>{COLOR_PRESETS[id].name.split(' ')[0]}</span>
                  </button>
                ))}
              </div>

              <div className="border-t border-[#181613]/12 pt-4">
                <div className="flex items-center justify-between text-[13px] mb-1.5">
                  <span className="font-mono font-bold uppercase text-[#2D2924]">
                    Ball Lock Confidence
                  </span>
                  <span className="font-mono font-bold text-[#0D8A65]">
                    {Math.round(confidence * 100)}%
                  </span>
                </div>
                <div className="w-full h-1.5 bg-[#181613]/12">
                  <div
                    className="h-full bg-[#0D8A65]"
                    style={{ width: `${Math.round(confidence * 100)}%` }}
                  />
                </div>
              </div>

              {captureNote && (
                <div className="border-l-2 border-[#D98A00] pl-3 text-[13.5px] font-medium text-[#181613]">
                  {captureNote}
                </div>
              )}
            </div>

            <div className="flex flex-col gap-3 border-t border-[#181613]/15 pt-4">
              <button
                type="button"
                disabled={isRecording || Boolean(cameraError)}
                onClick={() => {
                  setCaptureNote(null);
                  setRecordProgress(0);
                  setIsRecording(true);
                  recRef.current = { active: true, startMs: performance.now(), points: [] };
                }}
                className="w-full py-2.5 rounded-full text-[14.5px] font-bold bg-[#E63B2E] hover:bg-[#181613] disabled:opacity-40 text-[#F7F3EA] flex items-center justify-center gap-2 transition cursor-pointer"
              >
                <CircleDot className="w-4 h-4" />
                {isRecording ? 'Recording Bounce...' : 'Record 4s Bounce'}
              </button>

              <div className="pt-2 border-t border-[#181613]/12">
                <div className="font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-[#2D2924] mb-1.5">
                  No ball handy? Try a recorded drop:
                </div>
                <div className="flex flex-wrap gap-3.5 text-[14px]">
                  {PRESET_ORDER.map((id) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        setCapturedTrial(null);
                        handleSelectPreset(id);
                        setMode('analysis');
                      }}
                      className="font-semibold text-[#1C4ED8] hover:text-[#E63B2E] underline underline-offset-4 cursor-pointer"
                    >
                      {BOUNCE_PRESET_SPECS[id].shortLabel}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
      /* Main 2-column Discovery Stage */
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 px-6 py-4">
        {/* Left: Parabolic Drop Animation Canvas */}
        <div className="lg:col-span-7 studio-glass rounded-2xl p-4 flex flex-col gap-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[13.5px] font-mono uppercase tracking-wider text-[#2D2924]">
              Live Parabolic Trajectory &amp; Peak Extraction
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setIsPlaying((p) => !p)}
                className="px-2.5 py-1 rounded-lg text-[13.5px] font-medium bg-cyan-500/15 border border-cyan-400/40 text-[#1C4ED8] hover:bg-cyan-500/25"
              >
                {isPlaying ? 'Pause' : 'Play'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPlayTimeSec(0);
                  setIsPlaying(true);
                }}
                className="px-2.5 py-1 rounded-lg text-[13.5px] font-medium bg-[#EFEAE0] border border-[#181613]/15 text-[#181613]/85 hover:border-slate-500"
              >
                Replay Drop
              </button>
            </div>
          </div>

          <div className="relative rounded-xl overflow-hidden border border-[#181613]/12 bg-[#F7F3EA]">
            <canvas ref={canvasRef} className="w-full h-[320px] block" />
          </div>

          {/* Interactive Restitution / Ratio Slider */}
          <div className="studio-glass-subtle rounded-xl p-3 flex flex-col gap-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[13.5px] text-[#181613]/85 flex items-center gap-2">
                <span>Bounce Height Ratio</span>
                <span className="font-mono text-[#1C4ED8] font-semibold">
                  r = {effectiveRatio.toFixed(2)}
                </span>
                <span className="text-[#2D2924] font-mono">
                  (e = √r = {activeTrial.decayFit.restitution.toFixed(2)})
                </span>
              </label>
              {isSimulated && (
                <button
                  type="button"
                  onClick={() => setSimRatio(null)}
                  className="text-[11px] font-mono text-[#0D8A65] hover:text-emerald-200 underline"
                >
                  Reset to Measured ({measuredTrial.decayFit.commonRatio.toFixed(2)})
                </button>
              )}
            </div>
            <input
              type="range"
              min={0.4}
              max={0.93}
              step={0.01}
              value={Number(effectiveRatio.toFixed(2))}
              onChange={(e) => {
                setSimRatio(Number(e.target.value));
                setPlayTimeSec(999);
                setIsPlaying(false);
              }}
              className="w-full studio-slider slider-amber"
            />
            <div className="flex justify-between text-[11px] font-mono text-[#2D2924]">
              <span>0.40 (Dead bounce)</span>
              <span>0.72 (Tennis)</span>
              <span>0.85 (Ping-Pong)</span>
              <span>0.93 (Superball)</span>
            </div>
          </div>
        </div>

        {/* Right: Constant Ratio Stairstep & Exponential Law */}
        <div className="lg:col-span-5 studio-glass rounded-2xl p-4 flex flex-col justify-between gap-3">
          <div>
            <div className="flex items-center justify-between mb-2">
              <span className="text-[13.5px] font-mono uppercase tracking-wider text-[#2D2924]">
                Successive Peak Ratio Stairstep
              </span>
              <span className="text-[11px] font-mono text-[#D98A00]">
                Click a bar to inspect rₖ = hₖ / hₖ₋₁
              </span>
            </div>

            {/* Bar stairstep chart */}
            <div className="bg-[#F7F3EA] border border-[#181613]/12 rounded-xl p-3">
              <div className="h-44 flex items-end justify-between gap-1.5 pt-4">
                {activeTrial.peaks.slice(0, 8).map((pk) => {
                  const pct = Math.max(4, (pk.heightCm / maxPeakH) * 100);
                  const selected = pk.bounceIndex === selectedBounceIdx;
                  return (
                    <button
                      key={pk.bounceIndex}
                      type="button"
                      onClick={() => setSelectedBounceIdx(pk.bounceIndex)}
                      className="flex-1 h-full flex flex-col items-center justify-end gap-1 group focus:outline-none"
                    >
                      <span className="text-[10px] font-mono text-[#2D2924] group-hover:text-[#181613]">
                        {pk.heightCm.toFixed(0)}
                      </span>
                      <div
                        className={`w-full rounded-t-md transition-all ${
                          selected
                            ? 'bg-gradient-to-t from-amber-500/80 to-amber-300 shadow-[0_0_12px_rgba(251,191,36,0.45)]'
                            : isSimulated
                              ? 'bg-gradient-to-t from-violet-600/70 to-violet-400/80 hover:brightness-110'
                              : 'bg-gradient-to-t from-emerald-600/70 to-cyan-400/80 hover:brightness-110'
                        }`}
                        style={{ height: `${pct}%` }}
                      />
                      <span className="text-[10px] font-mono text-[#2D2924]">
                        n={pk.bounceIndex}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Selected bounce ratio callout */}
              {selectedPeak && (
                <div className="mt-3 pt-2.5 border-t border-[#181613]/12 flex items-center justify-between text-[13.5px] font-mono">
                  <span className="text-[#181613]/85">
                    Bounce n={selectedPeak.bounceIndex}:{' '}
                    <strong className="text-[#D98A00]">{selectedPeak.heightCm.toFixed(1)} cm</strong>
                  </span>
                  {selectedPeak.ratioFromPrev !== null ? (
                    <span className="text-[#0D8A65]">
                      h{selectedPeak.bounceIndex}/h{selectedPeak.bounceIndex - 1} ={' '}
                      <strong>{selectedPeak.ratioFromPrev.toFixed(3)}</strong>
                    </span>
                  ) : (
                    <span className="text-[#2D2924]">Initial drop h₀</span>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Energy Loss & GP Metrics */}
          <div className="grid grid-cols-2 gap-2.5">
            <div className="studio-glass-subtle rounded-xl p-3">
              <div className="text-[11px] font-mono text-[#2D2924]">ENERGY LOST / BOUNCE</div>
              <div className="text-xl font-mono font-semibold text-[#E63B2E] mt-0.5">
                {effectiveEnergyLoss.toFixed(1)}%
              </div>
              <div className="w-full h-1.5 rounded-full bg-[#EFEAE0] mt-1.5 overflow-hidden">
                <div
                  className="h-full bg-rose-400 rounded-full transition-all"
                  style={{ width: `${Math.min(100, Math.max(0, effectiveEnergyLoss))}%` }}
                />
              </div>
              <div className="text-[10px] font-mono text-[#2D2924] mt-1">(1 − r) × 100%</div>
            </div>

            <div className="studio-glass-subtle rounded-xl p-3">
              <div className="text-[11px] font-mono text-[#2D2924]">INFINITE GP DISTANCE</div>
              <div className="text-xl font-mono font-semibold text-[#1C4ED8] mt-0.5">
                {(activeTrial.decayFit.infiniteTotalDistanceCm / 100).toFixed(2)} m
              </div>
              <div className="text-[10px] font-mono text-[#2D2924] mt-2">
                Fit R² = {activeTrial.decayFit.rSquared.toFixed(4)}
              </div>
              <div className="text-[10px] font-mono text-[#2D2924]">
                h₀(1 + r)/(1 − r)
              </div>
            </div>
          </div>

          {/* Discovery Formula Reveal */}
          <div className="studio-glass-subtle rounded-xl p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[13.5px] font-medium text-[#181613]/85">
                {revealFormula ? 'Geometric Decay Model' : 'Notice the constant multiplier?'}
              </span>
              <button
                type="button"
                onClick={() => setRevealFormula((v) => !v)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-amber-500/15 border border-amber-400/40 text-amber-200 hover:bg-amber-500/25"
              >
                {revealFormula ? 'Hide Formula' : 'Reveal hₙ = h₀ · rⁿ'}
              </button>
            </div>
            {revealFormula ? (
              <div className="font-mono text-[14.5px] font-bold bg-[#F7F3EA] border border-[#D98A00]/40 rounded-lg px-3 py-2 text-[#D98A00]">
                hₙ = {activeTrial.decayFit.h0.toFixed(1)} · ({effectiveRatio.toFixed(3)})ⁿ cm
              </div>
            ) : (
              <p className="text-[13px] text-[#2D2924] leading-relaxed">
                Click adjacent bars above and compare <span className="font-mono text-[#0D8A65] font-bold">hₙ / hₙ₋₁</span>.
                Unlike arithmetic subtraction, each bounce multiplies height by the same ratio{' '}
                <span className="font-mono text-[#1C4ED8] font-bold">r</span>.
              </p>
            )}
          </div>
        </div>
      </div>
      )}
    </div>
  );
};

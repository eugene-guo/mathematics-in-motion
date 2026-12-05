import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eraser, Undo2, Sparkles, ArrowRight } from 'lucide-react';
import type { StudentPredictionPoint } from '../../../shared/contracts';
import { classifyPredictionShape } from '../data/demoTrials';

interface PredictCanvasProps {
  points: StudentPredictionPoint[];
  onChangePoints: (pts: StudentPredictionPoint[]) => void;
  onContinue: (keyframeJpegBase64?: string) => void;
}

export const PredictCanvas: React.FC<PredictCanvasProps> = ({
  points,
  onChangePoints,
  onContinue,
}) => {
  const sketchCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const orbitCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isDrawing, setIsDrawing] = useState(false);
  const [history, setHistory] = useState<StudentPredictionPoint[][]>([]);
  const activeStrokeRef = useRef<StudentPredictionPoint[]>([]);

  const classification = useMemo(() => classifyPredictionShape(points), [points]);

  // Subtle animated reference orbit on the left so student sees what motion they're predicting
  useEffect(() => {
    const canvas = orbitCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const start = performance.now();

    const render = (now: number) => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
      }
      ctx.save();
      ctx.scale(dpr, dpr);
      const w = rect.width;
      const h = rect.height;
      ctx.clearRect(0, 0, w, h);

      const cx = w * 0.44;
      const cy = h * 0.5;
      const r = Math.min(w * 0.3, h * 0.32);
      const t = (now - start) / 1000;
      const theta = ((2 * Math.PI) / 3.0) * t;
      const bx = cx + r * Math.cos(theta);
      const by = cy - r * Math.sin(theta);

      // Subtle axes
      ctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(cx - r - 20, cy);
      ctx.lineTo(cx + r + 20, cy);
      ctx.moveTo(cx, cy - r - 20);
      ctx.lineTo(cx, cy + r + 20);
      ctx.stroke();

      // Orbit ring
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      // Radius arm
      ctx.strokeStyle = 'rgba(34, 211, 238, 0.7)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(bx, by);
      ctx.stroke();

      // Subtle hint of vertical height on right edge
      const axisX = cx + r + 32;
      ctx.strokeStyle = 'rgba(251, 191, 36, 0.25)';
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(axisX, by);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = 'rgba(148, 163, 184, 0.3)';
      ctx.beginPath();
      ctx.moveTo(axisX, cy - r - 12);
      ctx.lineTo(axisX, cy + r + 12);
      ctx.stroke();

      // Height indicator dot
      ctx.fillStyle = '#fbbf24';
      ctx.shadowColor = 'rgba(251, 191, 36, 0.8)';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(axisX, by, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Orbiting ball
      ctx.fillStyle = '#22d3ee';
      ctx.shadowColor = 'rgba(34, 211, 238, 0.9)';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(bx, by, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Labels
      ctx.fillStyle = 'rgba(148, 163, 184, 0.75)';
      ctx.font = '500 11px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Height y', axisX, cy - r - 20);
      ctx.fillText('Constant-speed orbit', cx, cy + r + 32);

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Draw the student's sketch canvas
  useEffect(() => {
    const canvas = sketchCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    canvas.width = Math.round(rect.width * dpr);
    canvas.height = Math.round(rect.height * dpr);
    ctx.save();
    ctx.scale(dpr, dpr);

    const w = rect.width;
    const h = rect.height;
    const padL = 56;
    const padR = 28;
    const padT = 32;
    const padB = 44;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const midY = padT + plotH / 2;

    ctx.clearRect(0, 0, w, h);

    // Subtle grid
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    ctx.lineWidth = 1;
    for (let i = 0; i <= 8; i++) {
      const gx = padL + (i / 8) * plotW;
      ctx.beginPath();
      ctx.moveTo(gx, padT);
      ctx.lineTo(gx, padT + plotH);
      ctx.stroke();
    }
    for (let j = 0; j <= 4; j++) {
      const gy = padT + (j / 4) * plotH;
      ctx.beginPath();
      ctx.moveTo(padL, gy);
      ctx.lineTo(padL + plotW, gy);
      ctx.stroke();
    }

    // Midline & axes
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, padT + plotH);
    ctx.moveTo(padL, midY);
    ctx.lineTo(padL + plotW, midY);
    ctx.stroke();

    // Axis labels
    ctx.fillStyle = 'rgba(148, 163, 184, 0.78)';
    ctx.font = '500 11px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('Max (+A)', padL - 8, padT + plotH * 0.14 + 4);
    ctx.fillText('Mid (0)', padL - 8, midY + 4);
    ctx.fillText('Min (-A)', padL - 8, padT + plotH * 0.86 + 4);

    ctx.textAlign = 'center';
    ctx.fillText('Time t  →  (2 full rotations)', padL + plotW / 2, h - 14);

    // Subtle cycle divider
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.18)';
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(padL + plotW / 2, padT);
    ctx.lineTo(padL + plotW / 2, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = 'rgba(148, 163, 184, 0.5)';
    ctx.fillText('1 rev', padL + plotW * 0.5, padT - 10);

    // Draw student prediction curve
    if (points.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      ctx.shadowColor = 'rgba(251, 113, 133, 0.6)';
      ctx.shadowBlur = 12;

      ctx.beginPath();
      points.forEach((p, idx) => {
        const px = padL + p.tNorm * plotW;
        const py = midY - p.yNorm * (plotH * 0.36);
        if (idx === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.stroke();
      ctx.restore();
    } else {
      ctx.fillStyle = 'rgba(251, 113, 133, 0.45)';
      ctx.font = '500 14px Inter, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Click & drag here to sketch your predicted y(t) curve', padL + plotW / 2, midY - 20);
    }

    ctx.restore();
  }, [points]);

  const toNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): StudentPredictionPoint => {
    const canvas = sketchCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const padL = 56;
    const padR = 28;
    const padT = 32;
    const padB = 44;
    const plotW = rect.width - padL - padR;
    const plotH = rect.height - padT - padB;
    const midY = padT + plotH / 2;

    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const tNorm = Math.max(0, Math.min(1, (x - padL) / plotW));
    const yNorm = Math.max(-1.25, Math.min(1.25, (midY - y) / (plotH * 0.36)));
    return { tNorm, yNorm };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setHistory((h) => [...h.slice(-10), points]);
    const pt = toNormalizedPoint(e);
    activeStrokeRef.current = [pt];
    setIsDrawing(true);
    onChangePoints([pt]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawing) return;
    const pt = toNormalizedPoint(e);
    const prev = activeStrokeRef.current[activeStrokeRef.current.length - 1];
    if (!prev || Math.hypot(pt.tNorm - prev.tNorm, pt.yNorm - prev.yNorm) > 0.008) {
      const next = [...activeStrokeRef.current, pt];
      activeStrokeRef.current = next;
      onChangePoints(next);
    }
  };

  const handlePointerUp = () => {
    setIsDrawing(false);
  };

  const handleUndo = () => {
    if (history.length === 0) {
      onChangePoints([]);
      return;
    }
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    onChangePoints(prev);
  };

  const loadSamplePrediction = (kind: 'zigzag' | 'curved') => {
    setHistory((h) => [...h.slice(-10), points]);
    const pts: StudentPredictionPoint[] = [];
    const N = 80;
    for (let i = 0; i <= N; i++) {
      const tNorm = i / N;
      let yNorm = 0;
      if (kind === 'zigzag') {
        // Classic triangle-wave student misconception!
        const phase = (tNorm * 2) % 1;
        if (phase < 0.25) yNorm = phase * 4;
        else if (phase < 0.75) yNorm = 1 - (phase - 0.25) * 4;
        else yNorm = -1 + (phase - 0.75) * 4;
      } else {
        yNorm = Math.sin(tNorm * 4 * Math.PI);
      }
      pts.push({ tNorm, yNorm });
    }
    onChangePoints(pts);
  };

  return (
    <div className="h-full w-full flex flex-col lg:flex-row gap-4 p-5 pt-2">
      {/* Left: Constant-speed orbit reference */}
      <div className="lg:w-[32%] studio-glass rounded-2xl p-4 flex flex-col justify-between">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium uppercase tracking-wider text-cyan-400">
            <span className="h-2 w-2 rounded-full bg-cyan-400 animate-pulse" />
            Physical Question
          </div>
          <h2 className="mt-1.5 text-lg font-semibold text-slate-100">
            What shape does the height make?
          </h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Watch the ball spin at constant speed. Does its vertical height move up and down in a
            sharp zigzag, a smooth wave, or something else?
          </p>
        </div>

        <div className="relative flex-1 min-h-[210px] my-2">
          <canvas ref={orbitCanvasRef} className="w-full h-full block" />
        </div>

        <div className="rounded-xl bg-slate-900/70 border border-slate-800/80 p-3 text-xs text-slate-300">
          <div className="flex items-center justify-between">
            <span className="text-slate-400">Detected Prediction Shape</span>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-medium ${
                classification.tag === 'zigzag'
                  ? 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                  : classification.tag === 'curved'
                    ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                    : classification.tag === 'incomplete'
                      ? 'bg-slate-700/50 text-slate-400 border border-slate-600/40'
                      : 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
              }`}
            >
              {classification.label}
            </span>
          </div>
          <p className="mt-1.5 text-[11px] text-slate-400 leading-relaxed">
            {classification.description}
          </p>
        </div>
      </div>

      {/* Right: Interactive sketch pad */}
      <div className="flex-1 studio-glass rounded-2xl p-4 flex flex-col">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-800/70">
          <div className="flex items-center gap-2">
            <span className="inline-flex h-2.5 w-2.5 rounded-full bg-rose-400 shadow-[0_0_8px_#fb7185]" />
            <span className="text-sm font-medium text-slate-200">
              Your Predicted Height Curve <span className="font-mono text-rose-300">y(t)</span>
            </span>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              onClick={() => loadSamplePrediction('zigzag')}
              className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 border border-slate-700/60 transition flex items-center gap-1"
              title="Load common zigzag misconception"
            >
              <Sparkles className="w-3 h-3 text-amber-400" />
              Try Zigzag
            </button>
            <button
              onClick={() => loadSamplePrediction('curved')}
              className="px-2.5 py-1 rounded-lg text-xs font-medium bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 border border-slate-700/60 transition"
            >
              Try Wave
            </button>
            <button
              onClick={handleUndo}
              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 border border-slate-700/60 transition"
              title="Undo"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                setHistory((h) => [...h.slice(-10), points]);
                onChangePoints([]);
              }}
              className="p-1.5 rounded-lg bg-slate-800/80 hover:bg-rose-950/70 text-slate-300 hover:text-rose-300 border border-slate-700/60 transition"
              title="Clear sketch"
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                let jpeg: string | undefined;
                try {
                  jpeg = sketchCanvasRef.current?.toDataURL('image/jpeg', 0.72);
                } catch {}
                onContinue(jpeg);
              }}
              className="ml-1 px-3 py-1.5 rounded-lg text-xs font-semibold bg-cyan-500 hover:bg-cyan-400 text-slate-950 transition flex items-center gap-1.5 shadow-[0_0_16px_rgba(34,211,238,0.35)]"
            >
              Test It Live
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="relative flex-1 min-h-[280px] mt-2">
          <canvas
            ref={sketchCanvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="w-full h-full block cursor-crosshair touch-none rounded-xl"
          />
        </div>
      </div>
    </div>
  );
};

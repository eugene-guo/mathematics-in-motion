import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Eraser, Undo2, ArrowRight } from 'lucide-react';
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

  // Subtle animated Ferris reference on the left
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

      // Subtle spokes
      ctx.strokeStyle = 'rgba(28, 78, 216, 0.2)';
      ctx.lineWidth = 1;
      for (let i = 0; i < 12; i++) {
        const a = theta + (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + r * Math.cos(a), cy - r * Math.sin(a));
        ctx.stroke();
      }

      // Orbit ring
      ctx.strokeStyle = '#1C4ED8';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      // Projection beam
      const axisX = cx + r + 32;
      ctx.strokeStyle = '#E63B2E';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(axisX, by);
      ctx.stroke();
      ctx.setLineDash([]);

      // Vertical height line
      ctx.strokeStyle = 'rgba(24, 22, 19, 0.35)';
      ctx.beginPath();
      ctx.moveTo(axisX, cy - r - 12);
      ctx.lineTo(axisX, cy + r + 12);
      ctx.stroke();

      // Height indicator dot
      ctx.fillStyle = '#E63B2E';
      ctx.beginPath();
      ctx.arc(axisX, by, 4.5, 0, Math.PI * 2);
      ctx.fill();

      // Upright vermilion capsule
      ctx.fillStyle = '#E63B2E';
      ctx.strokeStyle = '#181613';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.roundRect(bx - 7, by - 5.5, 14, 11, 5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#2B2723';
      ctx.font = '700 12px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('HEIGHT h', axisX, cy - r - 20);
      ctx.fillText('CONSTANT-SPEED WHEEL', cx, cy + r + 28);

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Draw the student's sketch canvas directly on warm paper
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
    const padL = 64;
    const padR = 28;
    const padT = 32;
    const padB = 44;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const midY = padT + plotH / 2;

    ctx.clearRect(0, 0, w, h);

    // Delicate architectural ruling
    ctx.strokeStyle = 'rgba(24, 22, 19, 0.065)';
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
    ctx.strokeStyle = 'rgba(24, 22, 19, 0.36)';
    ctx.lineWidth = 1.25;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, padT + plotH);
    ctx.moveTo(padL, midY);
    ctx.lineTo(padL + plotW, midY);
    ctx.stroke();

    ctx.fillStyle = '#2B2723';
    ctx.font = '700 12.5px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('Max (+A)', padL - 10, padT + plotH * 0.14 + 4);
    ctx.fillText('Mid (0)', padL - 10, midY + 4);
    ctx.fillText('Min (−A)', padL - 10, padT + plotH * 0.86 + 4);

    ctx.textAlign = 'center';
    ctx.fillText('TIME t  →  (2 FULL ROTATIONS)', padL + plotW / 2, h - 14);

    // Cycle divider
    ctx.strokeStyle = 'rgba(24, 22, 19, 0.18)';
    ctx.setLineDash([4, 6]);
    ctx.beginPath();
    ctx.moveTo(padL + plotW / 2, padT);
    ctx.lineTo(padL + plotW / 2, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#6E685F';
    ctx.fillText('1 rev', padL + plotW * 0.5, padT - 10);

    // Student prediction curve in Riso Vermilion ink
    if (points.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#E63B2E';
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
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
      ctx.fillStyle = 'rgba(230, 59, 46, 0.55)';
      ctx.font = '500 14px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('Draw your predicted height curve y(t) across the paper', padL + plotW / 2, midY - 20);
    }

    ctx.restore();
  }, [points]);

  const toNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): StudentPredictionPoint => {
    const canvas = sketchCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const padL = 64;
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
    <div className="h-full w-full grid grid-cols-1 lg:grid-cols-12 atelier-paper">
      {/* Left 4 cols: Editorial Question & Orbit Reference */}
      <div className="lg:col-span-4 px-7 py-6 border-b lg:border-b-0 lg:border-r border-[#181613]/12 flex flex-col justify-between">
        <div>
          <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#E63B2E]">
            01 · Intuition Before Formula
          </div>
          <h2 className="mt-2 font-serif-editorial text-[34px] leading-[1.06] text-[#181613]">
            What shape does the capsule’s <em className="italic text-[#1C4ED8]">height</em> trace?
          </h2>
          <p className="mt-2.5 text-[13px] leading-relaxed text-[#6E685F]">
            Before watching the graph, sketch your instinct on the right. Does a steady-speed Ferris
            wheel rise and fall in a sharp zigzag, a smooth wave, or flat plateaus?
          </p>
        </div>

        <div className="relative flex-1 min-h-[200px] my-3">
          <canvas ref={orbitCanvasRef} className="w-full h-full block" />
        </div>

        <div className="border-t border-[#181613]/12 pt-4">
          <div className="flex items-baseline justify-between">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E685F]">
              Detected Shape
            </span>
            <span className="font-mono text-[11.5px] font-semibold text-[#E63B2E]">
              {classification.label}
            </span>
          </div>
          <p className="mt-1 text-[12px] text-[#6E685F] leading-relaxed">
            {classification.description}
          </p>
        </div>
      </div>

      {/* Right 8 cols: Borderless Sketch Sheet */}
      <div className="lg:col-span-8 px-7 py-6 flex flex-col min-h-0">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#181613]/12">
          <div className="flex items-center gap-2 text-[14.5px] font-bold text-[#181613]">
            <span className="w-2.5 h-2.5 rounded-full bg-[#E63B2E]" />
            <span>
              Your Predicted Height Curve <span className="font-mono text-[#E63B2E]">h</span>
            </span>
          </div>

          <div className="flex items-center gap-4 text-[12px]">
            <button
              onClick={() => loadSamplePrediction('zigzag')}
              className="text-[#6E685F] hover:text-[#181613] transition cursor-pointer"
            >
              Try Zigzag
            </button>
            <button
              onClick={() => loadSamplePrediction('curved')}
              className="text-[#6E685F] hover:text-[#181613] transition cursor-pointer"
            >
              Try Wave
            </button>
            <button
              onClick={handleUndo}
              className="text-[#6E685F] hover:text-[#181613] transition cursor-pointer"
              title="Undo"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => {
                setHistory((h) => [...h.slice(-10), points]);
                onChangePoints([]);
              }}
              className="text-[#6E685F] hover:text-[#E63B2E] transition cursor-pointer"
              title="Clear sketch"
            >
              <Eraser className="w-3.5 h-3.5" />
            </button>

            <span className="h-3.5 w-px bg-[#181613]/15" />

            <button
              onClick={() => {
                let jpeg: string | undefined;
                try {
                  jpeg = sketchCanvasRef.current?.toDataURL('image/jpeg', 0.72);
                } catch {}
                onContinue(jpeg);
              }}
              className="inline-flex items-center gap-1.5 font-semibold text-[#F7F3EA] bg-[#181613] hover:bg-[#E63B2E] px-4 py-1.5 rounded-full transition cursor-pointer"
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
            className="w-full h-full block cursor-crosshair touch-none"
          />
        </div>
      </div>
    </div>
  );
};

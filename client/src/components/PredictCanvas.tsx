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

  // High-contrast animated Ferris reference on the left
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

      const cx = w * 0.43;
      const cy = h * 0.5;
      const r = Math.min(w * 0.29, h * 0.32);
      const t = (now - start) / 1000;
      const theta = ((2 * Math.PI) / 3.0) * t;
      // Clockwise Ferris wheel: θ=0 at 9 o'clock, rising CW with positive h = A sin(θ)
      const bx = cx - r * Math.cos(theta);
      const by = cy - r * Math.sin(theta);

      // Structural spokes (rotating clockwise)
      ctx.strokeStyle = 'rgba(28, 78, 216, 0.28)';
      ctx.lineWidth = 1.25;
      for (let i = 0; i < 12; i++) {
        const a = theta + (i / 12) * Math.PI * 2;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx - r * Math.cos(a), cy - r * Math.sin(a));
        ctx.stroke();
      }

      // Orbit ring
      ctx.strokeStyle = '#1C4ED8';
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      // Projection beam
      const axisX = cx + r + 36;
      ctx.strokeStyle = '#E63B2E';
      ctx.setLineDash([5, 4]);
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.lineTo(axisX, by);
      ctx.stroke();
      ctx.setLineDash([]);

      // Vertical height line
      ctx.strokeStyle = 'rgba(24, 22, 19, 0.55)';
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(axisX, cy - r - 12);
      ctx.lineTo(axisX, cy + r + 12);
      ctx.stroke();

      // Height indicator dot
      ctx.fillStyle = '#E63B2E';
      ctx.beginPath();
      ctx.arc(axisX, by, 5.5, 0, Math.PI * 2);
      ctx.fill();

      // Upright vermilion capsule
      ctx.fillStyle = '#E63B2E';
      ctx.strokeStyle = '#181613';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.roundRect(bx - 8, by - 6.5, 16, 13, 5.5);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = '#181613';
      ctx.font = '700 13.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('HEIGHT h', axisX, cy - r - 20);
      ctx.fillText('STEADY-SPEED WHEEL', cx, cy + r + 30);

      ctx.restore();
      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // High-contrast sketch canvas on warm cotton paper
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
    const padL = 82;
    const padR = 28;
    const padT = 36;
    const padB = 48;
    const plotW = w - padL - padR;
    const plotH = h - padT - padB;
    const midY = padT + plotH / 2;

    ctx.clearRect(0, 0, w, h);

    // Crisp architectural ruling (projector visible)
    ctx.strokeStyle = 'rgba(24, 22, 19, 0.12)';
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
    ctx.strokeStyle = 'rgba(24, 22, 19, 0.58)';
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    ctx.moveTo(padL, padT);
    ctx.lineTo(padL, padT + plotH);
    ctx.moveTo(padL, midY);
    ctx.lineTo(padL + plotW, midY);
    ctx.stroke();

    ctx.fillStyle = '#181613';
    ctx.font = '700 14px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    ctx.fillText('Max (+A)', padL - 12, padT + plotH * 0.14 + 5);
    ctx.fillText('Mid (0)', padL - 12, midY + 5);
    ctx.fillText('Min (−A)', padL - 12, padT + plotH * 0.86 + 5);

    ctx.textAlign = 'center';
    ctx.fillText('TIME t  →  (2 FULL ROTATIONS)', padL + plotW / 2, h - 14);

    // Cycle divider
    ctx.strokeStyle = 'rgba(24, 22, 19, 0.34)';
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(padL + plotW / 2, padT);
    ctx.lineTo(padL + plotW / 2, padT + plotH);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = '#2D2924';
    ctx.fillText('1 rev', padL + plotW * 0.5, padT - 12);

    // Quarter-turn Mid / Max / Min anchor dots across 2 full rotations (students think through how to connect them!)
    const anchors: Array<{ tNorm: number; yNorm: number; label?: string }> = [
      { tNorm: 0, yNorm: 0, label: 'Mid' },
      { tNorm: 0.125, yNorm: 1, label: 'Max' },
      { tNorm: 0.25, yNorm: 0, label: 'Mid' },
      { tNorm: 0.375, yNorm: -1, label: 'Min' },
      { tNorm: 0.5, yNorm: 0, label: 'Mid' },
      { tNorm: 0.625, yNorm: 1 },
      { tNorm: 0.75, yNorm: 0 },
      { tNorm: 0.875, yNorm: -1 },
      { tNorm: 1.0, yNorm: 0 },
    ];
    anchors.forEach((a) => {
      const ax = padL + a.tNorm * plotW;
      const ay = midY - a.yNorm * (plotH * 0.36);
      ctx.fillStyle = '#D98A00';
      ctx.beginPath();
      ctx.arc(ax, ay, 6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#181613';
      ctx.lineWidth = 1.6;
      ctx.stroke();

      if (a.label) {
        ctx.fillStyle = '#181613';
        ctx.font = '700 12.5px "JetBrains Mono", monospace';
        ctx.textAlign = 'center';
        const labelOffset = a.yNorm > 0 ? -14 : a.yNorm < 0 ? 22 : -14;
        ctx.fillText(a.label, ax + (a.tNorm === 0 ? 14 : 0), ay + labelOffset);
      }
    });

    // Student prediction curve in bold Riso Vermilion ink
    if (points.length > 1) {
      ctx.save();
      ctx.strokeStyle = '#E63B2E';
      ctx.lineWidth = 3.8;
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
      ctx.fillStyle = '#2D2924';
      ctx.font = '600 14px "Plus Jakarta Sans", sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(
        'Sketch how height h connects Mid → Max → Mid → Min',
        padL + plotW / 2,
        padT + plotH * 0.96
      );
    }

    ctx.restore();
  }, [points]);

  const toNormalizedPoint = (e: React.PointerEvent<HTMLCanvasElement>): StudentPredictionPoint => {
    const canvas = sketchCanvasRef.current!;
    const rect = canvas.getBoundingClientRect();
    const padL = 82;
    const padR = 28;
    const padT = 36;
    const padB = 48;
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

  return (
    <div className="h-full w-full grid grid-cols-1 lg:grid-cols-12 atelier-paper">
      {/* Left 5 cols: Bold High-Contrast Editorial Question & Orbit Reference */}
      <div className="lg:col-span-5 px-7 py-6 border-b lg:border-b-0 lg:border-r border-[#181613]/15 flex flex-col justify-between">
        <div>
          <div className="font-mono text-[13px] font-bold uppercase tracking-[0.14em] text-[#E63B2E]">
            01 · Intuition Before Formula
          </div>
          <h2 className="mt-2 font-serif-editorial text-[38px] leading-[1.05] text-[#181613]">
            What shape does the capsule’s <em className="italic text-[#1C4ED8]">height</em> trace?
          </h2>
          <p className="mt-3 text-[17.5px] font-medium leading-[1.52] text-[#2D2924]">
            Before watching the graph, sketch your instinct on the right. Does a steady-speed Ferris
            wheel rise and fall in a sharp zigzag, a smooth wave, or flat plateaus?
          </p>
        </div>

        <div className="relative flex-1 min-h-[190px] my-3">
          <canvas ref={orbitCanvasRef} className="w-full h-full block" />
        </div>

        <div className="border-t border-[#181613]/15 pt-4">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-mono text-[12.5px] font-bold uppercase tracking-[0.1em] text-[#2D2924]">
              Detected Shape
            </span>
            <span className="font-mono text-[15px] font-bold text-[#E63B2E]">
              {classification.label}
            </span>
          </div>
          <p className="mt-1.5 text-[15px] font-medium text-[#2D2924] leading-snug">
            {classification.description}
          </p>
        </div>
      </div>

      {/* Right 7 cols: Borderless High-Contrast Sketch Sheet */}
      <div className="lg:col-span-7 px-7 py-6 flex flex-col min-h-0">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3.5 border-b border-[#181613]/15">
          <div className="flex items-center gap-2.5 text-[17px] font-bold text-[#181613]">
            <span className="w-3 h-3 rounded-full bg-[#E63B2E]" />
            <span>
              Your Predicted Height Curve <span className="font-mono text-[#E63B2E]">h</span>
            </span>
          </div>

          <div className="flex items-center gap-4 text-[15px]">
            <button
              onClick={handleUndo}
              className="text-[#2D2924] hover:text-[#181613] transition cursor-pointer flex items-center gap-1 font-semibold"
              title="Undo"
            >
              <Undo2 className="w-4 h-4" />
              <span>Undo</span>
            </button>
            <button
              onClick={() => {
                setHistory((h) => [...h.slice(-10), points]);
                onChangePoints([]);
              }}
              className="text-[#2D2924] hover:text-[#E63B2E] transition cursor-pointer flex items-center gap-1 font-semibold"
              title="Clear sketch"
            >
              <Eraser className="w-4 h-4" />
              <span>Clear</span>
            </button>

            <span className="h-4 w-px bg-[#181613]/20" />

            <button
              onClick={() => {
                let jpeg: string | undefined;
                try {
                  jpeg = sketchCanvasRef.current?.toDataURL('image/jpeg', 0.72);
                } catch {}
                onContinue(jpeg);
              }}
              className="inline-flex items-center gap-2 text-[15px] font-bold text-[#F7F3EA] bg-[#181613] hover:bg-[#E63B2E] px-5 py-2 rounded-full transition cursor-pointer"
            >
              Test It Live
              <ArrowRight className="w-4 h-4" />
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

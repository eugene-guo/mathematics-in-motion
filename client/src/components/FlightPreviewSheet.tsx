import React, { useEffect, useRef } from 'react';
import { ArrowLeft } from 'lucide-react';

interface FlightPreviewSheetProps {
  onReturnToRotation: () => void;
}

/**
 * Borderless Editorial Preview Sheet for Expansion Module:
 * Mathematics in Flight — Ball Throw → Quadratic y = ax² + bx + c
 */
export const FlightPreviewSheet: React.FC<FlightPreviewSheetProps> = ({
  onReturnToRotation,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    const t0 = performance.now();

    const draw = (now: number) => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) {
        rafId = requestAnimationFrame(draw);
        return;
      }
      const tw = Math.round(rect.width * dpr);
      const th = Math.round(rect.height * dpr);
      if (canvas.width !== tw || canvas.height !== th) {
        canvas.width = tw;
        canvas.height = th;
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      const w = rect.width;
      const h = rect.height;
      ctx.clearRect(0, 0, w, h);

      const padL = 48;
      const padR = 40;
      const padT = 36;
      const padB = 48;
      const plotW = w - padL - padR;
      const plotH = h - padT - padB;
      const groundY = h - padB;

      // Ground datum line
      ctx.strokeStyle = 'rgba(24, 22, 19, 0.25)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padL - 12, groundY);
      ctx.lineTo(w - padR + 12, groundY);
      ctx.stroke();

      // Axis of symmetry at x = 0.5
      const vx = padL + plotW * 0.5;
      const vy = padT + plotH * 0.14;
      ctx.save();
      ctx.strokeStyle = 'rgba(28, 78, 216, 0.35)';
      ctx.setLineDash([4, 5]);
      ctx.lineWidth = 1.25;
      ctx.beginPath();
      ctx.moveTo(vx, padT - 10);
      ctx.lineTo(vx, groundY + 8);
      ctx.stroke();
      ctx.restore();

      // Label axis of symmetry
      ctx.fillStyle = '#1C4ED8';
      ctx.font = '500 10.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'center';
      ctx.fillText('Axis of Symmetry  x = −b / 2a', vx, padT - 14);

      // Parabola curve y(u) = 4 * u * (1 - u)
      const peakH = groundY - vy;
      ctx.strokeStyle = '#0D8A65';
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      for (let i = 0; i <= 120; i++) {
        const u = i / 120;
        const px = padL + u * plotW;
        const py = groundY - 4 * u * (1 - u) * peakH;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();

      // Equal-time strobe dots along parabola (constant horizontal Δx, quadratic Δy!)
      for (let i = 0; i <= 10; i++) {
        const u = i / 10;
        const px = padL + u * plotW;
        const py = groundY - 4 * u * (1 - u) * peakH;
        ctx.fillStyle = i === 5 ? '#E63B2E' : '#D98A00';
        ctx.beginPath();
        ctx.arc(px, py, i === 5 ? 5.5 : 3.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // Vertex callout
      ctx.fillStyle = '#181613';
      ctx.font = '600 11px "JetBrains Mono", monospace';
      ctx.textAlign = 'left';
      ctx.fillText('Vertex (h, k) · v_y = 0', vx + 12, vy + 4);

      // Animated thrown ball
      const phase = ((now - t0) / 2800) % 1;
      const bx = padL + phase * plotW;
      const by = groundY - 4 * phase * (1 - phase) * peakH;

      ctx.fillStyle = '#E63B2E';
      ctx.beginPath();
      ctx.arc(bx, by, 7.5, 0, Math.PI * 2);
      ctx.fill();

      // Subtle motion halo
      ctx.strokeStyle = 'rgba(230, 59, 46, 0.35)';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.arc(bx, by, 13, 0, Math.PI * 2);
      ctx.stroke();

      // Horizontal & vertical labels
      ctx.fillStyle = '#3A352F';
      ctx.font = '500 10.5px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText('Ground  y = 0', w - padR + 10, groundY + 18);
      ctx.textAlign = 'left';
      ctx.fillText('Equal Δt strobe · constant Δx · accelerating Δy', padL, groundY + 18);

      ctx.restore();
      rafId = requestAnimationFrame(draw);
    };

    rafId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return (
    <div className="h-full w-full overflow-y-auto px-8 py-8 atelier-paper">
      <div className="max-w-5xl mx-auto">
        {/* Top Editorial Kicker + Return Action */}
        <div className="flex items-center justify-between border-b border-[#181613]/12 pb-5">
          <div>
            <div className="font-mono text-[10.5px] uppercase tracking-[0.16em] text-[#E63B2E]">
              Expansion Module · Coming Soon
            </div>
            <h1 className="mt-1.5 font-serif-editorial text-[42px] leading-[1.05] text-[#181613]">
              Mathematics in <em className="italic text-[#1C4ED8]">Flight</em>
            </h1>
          </div>

          <button
            onClick={onReturnToRotation}
            className="inline-flex items-center gap-2 text-[12.5px] font-semibold text-[#181613] hover:text-[#E63B2E] border-b border-[#181613] hover:border-[#E63B2E] pb-0.5 transition cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Return to Rotation Studio
          </button>
        </div>

        {/* Two-column Borderless Editorial Layout */}
        <div className="mt-8 grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          <div className="lg:col-span-5 flex flex-col gap-6">
            <p className="text-[15px] leading-relaxed text-[#181613]/85">
              Toss a physical ball in front of the webcam and watch gravity carve a real parabola
              frame-by-frame. Using the same <span className="font-mono text-[#1C4ED8]">0.27 ms</span>{' '}
              vision engine, students discover why constant horizontal velocity plus constant downward
              acceleration produces a quadratic curve.
            </p>

            <div className="border-t border-[#181613]/12 pt-5">
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#3A352F]">
                Target Mathematical Model
              </div>
              <div className="mt-2 font-mono text-[20px] font-semibold text-[#0D8A65]">
                y(x) = ax² + bx + c
              </div>
              <div className="mt-1 font-mono text-[12px] text-[#3A352F]">
                Completed square: y = a(x − h)² + k
              </div>
            </div>

            <div className="border-t border-[#181613]/12 pt-5 grid grid-cols-2 gap-6">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#E63B2E]">
                  Vertex (h, k)
                </div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[#3A352F]">
                  Peak height where vertical velocity <span className="font-mono">v_y = 0</span> and
                  equal-time strobe dots cluster tightly.
                </p>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#1C4ED8]">
                  Axis of Symmetry
                </div>
                <p className="mt-1 text-[12.5px] leading-relaxed text-[#3A352F]">
                  Mirror line <span className="font-mono">x = −b / 2a</span> linking rising and
                  falling strobe heights identically.
                </p>
              </div>
            </div>
          </div>

          {/* Live Animated Quadratic Preview Canvas directly on the warm paper */}
          <div className="lg:col-span-7 border-t lg:border-t-0 lg:border-l border-[#181613]/12 pt-6 lg:pt-0 lg:pl-8">
            <div className="flex items-center justify-between mb-2">
              <span className="font-mono text-[10.5px] uppercase tracking-[0.12em] text-[#3A352F]">
                Live Strobe Trajectory Preview
              </span>
              <span className="font-mono text-[10.5px] text-[#0D8A65]">
                Second Difference Δ²y = const
              </span>
            </div>
            <div className="h-[340px] w-full">
              <canvas ref={canvasRef} className="w-full h-full block" />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

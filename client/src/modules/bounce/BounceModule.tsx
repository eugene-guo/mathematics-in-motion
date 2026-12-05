import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BOUNCE_PRESET_SPECS,
  createBouncePresetTrial,
  createSimulatedBounceTrial,
  evaluateBounceHeight,
  interpolateBounceHeight,
  type BouncePresetId,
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
  const [presetId, setPresetId] = useState<BouncePresetId>('tennis');
  const [simRatio, setSimRatio] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [playTimeSec, setPlayTimeSec] = useState<number>(0);
  const [revealFormula, setRevealFormula] = useState<boolean>(false);
  const [selectedBounceIdx, setSelectedBounceIdx] = useState<number>(1);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const measuredTrial = useMemo(() => createBouncePresetTrial(presetId), [presetId]);
  const presetSpec = BOUNCE_PRESET_SPECS[presetId];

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
      <div className="studio-glass rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-base font-semibold tracking-tight text-[#181613]">
              Mathematics in Bounce
            </h2>
            <span
              className={`px-2 py-0.5 rounded-full text-[11px] font-mono font-semibold border ${
                isSimulated
                  ? 'bg-violet-500/15 text-[#7C3AED] border-violet-400/40'
                  : 'bg-emerald-500/15 text-[#0D8A65] border-emerald-400/40'
              }`}
            >
              {isSimulated ? 'SIMULATED' : 'MEASURED'}
            </span>
          </div>
          <p className="text-[13.5px] text-[#2D2924] mt-0.5">
            Geometric progression &amp; exponential height decay from real ball-drop bounces
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {PRESET_ORDER.map((id) => {
            const spec = BOUNCE_PRESET_SPECS[id];
            const active = presetId === id && !isSimulated;
            return (
              <button
                key={id}
                type="button"
                onClick={() => handleSelectPreset(id)}
                className={`px-3 py-1.5 rounded-lg text-[13.5px] font-medium border transition ${
                  active
                    ? 'bg-cyan-500/15 border-cyan-400/60 text-[#1C4ED8]'
                    : 'bg-[#FBF9F4] border-[#181613]/15 text-[#181613]/85 hover:border-slate-500'
                }`}
              >
                <span
                  className="inline-block w-2 h-2 rounded-full mr-1.5 align-middle"
                  style={{ backgroundColor: spec.accentHex }}
                />
                {spec.shortLabel}
              </button>
            );
          })}
        </div>
      </div>

      {/* Main 2-column Discovery Stage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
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
              <div className="font-mono text-[13.5px] bg-[#F7F3EA] border border-amber-500/30 rounded-lg px-3 py-2 text-amber-200">
                hₙ = {activeTrial.decayFit.h0.toFixed(1)} · ({effectiveRatio.toFixed(3)})ⁿ cm
              </div>
            ) : (
              <p className="text-[11px] text-[#2D2924] leading-relaxed">
                Click adjacent bars above and compare <span className="font-mono text-[#0D8A65]">hₙ / hₙ₋₁</span>.
                Unlike arithmetic subtraction, each bounce multiplies height by the same ratio{' '}
                <span className="font-mono text-[#1C4ED8]">r</span>.
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

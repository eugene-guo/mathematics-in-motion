import React from 'react';
import type { AngleUnit, CapturedTrial, VisualState } from '../../../shared/contracts';
import { evaluateMotionAtTime, getEffectiveModel } from '../data/demoTrials';

interface AngularHudOverlayProps {
  trial: CapturedTrial;
  visualState: VisualState;
  tutorOpen?: boolean;
  onToggleAngleUnit: (unit: AngleUnit) => void;
  onToggleOneCycleHighlight: () => void;
}

export const AngularHudOverlay: React.FC<AngularHudOverlayProps> = ({
  trial,
  visualState,
  tutorOpen = false,
  onToggleAngleUnit,
  onToggleOneCycleHighlight,
}) => {
  if (!visualState.layers.showAngularGauge) return null;

  const eff = getEffectiveModel(trial, visualState);
  const motion = evaluateMotionAtTime(trial, visualState, visualState.currentTimeSec);
  const totalRad = Math.abs(motion.unwrappedDeltaRad);
  const isClockwise = eff.angularSpeed < 0;
  const wrappedRad = totalRad % (2 * Math.PI);
  const revolutions = totalRad / (2 * Math.PI);

  const angleDisplay =
    visualState.angleUnit === 'deg'
      ? `${((totalRad * 180) / Math.PI).toFixed(0)}°`
      : `${(totalRad / Math.PI).toFixed(2)}π rad`;

  const cycleAngleDisplay =
    visualState.angleUnit === 'deg'
      ? `${((wrappedRad * 180) / Math.PI).toFixed(0)}°`
      : `${(wrappedRad / Math.PI).toFixed(2)}π`;

  // SVG radial gauge arc
  const r = 20;
  const cx = 26;
  const cy = 26;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - wrappedRad / (2 * Math.PI));

  const isOneCycleActive = visualState.highlight.kind === 'one-cycle';

  return (
    <div
      className={`absolute top-3 z-20 studio-glass rounded-2xl px-3.5 py-2.5 flex items-center gap-4 shadow-2xl max-w-[540px] transition-all duration-200 ${
        tutorOpen ? 'right-[376px]' : 'right-4'
      }`}
    >
      {/* Radial Arc Gauge */}
      <div className="relative w-[52px] h-[52px] shrink-0">
        <svg width="52" height="52" viewBox="0 0 52 52" className="-rotate-90">
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="rgba(148,163,184,0.16)"
            strokeWidth="4"
          />
          <circle
            cx={cx}
            cy={cy}
            r={r}
            fill="none"
            stroke="#22d3ee"
            strokeWidth="4"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
          />
        </svg>
        <div className="absolute inset-0 flex items-center justify-center font-mono text-[10px] font-semibold text-cyan-200">
          {cycleAngleDisplay}
        </div>
      </div>

      {/* Synchronised Angular Distance vs Elapsed Time Readouts */}
      <div className="grid grid-cols-3 gap-x-4 gap-y-1 text-[11px]">
        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Angle θ(t)</div>
          <div className="font-mono font-semibold text-cyan-300 tabular-nums">{angleDisplay}</div>
          <div className="font-mono text-[10px] text-slate-500">
            {revolutions.toFixed(2)} rev {isClockwise ? '· CW' : ''}
          </div>
        </div>

        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Elapsed t</div>
          <div className="font-mono font-semibold text-amber-300 tabular-nums">
            {visualState.currentTimeSec.toFixed(2)} s
          </div>
          <div className="font-mono text-[10px] text-slate-500">
            B = {eff.angularSpeed.toFixed(2)} rad/s
          </div>
        </div>

        <div>
          <div className="text-[10px] uppercase tracking-wider text-slate-400">Period T = 2π/|B|</div>
          <div className="font-mono font-semibold text-emerald-300 tabular-nums">
            {eff.period.toFixed(2)} s
          </div>
          <div className="font-mono text-[10px] text-slate-500">
            {eff.isSimulated ? `${visualState.playbackSpeed}× speed` : '1× original'}
          </div>
        </div>

        {/* Live Color-Coded Equation (including phase φ when non-zero) */}
        <div className="col-span-3 pt-1 mt-0.5 border-t border-slate-800/80 flex items-center justify-between gap-2">
          <div className="font-mono text-[11px] text-slate-300 truncate">
            y(t) = <span className="text-emerald-300 font-semibold">{eff.amplitude.toFixed(1)}</span>
            ·sin(<span className="text-cyan-300 font-semibold">{eff.angularSpeed.toFixed(2)}</span>t
            {Math.abs(eff.phase) > 0.02
              ? `${eff.phase >= 0 ? '+' : '−'}${Math.abs(eff.phase).toFixed(2)}`
              : ''}
            )
            {eff.verticalShift >= 0 ? ' + ' : ' − '}
            <span className="text-amber-300 font-semibold">{Math.abs(eff.verticalShift).toFixed(1)}</span>
            <span className="text-slate-500 ml-1">{trial.unitLabel}</span>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              onClick={() => onToggleAngleUnit(visualState.angleUnit === 'deg' ? 'rad' : 'deg')}
              className="px-1.5 py-0.5 rounded text-[10px] font-mono font-medium bg-slate-800/90 hover:bg-slate-700 text-slate-300 border border-slate-700/60 transition"
              title="Switch degrees / radians"
            >
              {visualState.angleUnit.toUpperCase()}
            </button>
            <button
              onClick={onToggleOneCycleHighlight}
              className={`px-1.5 py-0.5 rounded text-[10px] font-medium border transition ${
                isOneCycleActive
                  ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/50'
                  : 'bg-slate-800/90 text-slate-400 border-slate-700/60 hover:text-slate-200'
              }`}
              title="Highlight 1 full cycle T"
            >
              1-Cycle
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

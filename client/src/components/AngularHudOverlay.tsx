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
      : `${(totalRad / Math.PI).toFixed(2)}π`;

  const cycleAngleDisplay =
    visualState.angleUnit === 'deg'
      ? `${((wrappedRad * 180) / Math.PI).toFixed(0)}°`
      : `${(wrappedRad / Math.PI).toFixed(2)}π`;

  const r = 17;
  const cx = 22;
  const cy = 22;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - wrappedRad / (2 * Math.PI));

  const isOneCycleActive = visualState.highlight.kind === 'one-cycle';

  return (
    <div
      className={`absolute top-4 z-20 flex flex-col items-end gap-2 transition-all duration-200 pointer-events-auto ${
        tutorOpen ? 'right-[376px]' : 'right-6'
      }`}
    >
      {/* Borderless Typographic Readout Strip with Hairline Vertical Dividers */}
      <div className="flex items-center gap-4 bg-[#F7F3EA]/80 backdrop-blur-sm px-2 py-1">
        {/* Delicate Radial Arc Indicator */}
        <div className="relative w-[44px] h-[44px] shrink-0">
          <svg width="44" height="44" viewBox="0 0 44 44" className="-rotate-90">
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke="rgba(24, 22, 19, 0.14)"
              strokeWidth="2.5"
            />
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke="#1C4ED8"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center font-mono text-[9.5px] font-semibold text-[#1C4ED8]">
            {cycleAngleDisplay}
          </div>
        </div>

        <div className="flex items-center divide-x divide-[#181613]/14">
          <div className="pr-3.5">
            <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#6E685F]">
              Angle θ(t)
            </div>
            <div className="font-mono text-[13.5px] font-semibold text-[#1C4ED8] tabular-nums">
              {angleDisplay}
            </div>
            <div className="font-mono text-[9.5px] text-[#6E685F]">
              {revolutions.toFixed(2)} rev{isClockwise ? ' · CW' : ''}
            </div>
          </div>

          <div className="px-3.5">
            <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#6E685F]">
              Elapsed t
            </div>
            <div className="font-mono text-[13.5px] font-semibold text-[#E63B2E] tabular-nums">
              {visualState.currentTimeSec.toFixed(2)} s
            </div>
            <div className="font-mono text-[9.5px] text-[#6E685F]">
              B = {eff.angularSpeed.toFixed(2)} rad/s
            </div>
          </div>

          <div className="pl-3.5">
            <div className="font-mono text-[9px] uppercase tracking-[0.12em] text-[#6E685F]">
              Period T = 2π/|B|
            </div>
            <div className="font-mono text-[13.5px] font-semibold text-[#0D8A65] tabular-nums">
              {eff.period.toFixed(2)} s
            </div>
            <div className="font-mono text-[9.5px] text-[#6E685F]">
              {eff.isSimulated ? `${visualState.playbackSpeed}× speed` : '1× original'}
            </div>
          </div>
        </div>
      </div>

      {/* Live Hairline-Underlined Equation + Minimal Inline Toggles */}
      <div className="flex items-center gap-3 border-t border-[#181613]/12 pt-1.5 bg-[#F7F3EA]/75 backdrop-blur-sm px-2">
        <div className="font-mono text-[12px] text-[#181613] tabular-nums">
          y(t) = <span className="text-[#0D8A65] font-semibold">{eff.amplitude.toFixed(1)}</span>
          ·sin(<span className="text-[#1C4ED8] font-semibold">{eff.angularSpeed.toFixed(2)}</span>t
          {Math.abs(eff.phase) > 0.02
            ? `${eff.phase >= 0 ? '+' : '−'}${Math.abs(eff.phase).toFixed(2)}`
            : ''}
          )
          {eff.verticalShift >= 0 ? ' + ' : ' − '}
          <span className="text-[#D98A00] font-semibold">{Math.abs(eff.verticalShift).toFixed(1)}</span>
          <span className="text-[#6E685F] ml-1 text-[10.5px]">{trial.unitLabel}</span>
        </div>

        <span className="h-3 w-px bg-[#181613]/15" />

        <button
          onClick={() => onToggleAngleUnit(visualState.angleUnit === 'deg' ? 'rad' : 'deg')}
          className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#6E685F] hover:text-[#181613] transition cursor-pointer"
          title="Switch degrees / radians"
        >
          {visualState.angleUnit}
        </button>

        <button
          onClick={onToggleOneCycleHighlight}
          className={`font-mono text-[10px] font-semibold transition cursor-pointer ${
            isOneCycleActive
              ? 'text-[#0D8A65] underline underline-offset-4'
              : 'text-[#6E685F] hover:text-[#181613]'
          }`}
          title="Highlight 1 full cycle T"
        >
          1-Cycle
        </button>
      </div>
    </div>
  );
};

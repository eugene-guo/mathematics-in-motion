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

  const r = 20;
  const cx = 25;
  const cy = 25;
  const circumference = 2 * Math.PI * r;
  const dashOffset = circumference * (1 - wrappedRad / (2 * Math.PI));

  const isOneCycleActive = visualState.highlight.kind === 'one-cycle';
  const hasStartingAngleC = Math.abs(eff.phase) >= 0.02;

  return (
    <div
      className={`absolute top-3 z-20 flex flex-col items-end gap-2 transition-all duration-200 pointer-events-auto ${
        tutorOpen ? 'right-[376px]' : 'right-6'
      }`}
    >
      {/* Projector-Grade Hero Equation: h = A sin(Bt + C) + D */}
      <div className="flex items-center gap-4 bg-[#F7F3EA]/88 backdrop-blur-sm px-2.5 py-1">
        <div className="font-mono text-[19px] sm:text-[20px] font-bold tracking-[-0.02em] text-[#181613] tabular-nums">
          h = <span className="text-[#0D8A65]">{eff.amplitude.toFixed(1)}</span>{' '}
          sin(<span className="text-[#1C4ED8]">{eff.angularSpeed.toFixed(2)}</span>t
          {hasStartingAngleC
            ? `${eff.phase >= 0 ? ' + ' : ' − '}${Math.abs(eff.phase).toFixed(2)}`
            : ''}
          )
          {eff.verticalShift >= 0 ? ' + ' : ' − '}
          <span className="text-[#D98A00]">{Math.abs(eff.verticalShift).toFixed(1)}</span>
          <span className="text-[#4A453E] ml-1.5 text-[13px] font-semibold">{trial.unitLabel}</span>
        </div>

        <span className="h-4 w-px bg-[#181613]/20" />

        <button
          onClick={() => onToggleAngleUnit(visualState.angleUnit === 'deg' ? 'rad' : 'deg')}
          className="font-mono text-[12px] font-bold uppercase tracking-wider text-[#2B2723] hover:text-[#1C4ED8] transition cursor-pointer"
          title="Switch degrees / radians"
        >
          {visualState.angleUnit}
        </button>

        <button
          onClick={onToggleOneCycleHighlight}
          className={`font-mono text-[12px] font-bold transition cursor-pointer ${
            isOneCycleActive
              ? 'text-[#0D8A65] underline decoration-2 underline-offset-4'
              : 'text-[#2B2723] hover:text-[#0D8A65]'
          }`}
          title="Highlight 1 full cycle T"
        >
          1-Cycle
        </button>
      </div>

      {/* High-Contrast Angular Distance vs Elapsed Time Strip */}
      <div className="flex items-center gap-4 border-t border-[#181613]/15 pt-2 bg-[#F7F3EA]/85 backdrop-blur-sm px-2.5">
        <div className="relative w-[50px] h-[50px] shrink-0">
          <svg width="50" height="50" viewBox="0 0 50 50" className="-rotate-90">
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke="rgba(24, 22, 19, 0.16)"
              strokeWidth="3"
            />
            <circle
              cx={cx}
              cy={cy}
              r={r}
              fill="none"
              stroke="#1C4ED8"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={circumference}
              strokeDashoffset={dashOffset}
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center font-mono text-[11px] font-bold text-[#1C4ED8]">
            {cycleAngleDisplay}
          </div>
        </div>

        <div className="flex items-center divide-x divide-[#181613]/18">
          <div className="pr-4">
            <div className="font-mono text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#2B2723]">
              Angle θ
            </div>
            <div className="font-mono text-[16px] font-bold text-[#1C4ED8] tabular-nums">
              {angleDisplay}
            </div>
            <div className="font-mono text-[11px] font-medium text-[#4A453E]">
              {revolutions.toFixed(2)} rev{isClockwise ? ' · CW' : ''}
            </div>
          </div>

          <div className="px-4">
            <div className="font-mono text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#2B2723]">
              Time t
            </div>
            <div className="font-mono text-[16px] font-bold text-[#E63B2E] tabular-nums">
              {visualState.currentTimeSec.toFixed(2)} s
            </div>
            <div className="font-mono text-[11px] font-medium text-[#4A453E]">
              B = {eff.angularSpeed.toFixed(2)} rad/s
            </div>
          </div>

          <div className="pl-4">
            <div className="font-mono text-[10.5px] font-bold uppercase tracking-[0.1em] text-[#2B2723]">
              Period T = 2π/|B|
            </div>
            <div className="font-mono text-[16px] font-bold text-[#0D8A65] tabular-nums">
              {eff.period.toFixed(2)} s
            </div>
            <div className="font-mono text-[11px] font-medium text-[#4A453E]">
              {eff.isSimulated ? `${visualState.playbackSpeed}× speed` : '1× original'}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

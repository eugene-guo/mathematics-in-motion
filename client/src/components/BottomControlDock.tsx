import React from 'react';
import { Play, Pause, RotateCcw } from 'lucide-react';
import type {
  CapturedTrial,
  PerspectiveMode,
  VisualState,
} from '../../../shared/contracts';
import type { DemoTrialPresetId } from '../data/demoTrials';
import { getEffectiveModel } from '../data/demoTrials';
import type { VisualThemeMode } from './MotionStage2D';

interface BottomControlDockProps {
  trial: CapturedTrial;
  visualState: VisualState;
  visualThemeMode: VisualThemeMode;
  tutorOpen?: boolean;
  hasPrediction: boolean;
  onSetVisualThemeMode: (mode: VisualThemeMode) => void;
  onTogglePlay: () => void;
  onReplay: () => void;
  onSeekTime: (t: number) => void;
  onJumpAndPause: (t: number) => void;
  onSetUnspoolProgress: (p: number) => void;
  onAnimateUnspool: () => void;
  onSetSpeed: (speed: 0.5 | 1 | 2 | 3) => void;
  onToggleLayer: (layer: keyof VisualState['layers']) => void;
  onSetSimOverrides: (overrides: Partial<VisualState['simOverrides']>) => void;
  onSetPerspective: (perspective: PerspectiveMode) => void;
  onSelectTrial: (presetId: DemoTrialPresetId) => void;
  onResetParams: () => void;
}

export const BottomControlDock: React.FC<BottomControlDockProps> = ({
  trial,
  visualState,
  visualThemeMode,
  tutorOpen: _tutorOpen = false,
  hasPrediction,
  onSetVisualThemeMode,
  onTogglePlay,
  onReplay,
  onSeekTime,
  onJumpAndPause,
  onSetUnspoolProgress,
  onAnimateUnspool,
  onSetSpeed,
  onToggleLayer,
  onSetSimOverrides,
  onSetPerspective,
  onSelectTrial,
  onResetParams,
}) => {
  const { stage } = visualState;
  if (stage === 'predict' || stage === 'reflect') return null;

  const eff = getEffectiveModel(trial, visualState);
  const baseA = Math.max(1, eff.baseline.amplitude);
  const shiftRange = Math.round(baseA * 1.2 * 10) / 10;
  const shiftStep = baseA >= 5 ? 0.5 : 0.05;

  const timeForPhase = (thetaTarget: number) => {
    if (Math.abs(eff.angularSpeed) < 1e-6 || eff.period <= 0) return 0;
    const raw = (thetaTarget - eff.phase) / eff.angularSpeed;
    const mod = ((raw % eff.period) + eff.period) % eff.period;
    return Math.min(trial.durationSec, mod);
  };

  return (
    <div className="absolute bottom-0 left-0 right-0 z-20 h-[62px] px-5 bg-[#F7F3EA]/96 backdrop-blur-md border-t border-[#181613]/15 flex items-center justify-between gap-3">
      {/* Left: Transport + Ferris Wheel / Geometry Toggle */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          onClick={onTogglePlay}
          className="w-8 h-8 rounded-full bg-[#181613] hover:bg-[#E63B2E] text-[#F7F3EA] flex items-center justify-center transition cursor-pointer"
          title={visualState.isPlaying ? 'Pause' : 'Play'}
        >
          {visualState.isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>
        <button
          onClick={onReplay}
          className="text-[#2B2723] hover:text-[#E63B2E] transition cursor-pointer"
          title="Replay from t = 0"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={trial.durationSec}
            step={0.02}
            value={visualState.currentTimeSec}
            onChange={(e) => onSeekTime(parseFloat(e.target.value))}
            className="studio-slider w-20 sm:w-24"
            aria-label="Timeline scrubber"
          />
          <span className="font-mono text-[12.5px] font-bold text-[#181613] tabular-nums w-11">
            {visualState.currentTimeSec.toFixed(2)}s
          </span>
        </div>

        <span className="h-4 w-px bg-[#181613]/20" />

        <div className="flex items-center gap-2.5 text-[15px]">
          <button
            onClick={() => onSetVisualThemeMode('ferris')}
            className={`pb-0.5 transition cursor-pointer ${
              visualThemeMode === 'ferris'
                ? 'font-bold text-[#E63B2E] border-b-2 border-[#E63B2E]'
                : 'font-semibold text-[#2D2924] hover:text-[#181613]'
            }`}
          >
            Ferris Wheel
          </button>
          <span className="text-[#181613]/25">/</span>
          <button
            onClick={() => onSetVisualThemeMode('geometry')}
            className={`pb-0.5 transition cursor-pointer ${
              visualThemeMode === 'geometry'
                ? 'font-bold text-[#1C4ED8] border-b-2 border-[#1C4ED8]'
                : 'font-semibold text-[#2D2924] hover:text-[#181613]'
            }`}
          >
            Geometry
          </button>
        </div>
      </div>

      {/* Center: Stage-Specific High-Contrast Controls */}
      <div className="flex items-center gap-4 overflow-x-auto">
        {stage === 'capture' && (
          <div className="flex items-center gap-3.5 text-[13px]">
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#2D2924]">
              Trial
            </span>
            {(['standard', 'large_radius', 'shifted_up', 'fast_spin'] as DemoTrialPresetId[]).map(
              (id) => (
                <button
                  key={id}
                  onClick={() => onSelectTrial(id)}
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
        )}

        {(stage === 'project' || stage === 'cluster') && (
          <div className="flex items-center gap-5 text-[13px]">
            <button
              onClick={() => onToggleLayer('showStrobeDots')}
              className={`pb-0.5 transition cursor-pointer ${
                visualState.layers.showStrobeDots
                  ? 'font-bold text-[#D98A00] border-b-2 border-[#D98A00]'
                  : 'font-semibold text-[#2D2924] hover:text-[#181613]'
              }`}
            >
              Strobe Dots (Δt)
            </button>
            <button
              onClick={() => onToggleLayer('showVelocityVector')}
              className={`pb-0.5 transition cursor-pointer ${
                visualState.layers.showVelocityVector
                  ? 'font-bold text-[#E63B2E] border-b-2 border-[#E63B2E]'
                  : 'font-semibold text-[#2D2924] hover:text-[#181613]'
              }`}
            >
              Vertical Speed v_h
            </button>
          </div>
        )}

        {stage === 'construct' && (
          <div className="flex items-center gap-3.5">
            <button
              onClick={onAnimateUnspool}
              className="text-[13.5px] font-bold text-[#0D8A65] hover:text-[#181613] border-b-2 border-[#0D8A65] pb-0.5 transition cursor-pointer whitespace-nowrap"
            >
              Build the Graph →
            </button>

            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[12.5px] font-bold text-[#181613] whitespace-nowrap">
                Slide to Time
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={visualState.unspoolProgress}
                onChange={(e) => onSetUnspoolProgress(parseFloat(e.target.value))}
                className="studio-slider slider-amber w-20 sm:w-24"
                aria-label="Slide dots to time"
              />
              <span className="font-mono text-[13px] font-bold text-[#D98A00] tabular-nums w-10">
                {Math.round(visualState.unspoolProgress * 100)}%
              </span>
            </div>

            <button
              onClick={() => onToggleLayer('showStudentPrediction')}
              className={`text-[13.5px] pb-0.5 transition cursor-pointer whitespace-nowrap ${
                visualState.layers.showStudentPrediction
                  ? 'font-bold text-[#E63B2E] border-b-2 border-[#E63B2E]'
                  : 'font-semibold text-[#2D2924] hover:text-[#181613]'
              }`}
              title={hasPrediction ? 'Toggle your Stage 1 sketch' : 'Draw a prediction in Stage 1 first'}
            >
              My Prediction
            </button>
          </div>
        )}

        {stage === 'explain' && (
          <div className="flex items-center gap-2.5 text-[13.5px]">
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#2D2924] mr-1">
              Inspect
            </span>
            <button
              onClick={() => onJumpAndPause(timeForPhase(Math.PI * 0.5))}
              className="px-3 py-1 rounded-full border border-[#D98A00]/45 bg-[#D98A00]/10 hover:bg-[#D98A00]/20 font-bold text-[#B87000] transition cursor-pointer whitespace-nowrap"
            >
              Peak
            </button>
            <button
              onClick={() => onJumpAndPause(timeForPhase(Math.PI))}
              className="px-3 py-1 rounded-full border border-[#E63B2E]/45 bg-[#E63B2E]/10 hover:bg-[#E63B2E]/20 font-bold text-[#E63B2E] transition cursor-pointer whitespace-nowrap"
            >
              Midline
            </button>
            <button
              onClick={() => onJumpAndPause(timeForPhase(Math.PI * 1.5))}
              className="px-3 py-1 rounded-full border border-[#D98A00]/45 bg-[#D98A00]/10 hover:bg-[#D98A00]/20 font-bold text-[#B87000] transition cursor-pointer whitespace-nowrap"
            >
              Trough
            </button>
          </div>
        )}

        {stage === 'experiment' && (
          <div className="flex items-center gap-3.5">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11.5px] font-bold text-[#1C4ED8]" title="Spin Speed B">
                B
              </span>
              {([0.5, 1, 2, 3] as const).map((sp) => (
                <button
                  key={sp}
                  onClick={() => onSetSpeed(sp)}
                  className={`font-mono text-[13px] pb-0.5 transition cursor-pointer ${
                    visualState.playbackSpeed === sp
                      ? 'font-bold text-[#1C4ED8] border-b-2 border-[#1C4ED8]'
                      : 'font-semibold text-[#2D2924] hover:text-[#181613]'
                  }`}
                >
                  {sp}×
                </button>
              ))}
            </div>

            <span className="h-4 w-px bg-[#181613]/18" />

            <button
              onClick={() => onToggleLayer('showBaselineGhostOverlay')}
              className={`text-[13px] pb-0.5 transition cursor-pointer whitespace-nowrap ${
                visualState.layers.showBaselineGhostOverlay
                  ? 'font-bold text-[#7C3AED] border-b-2 border-[#7C3AED]'
                  : 'font-semibold text-[#2D2924] hover:text-[#181613]'
              }`}
            >
              1× Ghost
            </button>

            <div className="flex items-center gap-1.5" title="Amplitude / Wheel Radius A">
              <span className="font-mono text-[12.5px] font-bold text-[#0D8A65]">A</span>
              <input
                type="range"
                min={0.4}
                max={1.8}
                step={0.05}
                value={visualState.simOverrides.amplitudeScale}
                onChange={(e) =>
                  onSetSimOverrides({ amplitudeScale: parseFloat(e.target.value) })
                }
                className="studio-slider slider-emerald w-14 sm:w-16"
                aria-label="Amplitude A"
              />
              <span className="font-mono text-[12.5px] font-bold text-[#181613] w-9">
                {eff.amplitude.toFixed(1)}
              </span>
            </div>

            <div className="flex items-center gap-1.5" title="Hub Height / Vertical Shift D">
              <span className="font-mono text-[12.5px] font-bold text-[#D98A00]">D</span>
              <input
                type="range"
                min={-shiftRange}
                max={shiftRange}
                step={shiftStep}
                value={visualState.simOverrides.verticalShiftOffset}
                onChange={(e) =>
                  onSetSimOverrides({ verticalShiftOffset: parseFloat(e.target.value) })
                }
                className="studio-slider slider-amber w-14 sm:w-16"
                aria-label="Hub height D"
              />
              <span className="font-mono text-[12.5px] font-bold text-[#181613] w-10">
                {eff.verticalShift >= 0 ? '+' : ''}
                {eff.verticalShift.toFixed(1)}
              </span>
            </div>

            {eff.isSimulated && (
              <button
                onClick={onResetParams}
                className="font-mono text-[12px] font-bold text-[#2D2924] hover:text-[#E63B2E] transition cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        )}
      </div>

      {/* Right: Perspective Text Switcher */}
      {(stage === 'experiment' || stage === 'project' || stage === 'construct') && (
        <div className="flex items-center gap-3.5 text-[15px] shrink-0">
          {(
            [
              { id: '2d-front', label: '2D Front' },
              { id: '2d-edge', label: '2D Edge' },
              { id: '3d-helix', label: '3D Helix' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              onClick={() => onSetPerspective(p.id)}
              className={`pb-0.5 transition cursor-pointer whitespace-nowrap ${
                visualState.perspective === p.id
                  ? 'font-bold text-[#181613] border-b-2 border-[#181613]'
                  : 'font-semibold text-[#2D2924] hover:text-[#181613]'
              }`}
            >
              {p.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

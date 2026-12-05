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
  tutorOpen = false,
  hasPrediction,
  onSetVisualThemeMode,
  onTogglePlay,
  onReplay,
  onSeekTime,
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
    <div
      className={`absolute bottom-0 left-0 z-20 h-[54px] px-5 bg-[#F7F3EA]/92 backdrop-blur-md border-t border-[#181613]/12 flex items-center justify-between gap-3 transition-all duration-200 ${
        tutorOpen ? 'right-[356px]' : 'right-0'
      }`}
    >
      {/* Left: Minimal Transport + Timeline */}
      <div className="flex items-center gap-3 shrink-0">
        <button
          onClick={onTogglePlay}
          className="w-7 h-7 rounded-full bg-[#181613] hover:bg-[#E63B2E] text-[#F7F3EA] flex items-center justify-center transition cursor-pointer"
          title={visualState.isPlaying ? 'Pause' : 'Play'}
        >
          {visualState.isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
        </button>
        <button
          onClick={onReplay}
          className="text-[#6E685F] hover:text-[#181613] transition cursor-pointer"
          title="Replay from t = 0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <div className="flex items-center gap-2">
          <input
            type="range"
            min={0}
            max={trial.durationSec}
            step={0.02}
            value={visualState.currentTimeSec}
            onChange={(e) => onSeekTime(parseFloat(e.target.value))}
            className="studio-slider w-24 sm:w-28"
            aria-label="Timeline scrubber"
          />
          <span className="font-mono text-[11px] text-[#6E685F] tabular-nums w-10">
            {visualState.currentTimeSec.toFixed(2)}s
          </span>
        </div>

        <span className="h-4 w-px bg-[#181613]/14" />

        {/* Iconic Geometry | Ferris Wheel Segmented Text Toggle */}
        <div className="flex items-center gap-2.5 text-[11.5px]">
          <button
            onClick={() => onSetVisualThemeMode('ferris')}
            className={`pb-0.5 transition cursor-pointer ${
              visualThemeMode === 'ferris'
                ? 'font-semibold text-[#E63B2E] border-b-[1.5px] border-[#E63B2E]'
                : 'font-medium text-[#6E685F] hover:text-[#181613]'
            }`}
          >
            Ferris Wheel
          </button>
          <span className="text-[#181613]/20">/</span>
          <button
            onClick={() => onSetVisualThemeMode('geometry')}
            className={`pb-0.5 transition cursor-pointer ${
              visualThemeMode === 'geometry'
                ? 'font-semibold text-[#1C4ED8] border-b-[1.5px] border-[#1C4ED8]'
                : 'font-medium text-[#6E685F] hover:text-[#181613]'
            }`}
          >
            Geometry
          </button>
        </div>
      </div>

      {/* Center: Stage-Specific Borderless Editorial Controls */}
      <div className="flex items-center gap-4 overflow-x-auto">
        {stage === 'capture' && (
          <div className="flex items-center gap-3 text-[11.5px]">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E685F]">
              Trial
            </span>
            {(['standard', 'large_radius', 'shifted_up', 'fast_spin'] as DemoTrialPresetId[]).map(
              (id) => (
                <button
                  key={id}
                  onClick={() => onSelectTrial(id)}
                  className={`pb-0.5 transition cursor-pointer ${
                    trial.id === `demo-${id}` || trial.id === id
                      ? 'font-semibold text-[#181613] border-b border-[#181613]'
                      : 'text-[#6E685F] hover:text-[#181613]'
                  }`}
                >
                  {id === 'standard'
                    ? 'Standard'
                    : id === 'large_radius'
                      ? 'Large R'
                      : id === 'shifted_up'
                        ? 'Shifted +C'
                        : 'Fast Spin'}
                </button>
              )
            )}
          </div>
        )}

        {(stage === 'project' || stage === 'cluster') && (
          <div className="flex items-center gap-4 text-[11.5px]">
            <button
              onClick={() => onToggleLayer('showStrobeDots')}
              className={`pb-0.5 transition cursor-pointer ${
                visualState.layers.showStrobeDots
                  ? 'font-semibold text-[#D98A00] border-b border-[#D98A00]'
                  : 'text-[#6E685F] hover:text-[#181613]'
              }`}
            >
              Strobe Dots (Δt)
            </button>
            <button
              onClick={() => onToggleLayer('showVelocityVector')}
              className={`pb-0.5 transition cursor-pointer ${
                visualState.layers.showVelocityVector
                  ? 'font-semibold text-[#E63B2E] border-b border-[#E63B2E]'
                  : 'text-[#6E685F] hover:text-[#181613]'
              }`}
            >
              Velocity v_y
            </button>
          </div>
        )}

        {stage === 'construct' && (
          <div className="flex items-center gap-4">
            <button
              onClick={onAnimateUnspool}
              className="text-[11.5px] font-semibold text-[#0D8A65] hover:text-[#181613] border-b border-[#0D8A65]/50 pb-0.5 transition cursor-pointer"
            >
              Animate Unspool →
            </button>

            <div className="flex items-center gap-2">
              <span className="font-mono text-[10.5px] text-[#6E685F]">Unspool</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={visualState.unspoolProgress}
                onChange={(e) => onSetUnspoolProgress(parseFloat(e.target.value))}
                className="studio-slider slider-amber w-32 sm:w-40"
                aria-label="Unspool progress"
              />
              <span className="font-mono text-[11px] font-semibold text-[#D98A00] tabular-nums w-9">
                {Math.round(visualState.unspoolProgress * 100)}%
              </span>
            </div>

            <button
              onClick={() => onToggleLayer('showStudentPrediction')}
              className={`text-[11.5px] pb-0.5 transition cursor-pointer ${
                visualState.layers.showStudentPrediction
                  ? 'font-semibold text-[#E63B2E] border-b border-[#E63B2E]'
                  : 'text-[#6E685F] hover:text-[#181613]'
              }`}
              title={hasPrediction ? 'Toggle your Stage 1 sketch' : 'Draw a prediction in Stage 1 first'}
            >
              My Prediction
            </button>
          </div>
        )}

        {stage === 'explain' && (
          <div className="flex items-center gap-4 text-[11.5px]">
            <span className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#6E685F]">
              Slope Lens
            </span>
            <button
              onClick={() => onSeekTime(timeForPhase(Math.PI * 0.5))}
              className="font-medium text-[#D98A00] hover:underline underline-offset-4 cursor-pointer"
            >
              Peak (slope = 0)
            </button>
            <button
              onClick={() => onSeekTime(timeForPhase(Math.PI))}
              className="font-medium text-[#E63B2E] hover:underline underline-offset-4 cursor-pointer"
            >
              Midline (steepest)
            </button>
            <button
              onClick={() => onSeekTime(timeForPhase(Math.PI * 1.5))}
              className="font-medium text-[#D98A00] hover:underline underline-offset-4 cursor-pointer"
            >
              Trough (slope = 0)
            </button>
          </div>
        )}

        {stage === 'experiment' && (
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2">
              <span className="font-mono text-[10px] uppercase tracking-[0.1em] text-[#6E685F]">
                B
              </span>
              {([0.5, 1, 2, 3] as const).map((sp) => (
                <button
                  key={sp}
                  onClick={() => onSetSpeed(sp)}
                  className={`font-mono text-[11.5px] pb-0.5 transition cursor-pointer ${
                    visualState.playbackSpeed === sp
                      ? 'font-bold text-[#1C4ED8] border-b-[1.5px] border-[#1C4ED8]'
                      : 'text-[#6E685F] hover:text-[#181613]'
                  }`}
                >
                  {sp}×
                </button>
              ))}
            </div>

            <span className="h-3.5 w-px bg-[#181613]/14" />

            <button
              onClick={() => onToggleLayer('showBaselineGhostOverlay')}
              className={`text-[11.5px] pb-0.5 transition cursor-pointer ${
                visualState.layers.showBaselineGhostOverlay
                  ? 'font-semibold text-[#7C3AED] border-b border-[#7C3AED]'
                  : 'text-[#6E685F] hover:text-[#181613]'
              }`}
            >
              1× Ghost
            </button>

            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[11px] font-semibold text-[#0D8A65]">A</span>
              <input
                type="range"
                min={0.4}
                max={1.8}
                step={0.05}
                value={visualState.simOverrides.amplitudeScale}
                onChange={(e) =>
                  onSetSimOverrides({ amplitudeScale: parseFloat(e.target.value) })
                }
                className="studio-slider slider-emerald w-16"
                aria-label="Amplitude scale"
              />
              <span className="font-mono text-[11px] text-[#181613] w-8">
                {eff.amplitude.toFixed(1)}
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[11px] font-semibold text-[#D98A00]">C</span>
              <input
                type="range"
                min={-shiftRange}
                max={shiftRange}
                step={shiftStep}
                value={visualState.simOverrides.verticalShiftOffset}
                onChange={(e) =>
                  onSetSimOverrides({ verticalShiftOffset: parseFloat(e.target.value) })
                }
                className="studio-slider slider-amber w-16"
                aria-label="Vertical shift C"
              />
              <span className="font-mono text-[11px] text-[#181613] w-9">
                {eff.verticalShift >= 0 ? '+' : ''}
                {eff.verticalShift.toFixed(1)}
              </span>
            </div>

            {eff.isSimulated && (
              <button
                onClick={onResetParams}
                className="font-mono text-[10.5px] text-[#6E685F] hover:text-[#E63B2E] transition cursor-pointer"
              >
                Reset
              </button>
            )}
          </div>
        )}
      </div>

      {/* Right: Clean Perspective Text Switcher (2D Front / 2D Edge / 3D Helix) */}
      {(stage === 'experiment' || stage === 'project' || stage === 'construct') && (
        <div className="flex items-center gap-3 text-[11.5px] shrink-0">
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
              className={`pb-0.5 transition cursor-pointer ${
                visualState.perspective === p.id
                  ? 'font-semibold text-[#181613] border-b-[1.5px] border-[#181613]'
                  : 'text-[#6E685F] hover:text-[#181613]'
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

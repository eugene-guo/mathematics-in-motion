import React from 'react';
import {
  Play,
  Pause,
  RotateCcw,
  Sparkles,
  Layers,
  Box,
  Columns2,
  Eye,
} from 'lucide-react';
import type {
  CapturedTrial,
  PerspectiveMode,
  VisualState,
} from '../../../shared/contracts';
import type { DemoTrialPresetId } from '../data/demoTrials';
import { getEffectiveModel } from '../data/demoTrials';

interface BottomControlDockProps {
  trial: CapturedTrial;
  visualState: VisualState;
  hasPrediction: boolean;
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
  hasPrediction,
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

  // Compute exact time t in [0, T) for any target phase theta (handles φ != 0 and CW B < 0)
  const timeForPhase = (thetaTarget: number) => {
    if (Math.abs(eff.angularSpeed) < 1e-6 || eff.period <= 0) return 0;
    const raw = (thetaTarget - eff.phase) / eff.angularSpeed;
    const mod = ((raw % eff.period) + eff.period) % eff.period;
    return Math.min(trial.durationSec, mod);
  };

  return (
    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 z-20 w-[min(97%,1320px)] studio-glass rounded-2xl px-3.5 py-2 shadow-2xl flex flex-wrap items-center justify-between gap-2">
      {/* Left: Transport controls */}
      <div className="flex items-center gap-2">
        <button
          onClick={onTogglePlay}
          className="w-8 h-8 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 flex items-center justify-center transition shadow-[0_0_12px_rgba(34,211,238,0.4)]"
          title={visualState.isPlaying ? 'Pause' : 'Play'}
        >
          {visualState.isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>
        <button
          onClick={onReplay}
          className="w-8 h-8 rounded-xl bg-slate-800/90 hover:bg-slate-700 text-slate-200 flex items-center justify-center border border-slate-700/60 transition"
          title="Replay from t = 0"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        {/* Compact Time Scrubber */}
        <div className="flex items-center gap-2 ml-1">
          <input
            type="range"
            min={0}
            max={trial.durationSec}
            step={0.02}
            value={visualState.currentTimeSec}
            onChange={(e) => onSeekTime(parseFloat(e.target.value))}
            className="studio-slider w-24 sm:w-32"
            aria-label="Timeline scrubber"
          />
          <span className="font-mono text-[11px] text-slate-400 tabular-nums w-11">
            {visualState.currentTimeSec.toFixed(2)}s
          </span>
        </div>
      </div>

      {/* Center: Stage-specific pedagogical controls */}
      <div className="flex flex-wrap items-center gap-2.5">
        {/* Stage 2: Demo Trial Presets */}
        {stage === 'capture' && (
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-slate-400 mr-1">Demo Trial:</span>
            {(['standard', 'large_radius', 'shifted_up', 'fast_spin'] as DemoTrialPresetId[]).map(
              (id) => (
                <button
                  key={id}
                  onClick={() => onSelectTrial(id)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                    trial.id === id
                      ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
                      : 'bg-slate-800/70 text-slate-300 border-slate-700/60 hover:bg-slate-700/70'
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

        {/* Stage 3 & 4: Projection / Strobe / Velocity toggles */}
        {(stage === 'project' || stage === 'cluster') && (
          <div className="flex items-center gap-2">
            <button
              onClick={() => onToggleLayer('showStrobeDots')}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                visualState.layers.showStrobeDots
                  ? 'bg-amber-500/20 text-amber-200 border-amber-400/50'
                  : 'bg-slate-800/70 text-slate-400 border-slate-700/60'
              }`}
            >
              Equal-Time Strobe Dots
            </button>
            <button
              onClick={() => onToggleLayer('showVelocityVector')}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                visualState.layers.showVelocityVector
                  ? 'bg-rose-500/20 text-rose-200 border-rose-400/50'
                  : 'bg-slate-800/70 text-slate-400 border-slate-700/60'
              }`}
            >
              Vertical Velocity v_y
            </button>
          </div>
        )}

        {/* Stage 5: Signature Unspool Slider + Animated Replay + Prediction Overlay */}
        {stage === 'construct' && (
          <div className="flex flex-wrap items-center gap-3">
            <button
              onClick={onAnimateUnspool}
              className="px-3 py-1 rounded-lg text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/50 transition flex items-center gap-1.5"
            >
              <Sparkles className="w-3.5 h-3.5" />
              Animate Unspool
            </button>

            <div className="flex items-center gap-2">
              <span className="text-[11px] text-amber-300 font-medium">Unspool</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={visualState.unspoolProgress}
                onChange={(e) => onSetUnspoolProgress(parseFloat(e.target.value))}
                className="studio-slider slider-amber w-32 sm:w-44"
                aria-label="Unspool progress"
              />
              <span className="font-mono text-[11px] text-amber-200 tabular-nums w-9">
                {Math.round(visualState.unspoolProgress * 100)}%
              </span>
            </div>

            <button
              onClick={() => onToggleLayer('showStudentPrediction')}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
                visualState.layers.showStudentPrediction
                  ? 'bg-rose-500/20 text-rose-200 border-rose-400/50'
                  : 'bg-slate-800/70 text-slate-400 border-slate-700/60'
              }`}
              title={hasPrediction ? 'Toggle your Stage 1 sketch' : 'Draw a prediction in Stage 1 first'}
            >
              My Prediction
            </button>
          </div>
        )}

        {/* Stage 6: Slope Probe Quick Jumps (exact for any phase φ and CW/CCW B) */}
        {stage === 'explain' && (
          <div className="flex items-center gap-1.5">
            <span className="text-[11px] text-rose-300 font-medium mr-1">Jump Slope Lens:</span>
            <button
              onClick={() => onSeekTime(timeForPhase(Math.PI * 0.5))}
              className="px-2.5 py-1 rounded-lg text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-400/40 transition"
            >
              Peak (slope = 0)
            </button>
            <button
              onClick={() => onSeekTime(timeForPhase(Math.PI))}
              className="px-2.5 py-1 rounded-lg text-xs font-medium bg-rose-500/15 hover:bg-rose-500/25 text-rose-200 border border-rose-400/40 transition"
            >
              Midline (steepest)
            </button>
            <button
              onClick={() => onSeekTime(timeForPhase(Math.PI * 1.5))}
              className="px-2.5 py-1 rounded-lg text-xs font-medium bg-amber-500/15 hover:bg-amber-500/25 text-amber-200 border border-amber-400/40 transition"
            >
              Trough (slope = 0)
            </button>
          </div>
        )}

        {/* Stage 7: Full Controlled Digital Experimentation */}
        {stage === 'experiment' && (
          <div className="flex flex-wrap items-center gap-3">
            {/* Speed B pills */}
            <div className="flex items-center gap-1 bg-slate-900/80 rounded-xl p-1 border border-slate-800">
              <span className="px-1.5 text-[10px] uppercase tracking-wider text-slate-400">
                Speed B
              </span>
              {([0.5, 1, 2, 3] as const).map((sp) => (
                <button
                  key={sp}
                  onClick={() => onSetSpeed(sp)}
                  className={`px-2 py-0.5 rounded-lg font-mono text-xs font-semibold transition ${
                    visualState.playbackSpeed === sp
                      ? 'bg-cyan-500/25 text-cyan-200 border border-cyan-400/50'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {sp}×
                </button>
              ))}
            </div>

            {/* 1× Baseline Ghost Overlay Toggle */}
            <button
              onClick={() => onToggleLayer('showBaselineGhostOverlay')}
              className={`px-2.5 py-1 rounded-lg text-xs font-medium border transition flex items-center gap-1.5 ${
                visualState.layers.showBaselineGhostOverlay
                  ? 'bg-violet-500/20 text-violet-200 border-violet-400/50'
                  : 'bg-slate-800/70 text-slate-400 border-slate-700/60'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              1× Ghost
            </button>

            {/* Amplitude A slider */}
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[11px] text-emerald-300">A</span>
              <input
                type="range"
                min={0.4}
                max={1.8}
                step={0.05}
                value={visualState.simOverrides.amplitudeScale}
                onChange={(e) =>
                  onSetSimOverrides({ amplitudeScale: parseFloat(e.target.value) })
                }
                className="studio-slider slider-emerald w-20"
                aria-label="Amplitude scale"
              />
              <span className="font-mono text-[11px] text-slate-300 w-8">
                {eff.amplitude.toFixed(1)}
              </span>
            </div>

            {/* Vertical Shift C slider (scaled dynamically to trial units) */}
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-[11px] text-amber-300">C</span>
              <input
                type="range"
                min={-shiftRange}
                max={shiftRange}
                step={shiftStep}
                value={visualState.simOverrides.verticalShiftOffset}
                onChange={(e) =>
                  onSetSimOverrides({ verticalShiftOffset: parseFloat(e.target.value) })
                }
                className="studio-slider slider-amber w-20"
                aria-label="Vertical shift C"
              />
              <span className="font-mono text-[11px] text-slate-300 w-10">
                {eff.verticalShift >= 0 ? '+' : ''}
                {eff.verticalShift.toFixed(1)}
              </span>
            </div>

            {eff.isSimulated && (
              <button
                onClick={onResetParams}
                className="px-2 py-1 rounded-lg text-[11px] text-slate-400 hover:text-slate-100 bg-slate-800/80 border border-slate-700/60 transition"
              >
                Reset
              </button>
            )}
          </div>
        )}
      </div>

      {/* Right: 2D ↔ 3D Perspective Switcher (always handy in Stage 7, or available in Stages 3–7) */}
      {(stage === 'experiment' || stage === 'project' || stage === 'construct') && (
        <div className="flex items-center gap-1 bg-slate-900/80 rounded-xl p-1 border border-slate-800">
          <button
            onClick={() => onSetPerspective('2d-front')}
            className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 transition ${
              visualState.perspective === '2d-front'
                ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="2D Front View: Circle + Projection + Graph"
          >
            <Columns2 className="w-3 h-3" />
            2D Front
          </button>
          <button
            onClick={() => onSetPerspective('2d-edge')}
            className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 transition ${
              visualState.perspective === '2d-edge'
                ? 'bg-amber-500/20 text-amber-200 border border-amber-400/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="2D Edge-On View: Collapses circle to 1D vertical oscillation"
          >
            <Eye className="w-3 h-3" />
            2D Edge
          </button>
          <button
            onClick={() => onSetPerspective('3d-helix')}
            className={`px-2 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1 transition ${
              visualState.perspective === '3d-helix'
                ? 'bg-violet-500/25 text-violet-200 border border-violet-400/50'
                : 'text-slate-400 hover:text-slate-200'
            }`}
            title="3D Helix View: Orbitable 3D extrusion through time"
          >
            <Box className="w-3 h-3" />
            3D Helix
          </button>
        </div>
      )}
    </div>
  );
};

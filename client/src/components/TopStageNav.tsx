import React from 'react';
import { Sparkles, Activity } from 'lucide-react';
import type { DataSourceKind, LearningStage } from '../../../shared/contracts';
import { STAGES } from '../state/stagePresets';

export type ExperimentModuleId = 'rotation' | 'bounce' | 'sound';

interface TopStageNavProps {
  activeModule: ExperimentModuleId;
  onSelectModule: (mod: ExperimentModuleId) => void;
  currentStage: LearningStage;
  dataSource: DataSourceKind;
  tutorOpen: boolean;
  onSelectStage: (stage: LearningStage) => void;
  onToggleTutor: () => void;
}

export const TopStageNav: React.FC<TopStageNavProps> = ({
  activeModule,
  onSelectModule,
  currentStage,
  dataSource,
  tutorOpen,
  onSelectStage,
  onToggleTutor,
}) => {
  const activeMeta = STAGES.find((s) => s.id === currentStage) ?? STAGES[0];

  const badgeStyle =
    dataSource === 'simulated'
      ? 'bg-violet-500/15 text-violet-300 border-violet-500/35'
      : dataSource === 'fitted'
        ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
        : 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35';

  const badgeLabel =
    dataSource === 'simulated'
      ? 'Simulated'
      : dataSource === 'fitted'
        ? 'Fitted Model'
        : 'Measured';

  return (
    <header className="shrink-0 px-4 pt-2.5 pb-1.5 flex flex-col gap-1.5 z-30">
      <div className="flex items-center justify-between gap-2.5">
        {/* Brand + Module Switcher */}
        <div className="flex items-center gap-3 shrink-0">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-cyan-400/25 to-emerald-400/20 border border-cyan-400/40 flex items-center justify-center shadow-[0_0_15px_rgba(34,211,238,0.2)]">
              <Activity className="w-4 h-4 text-cyan-300" />
            </div>
            <div className="leading-tight hidden xl:block">
              <div className="text-sm font-semibold tracking-tight text-slate-100">
                Mathematics in Motion
              </div>
              <div className="text-[10px] text-slate-400">Discovery Studio</div>
            </div>
          </div>

          {/* Pluggable Experiment Module Switcher */}
          <div className="flex items-center gap-0.5 bg-slate-900/80 border border-slate-800 rounded-xl p-0.5">
            {(
              [
                { id: 'rotation', label: 'Rotation' },
                { id: 'bounce', label: 'Bounce' },
                { id: 'sound', label: 'Sound' },
              ] as const
            ).map((m) => (
              <button
                key={m.id}
                onClick={() => onSelectModule(m.id)}
                className={`px-2 py-1 rounded-lg text-[11px] font-medium transition ${
                  activeModule === m.id
                    ? 'bg-cyan-500/20 text-cyan-200 border border-cyan-400/40'
                    : 'text-slate-400 hover:text-slate-200 border border-transparent'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* 8-Stage Stepper Pills (for Rotation module) */}
        {activeModule === 'rotation' ? (
          <nav
            aria-label="Learning stages"
            className="flex items-center gap-0.5 studio-glass rounded-full p-1 overflow-x-auto max-w-full"
          >
            {STAGES.map((stage) => {
              const active = stage.id === currentStage;
              return (
                <button
                  key={stage.id}
                  onClick={() => onSelectStage(stage.id)}
                  className={`px-2.5 py-1 rounded-full text-xs font-medium transition whitespace-nowrap flex items-center gap-1.5 ${
                    active
                      ? 'bg-cyan-400/20 text-cyan-200 border border-cyan-400/45 shadow-[0_0_12px_rgba(34,211,238,0.2)]'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-slate-800/60 border border-transparent'
                  }`}
                >
                  <span
                    className={`font-mono text-[10px] ${
                      active ? 'text-cyan-300' : 'text-slate-500'
                    }`}
                  >
                    {stage.number}
                  </span>
                  <span>{stage.shortLabel}</span>
                </button>
              );
            })}
          </nav>
        ) : (
          <div className="text-xs font-medium text-slate-300 studio-glass rounded-full px-4 py-1.5">
            {activeModule === 'bounce'
              ? 'Mathematics in Bounce · Geometric Decay hₙ = h₀ · rⁿ'
              : 'Mathematics in Sound · Frequency, Period T = 1/f & Octaves'}
          </div>
        )}

        {/* Right: Data Source Badge + Gemini Tutor Toggle */}
        <div className="flex items-center gap-2 shrink-0">
          {activeModule === 'rotation' && (
            <span
              className={`px-2.5 py-1 rounded-full text-[11px] font-medium border ${badgeStyle}`}
              title="Distinguishes original captured motion from fitted & simulated digital models"
            >
              {badgeLabel}
            </span>
          )}

          <button
            onClick={onToggleTutor}
            className={`px-3 py-1.5 rounded-xl text-xs font-medium border transition flex items-center gap-1.5 ${
              tutorOpen
                ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/50'
                : 'studio-glass text-slate-200 hover:border-cyan-400/40'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5 text-cyan-300" />
            Gemini Tutor
          </button>
        </div>
      </div>

      {/* Minimal Pedagogical Subtitle Bar */}
      {activeModule === 'rotation' && (
        <div className="flex items-center justify-between px-1 text-xs text-slate-400">
          <div className="flex items-center gap-2 truncate">
            <span className={`font-semibold ${activeMeta.accentClass}`}>
              Stage {activeMeta.number} · {activeMeta.title}:
            </span>
            <span className="text-slate-300/90 truncate">{activeMeta.prompt}</span>
          </div>
        </div>
      )}
    </header>
  );
};

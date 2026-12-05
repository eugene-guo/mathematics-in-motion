import React from 'react';
import type { DataSourceKind, LearningStage } from '../../../shared/contracts';
import { STAGES } from '../state/stagePresets';

export type ExperimentModuleId = 'rotation' | 'bounce' | 'sound' | 'flight';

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
  const provenanceColor =
    dataSource === 'simulated'
      ? 'text-[#7C3AED]'
      : dataSource === 'fitted'
        ? 'text-[#0D8A65]'
        : 'text-[#1C4ED8]';

  const provenanceDot =
    dataSource === 'simulated'
      ? 'bg-[#7C3AED]'
      : dataSource === 'fitted'
        ? 'bg-[#0D8A65]'
        : 'bg-[#1C4ED8]';

  const provenanceLabel =
    dataSource === 'simulated'
      ? 'Simulated'
      : dataSource === 'fitted'
        ? 'Fitted'
        : 'Measured';

  return (
    <header className="shrink-0 h-[62px] px-5 bg-[#F7F3EA]/95 backdrop-blur-md border-b border-[#181613]/15 flex items-center justify-between gap-3 z-30">
      {/* Left: Editorial Wordmark + Borderless Module Text Tabs */}
      <div className="flex items-center gap-3.5 shrink-0">
        <button
          onClick={() => onSelectModule('rotation')}
          className="text-left group flex items-baseline gap-1.5 cursor-pointer"
        >
          <span className="font-serif-editorial text-[23px] leading-none tracking-[-0.01em] text-[#181613]">
            Mathematics <em className="italic text-[#E63B2E]">in</em> Motion
          </span>
        </button>

        <span className="h-4 w-px bg-[#181613]/20 hidden md:inline-block" />

        <div className="flex items-center gap-3">
          {(
            [
              { id: 'rotation', label: 'Rotation' },
              { id: 'bounce', label: 'Bounce' },
              { id: 'sound', label: 'Sound' },
              { id: 'flight', label: 'Flight', soon: true },
            ] as const
          ).map((m) => {
            const active = activeModule === m.id;
            return (
              <button
                key={m.id}
                onClick={() => onSelectModule(m.id)}
                className={`relative py-1 text-[13px] tracking-[0.01em] transition flex items-center gap-1 cursor-pointer ${
                  active
                    ? 'font-bold text-[#181613]'
                    : 'font-semibold text-[#4A453E] hover:text-[#181613]'
                }`}
              >
                <span>{m.label}</span>
                {'soon' in m && m.soon && (
                  <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-[#E63B2E]">
                    Soon
                  </span>
                )}
                <span
                  className={`absolute left-0 right-0 -bottom-[18px] h-[2.5px] transition-all duration-200 ${
                    active ? 'bg-[#181613] opacity-100' : 'bg-transparent opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </div>
      </div>

      {/* Center: High-Contrast Numbered Editorial Stage Rail (01 Predict ... 08 Reflect — zero clipping!) */}
      {activeModule === 'rotation' ? (
        <nav
          aria-label="Learning stages"
          className="hidden xl:flex items-center gap-2.5"
        >
          {STAGES.map((stage) => {
            const active = stage.id === currentStage;
            return (
              <button
                key={stage.id}
                onClick={() => onSelectStage(stage.id)}
                className={`relative py-1 text-[12.5px] transition whitespace-nowrap flex items-baseline gap-1 cursor-pointer ${
                  active
                    ? 'font-bold text-[#181613]'
                    : 'font-semibold text-[#4A453E] hover:text-[#181613]'
                }`}
              >
                <span
                  className={`font-mono text-[10.5px] font-bold ${
                    active ? 'text-[#E63B2E]' : 'text-[#4A453E]'
                  }`}
                >
                  0{stage.number}
                </span>
                <span>{stage.shortLabel}</span>
                <span
                  className={`absolute left-0 right-0 -bottom-[18px] h-[2.5px] transition-all duration-200 ${
                    active ? 'bg-[#E63B2E] opacity-100' : 'bg-transparent opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </nav>
      ) : (
        <div className="hidden xl:flex items-center gap-2 text-[13px] text-[#3A352F]">
          <span className="font-mono uppercase tracking-[0.12em] text-[11px] font-bold text-[#E63B2E]">
            {activeModule === 'bounce'
              ? 'Geometric Decay'
              : activeModule === 'sound'
                ? 'Harmonic Waves'
                : 'Projectile Motion'}
          </span>
          <span>·</span>
          <span className="font-mono text-[13px] font-semibold text-[#181613]">
            {activeModule === 'bounce'
              ? 'hₙ = h₀ · rⁿ'
              : activeModule === 'sound'
                ? 'h = A sin(2πft)'
                : 'h = ax² + bx + c'}
          </span>
        </div>
      )}

      {/* Right: High-Contrast Typographic Provenance + Prominent Gemini Voice Trigger */}
      <div className="flex items-center gap-4 shrink-0">
        {activeModule === 'rotation' && (
          <div
            className={`hidden sm:flex items-center gap-1.5 font-mono text-[12.5px] font-bold ${provenanceColor}`}
            title="Data provenance: Measured vs Fitted vs Simulated"
          >
            <span className={`w-2 h-2 rounded-full ${provenanceDot}`} />
            <span>{provenanceLabel}</span>
          </div>
        )}

        <button
          onClick={onToggleTutor}
          className={`flex items-center gap-2 text-[13px] font-bold tracking-[0.01em] py-2 px-4 rounded-full transition cursor-pointer ${
            tutorOpen
              ? 'bg-[#E63B2E] text-[#F7F3EA]'
              : 'bg-[#181613] text-[#F7F3EA] hover:bg-[#E63B2E]'
          }`}
        >
          <span className="relative flex h-2 w-2">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F7F3EA] opacity-70" />
            <span className="relative inline-flex rounded-full h-2 w-2 bg-[#F7F3EA]" />
          </span>
          <span>Gemini Voice</span>
        </button>
      </div>
    </header>
  );
};

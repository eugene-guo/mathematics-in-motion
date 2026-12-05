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
    <header className="shrink-0 bg-[#F7F3EA]/96 backdrop-blur-md z-30">
      {/* Row 1 (56px): Editorial Wordmark + 1.5x Module Tabs + Prominent Gemini Voice */}
      <div className="h-[56px] px-6 border-b border-[#181613]/15 flex items-center justify-between gap-6">
        <div className="flex items-center gap-7 shrink-0">
          <button
            onClick={() => onSelectModule('rotation')}
            className="text-left group flex items-baseline cursor-pointer"
          >
            <span className="font-serif-editorial text-[27px] leading-none tracking-[-0.01em] text-[#181613]">
              Mathematics <em className="italic text-[#E63B2E]">in</em> Motion
            </span>
          </button>

          <span className="h-5 w-px bg-[#181613]/20 hidden md:inline-block" />

          <div className="flex items-center gap-6">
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
                  className={`relative py-1 text-[19px] tracking-[-0.01em] transition flex items-baseline gap-1.5 cursor-pointer ${
                    active
                      ? 'font-bold text-[#181613]'
                      : 'font-semibold text-[#3A352E] hover:text-[#181613]'
                  }`}
                >
                  <span>{m.label}</span>
                  {'soon' in m && m.soon && (
                    <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#E63B2E]">
                      Soon
                    </span>
                  )}
                  <span
                    className={`absolute left-0 right-0 -bottom-[11px] h-[3px] transition-all duration-200 ${
                      active ? 'bg-[#181613] opacity-100' : 'bg-transparent opacity-0'
                    }`}
                  />
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-5 shrink-0">
          {activeModule === 'rotation' && (
            <div
              className={`hidden sm:flex items-center gap-2 font-mono text-[14px] font-bold ${provenanceColor}`}
              title="Data provenance: Measured vs Fitted vs Simulated"
            >
              <span className={`w-2 h-2 rounded-full ${provenanceDot}`} />
              <span>{provenanceLabel}</span>
            </div>
          )}

          <button
            onClick={onToggleTutor}
            className={`flex items-center gap-2.5 text-[15px] font-bold tracking-[0.01em] py-2 px-5 rounded-full transition cursor-pointer ${
              tutorOpen
                ? 'bg-[#E63B2E] text-[#F7F3EA]'
                : 'bg-[#181613] text-[#F7F3EA] hover:bg-[#E63B2E]'
            }`}
          >
            <span className="relative flex h-2.5 w-2.5">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-[#F7F3EA] opacity-70" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-[#F7F3EA]" />
            </span>
            <span>Gemini Voice</span>
          </button>
        </div>
      </div>

      {/* Row 2 (46px): Full-Width Evenly Spaced 1.5x Stage Rail (Zero Clipping!) */}
      {activeModule === 'rotation' && (
        <nav
          aria-label="Learning stages"
          className="h-[46px] px-6 border-b border-[#181613]/15 flex items-center justify-between gap-2 overflow-x-auto"
        >
          {STAGES.map((stage) => {
            const active = stage.id === currentStage;
            return (
              <button
                key={stage.id}
                onClick={() => onSelectStage(stage.id)}
                className={`relative py-1 text-[16.5px] transition whitespace-nowrap flex items-baseline gap-1.5 cursor-pointer ${
                  active
                    ? 'font-bold text-[#181613]'
                    : 'font-semibold text-[#3A352E] hover:text-[#181613]'
                }`}
              >
                <span
                  className={`font-mono text-[13.5px] font-bold ${
                    active ? 'text-[#E63B2E]' : 'text-[#3A352E]'
                  }`}
                >
                  0{stage.number}
                </span>
                <span>{stage.shortLabel}</span>
                <span
                  className={`absolute left-0 right-0 -bottom-[9px] h-[3px] transition-all duration-200 ${
                    active ? 'bg-[#E63B2E] opacity-100' : 'bg-transparent opacity-0'
                  }`}
                />
              </button>
            );
          })}
        </nav>
      )}
    </header>
  );
};

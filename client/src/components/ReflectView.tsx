import React from 'react';
import { Mic, ArrowRight } from 'lucide-react';
import type {
  CapturedTrial,
  ConceptObjectiveId,
  ObjectiveAssessment,
  StudentPredictionPoint,
  UnderstandingSignal,
  VisualState,
} from '../../../shared/contracts';
import { CONCEPT_OBJECTIVES } from '../state/stagePresets';
import { classifyPredictionShape, getEffectiveModel } from '../data/demoTrials';

interface ReflectViewProps {
  trial: CapturedTrial;
  visualState: VisualState;
  studentPrediction: StudentPredictionPoint[];
  assessments: Record<ConceptObjectiveId, ObjectiveAssessment>;
  onJumpToStage: (stage: VisualState['stage']) => void;
  onOpenTutor: () => void;
  onAskReflectionPrompt: (prompt: string) => void;
}

const SIGNAL_STYLES: Record<UnderstandingSignal, { label: string; color: string }> = {
  not_observed: { label: 'Not observed', color: 'text-[#2D2924]' },
  misconception_detected: { label: 'Revisit', color: 'text-[#E63B2E]' },
  emerging: { label: 'Emerging', color: 'text-[#D98A00]' },
  developing: { label: 'Developing', color: 'text-[#1C4ED8]' },
  demonstrated: { label: 'Demonstrated', color: 'text-[#0D8A65]' },
};

export const ReflectView: React.FC<ReflectViewProps> = ({
  trial,
  visualState,
  studentPrediction,
  assessments,
  onJumpToStage,
  onOpenTutor,
  onAskReflectionPrompt,
}) => {
  const eff = getEffectiveModel(trial, visualState);
  const predClass = classifyPredictionShape(studentPrediction);

  const demonstratedCount = Object.values(assessments).filter(
    (a) => a.signal === 'demonstrated' || a.signal === 'developing'
  ).length;

  return (
    <div className="h-full w-full overflow-y-auto px-8 py-7 atelier-paper">
      <div className="max-w-6xl mx-auto">
        {/* Editorial Hero Synthesis Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#181613]/12 pb-5">
          <div>
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-[#E63B2E]">
              08 · Synthesis & Reflection
            </div>
            <h1 className="mt-1.5 font-serif-editorial text-[38px] leading-[1.06] text-[#181613]">
              From Physical Rotation to{' '}
              <em className="italic text-[#0D8A65]">Sinusoidal Law</em>
            </h1>
          </div>

          <div className="font-mono text-[19px] font-bold text-[#181613] pb-1">
            h = <span className="text-[#0D8A65]">{eff.amplitude.toFixed(1)}</span>{' '}
            sin(<span className="text-[#1C4ED8]">{eff.angularSpeed.toFixed(2)}</span>t
            {Math.abs(eff.phase) >= 0.02
              ? `${eff.phase >= 0 ? ' + ' : ' − '}${Math.abs(eff.phase).toFixed(2)}`
              : ''}
            )
            {eff.verticalShift >= 0 ? ' + ' : ' − '}
            <span className="text-[#D98A00]">{Math.abs(eff.verticalShift).toFixed(1)}</span>{' '}
            <span className="text-[#2D2924] text-[13px]">{trial.unitLabel}</span>
          </div>
        </div>

        {/* Main 2-Column Borderless Editorial Grid */}
        <div className="mt-7 grid grid-cols-1 lg:grid-cols-12 gap-10">
          {/* Left 8 cols: Key Insights + 7 Conceptual Signals */}
          <div className="lg:col-span-8 flex flex-col gap-8">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 border-b border-[#181613]/12 pb-6">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-[#2D2924]">
                  Stage 01 Prediction
                </div>
                <div className="mt-1.5 text-[14px] font-semibold text-[#E63B2E]">
                  {studentPrediction.length > 7 ? predClass.label : 'Not sketched yet'}
                </div>
                <p className="mt-1 text-[12px] leading-relaxed text-[#2D2924]">
                  {studentPrediction.length > 7
                    ? predClass.description
                    : 'Sketch in Stage 01 to compare intuition vs reality.'}
                </p>
              </div>

              <div>
                <div className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#2D2924]">
                  Key Physical Insight
                </div>
                <div className="mt-1.5 text-[16px] font-bold text-[#D98A00]">
                  v_h = 0 at Extrema
                </div>
                <p className="mt-1 text-[13.5px] leading-relaxed text-[#2D2924]">
                  Equal-time strobe dots crowd at peaks and troughs, forcing the gradient to flatten
                  smoothly.
                </p>
              </div>

              <div>
                <div className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#2D2924]">
                  Inverse Speed–Period Law
                </div>
                <div className="mt-1.5 font-mono text-[16px] font-bold text-[#7C3AED]">
                  T = 2π / |B| = {eff.period.toFixed(2)} s
                </div>
                <p className="mt-1 text-[13.5px] leading-relaxed text-[#2D2924]">
                  Doubling spin speed B packs 2 cycles into the original period while leaving radius A
                  and hub height D unchanged.
                </p>
              </div>
            </div>

            {/* 7 Conceptual Mastery Signals (Hairline Editorial Table, Zero Boxes) */}
            <div>
              <div className="flex items-baseline justify-between mb-3">
                <h2 className="font-serif-editorial text-[24px] text-[#181613]">
                  Conceptual Mastery Signals
                </h2>
                <span className="font-mono text-[11px] text-[#0D8A65]">
                  {demonstratedCount} / {CONCEPT_OBJECTIVES.length} active
                </span>
              </div>

              <div className="divide-y divide-[#181613]/10 border-t border-b border-[#181613]/12">
                {CONCEPT_OBJECTIVES.map((obj) => {
                  const assessment = assessments[obj.id];
                  const style = SIGNAL_STYLES[assessment.signal];
                  return (
                    <div
                      key={obj.id}
                      className="py-3 flex flex-col sm:flex-row sm:items-baseline justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[13px] font-semibold text-[#181613]">{obj.title}</div>
                        <div className="text-[12px] text-[#2D2924]">
                          {assessment.evidenceSummary || obj.shortDesc}
                        </div>
                      </div>
                      <span
                        className={`font-mono text-[10.5px] font-semibold uppercase tracking-[0.08em] shrink-0 ${style.color}`}
                      >
                        ● {style.label}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Right 4 cols: Socratic Voice Reflection Column */}
          <div className="lg:col-span-4 lg:border-l border-[#181613]/12 lg:pl-8 flex flex-col justify-between gap-6">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#0D8A65]">
                Live Voice Check-In
              </div>
              <h2 className="mt-1 font-serif-editorial text-[26px] leading-tight text-[#181613]">
                Reflect with <em className="italic text-[#E63B2E]">Gemini Coach</em>
              </h2>
              <p className="mt-2 text-[12.5px] leading-relaxed text-[#2D2924]">
                Explain your discoveries in your own words. Select a prompt below or start a live
                voice reflection:
              </p>

              <div className="mt-4 divide-y divide-[#181613]/10 border-t border-b border-[#181613]/12">
                {[
                  {
                    tag: 'Dot Clustering',
                    prompt:
                      'Why did the vertical strobe dots bunch up near the top and bottom even though the wheel spun at constant speed?',
                  },
                  {
                    tag: 'Inverse B–T Law',
                    prompt:
                      'When we doubled angular speed B to 2×, why did the period T halve while amplitude A stayed unchanged?',
                  },
                  {
                    tag: '3D Helix',
                    prompt:
                      'How does the 3D Ferris Wheel Helix prove that a sine wave is circular motion viewed through time?',
                  },
                ].map((item) => (
                  <button
                    key={item.tag}
                    onClick={() => onAskReflectionPrompt(item.prompt)}
                    className="w-full text-left py-3 group cursor-pointer"
                  >
                    <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-[0.1em] text-[#1C4ED8]">
                      <span>{item.tag}</span>
                      <span className="text-[#E63B2E] opacity-70 group-hover:opacity-100 transition">
                        Ask →
                      </span>
                    </div>
                    <div className="mt-1 text-[12.5px] leading-snug text-[#181613] group-hover:text-[#E63B2E] transition">
                      “{item.prompt}”
                    </div>
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-col gap-2.5">
              <button
                onClick={onOpenTutor}
                className="w-full py-2.5 rounded-full text-[12px] font-semibold bg-[#181613] hover:bg-[#E63B2E] text-[#F7F3EA] transition flex items-center justify-center gap-2 cursor-pointer"
              >
                <Mic className="w-3.5 h-3.5" />
                Start Voice Reflection with Gemini Coach
              </button>
              <button
                onClick={() => onJumpToStage('experiment')}
                className="w-full py-1.5 text-[12px] font-medium text-[#2D2924] hover:text-[#181613] flex items-center justify-center gap-1 transition cursor-pointer"
              >
                Return to 07 Experiment <ArrowRight className="w-3 h-3" />
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

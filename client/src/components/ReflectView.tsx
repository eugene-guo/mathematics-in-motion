import React, { useState } from 'react';
import { Mic, ArrowRight, Send } from 'lucide-react';
import type {
  CapturedTrial,
  ConceptObjectiveId,
  ObjectiveAssessment,
  StudentPredictionPoint,
  VisualState,
} from '../../../shared/contracts';
import { getEffectiveModel } from '../data/demoTrials';
import { RECORDED_COACH } from '../copyMode';

interface ReflectViewProps {
  trial: CapturedTrial;
  visualState: VisualState;
  studentPrediction: StudentPredictionPoint[];
  assessments: Record<ConceptObjectiveId, ObjectiveAssessment>;
  onJumpToStage: (stage: VisualState['stage']) => void;
  onOpenTutor: () => void;
  onAskReflectionPrompt: (prompt: string) => void;
}

const IDEAS_EXPLORED: Array<{ id: ConceptObjectiveId; label: string }> = [
  { id: 'vertical_projection', label: 'Vertical Projection' },
  { id: 'dot_clustering', label: 'Dot Clustering' },
  { id: 'sine_curve_shape', label: 'Wave Slope' },
  { id: 'amplitude_A', label: 'Radius A' },
  { id: 'angular_speed_vs_period', label: 'Spin Speed B' },
  { id: 'vertical_translation_C', label: 'Hub Height D' },
  { id: 'inverse_B_T_relationship', label: 'Period T = 2π/|B|' },
];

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
  const [usedToThink, setUsedToThink] = useState('');
  const [nowIThink, setNowIThink] = useState('');
  const [shared, setShared] = useState(false);

  const hasSketch = studentPrediction.length > 5;

  // Build clean SVG polyline path for the student's Stage 1 sketch
  const sketchPath = hasSketch
    ? studentPrediction
        .map((p, idx) => {
          const sx = 12 + p.tNorm * 276;
          const sy = 56 - p.yNorm * 40;
          return `${idx === 0 ? 'M' : 'L'} ${sx.toFixed(1)} ${sy.toFixed(1)}`;
        })
        .join(' ')
    : '';

  const handleShareWithCoach = () => {
    const beforePart = usedToThink.trim()
      ? usedToThink.trim()
      : hasSketch
        ? 'I sketched my initial prediction in Stage 1.'
        : 'I was unsure what shape height vs time would make.';
    const nowPart = nowIThink.trim()
      ? nowIThink.trim()
      : 'Now I see how steady circular rotation creates a smooth sine wave whose period depends on spin speed B.';

    onAskReflectionPrompt(
      `Here is my reflection — I used to think: "${beforePart}" Now I think: "${nowPart}" Can you give me feedback and check if I have any misconceptions?`
    );
    setShared(true);
  };

  return (
    <div className="h-full w-full overflow-y-auto px-8 py-8 atelier-paper flex flex-col justify-between">
      <div className="max-w-5xl w-full mx-auto flex-1 flex flex-col justify-between gap-8">
        {/* 1. Clean Editorial Header + 1-Line Equation Summary */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[#181613]/14 pb-5">
          <div>
            <div className="font-mono text-[11px] font-bold uppercase tracking-[0.16em] text-[#E63B2E]">
              08 · Thinking Routine
            </div>
            <h1 className="mt-1 font-serif-editorial text-[38px] leading-[1.06] text-[#181613]">
              Reflect on Your <em className="italic text-[#0D8A65]">Thinking</em>
            </h1>
          </div>

          <div className="font-mono text-[19px] font-bold text-[#181613] pb-1">
            h = <span className="text-[#0D8A65]">{eff.amplitude.toFixed(1)}</span>{' '}
            sin(<span className="text-[#1C4ED8]">{eff.angularSpeed.toFixed(2)}</span>t
            {Math.abs(eff.phase) >= 0.02
              ? `${eff.phase >= 0 ? ' + ' : ' − '}${Math.abs(eff.phase).toFixed(2)}`
              : ''}
            )
            {Math.abs(eff.verticalShift) >= 0.05 && (
              <>
                {eff.verticalShift >= 0 ? ' + ' : ' − '}
                <span className="text-[#D98A00]">{Math.abs(eff.verticalShift).toFixed(1)}</span>
              </>
            )}{' '}
            <span className="text-[#2D2924] text-[13px]">{trial.unitLabel}</span>
          </div>
        </div>

        {/* 2. Two-Column Visible Thinking Routine: "I used to think… / Now I think…" */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-10 items-start">
          {/* Left Column: I used to think… */}
          <div className="flex flex-col gap-4">
            <h2 className="font-serif-editorial text-[28px] leading-tight text-[#181613]">
              I used to think…
            </h2>

            {hasSketch ? (
              <div className="rounded-xl border border-[#181613]/14 bg-[#FBF9F4] p-3">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#2D2924]">
                    Your Stage 1 Sketch
                  </span>
                  <button
                    onClick={() => onJumpToStage('predict')}
                    className="font-mono text-[11px] font-bold text-[#1C4ED8] hover:underline cursor-pointer"
                  >
                    Revisit Stage 1 →
                  </button>
                </div>
                <svg
                  viewBox="0 0 300 112"
                  className="w-full h-[108px] block"
                  aria-label="Your Stage 1 prediction sketch"
                >
                  <line
                    x1="12"
                    y1="56"
                    x2="288"
                    y2="56"
                    stroke="rgba(24,22,19,0.22)"
                    strokeDasharray="4 4"
                    strokeWidth="1.2"
                  />
                  <path
                    d={sketchPath}
                    fill="none"
                    stroke="#E63B2E"
                    strokeWidth="2.8"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-[#181613]/22 bg-[#FBF9F4]/60 px-4 py-3 flex items-center justify-between">
                <span className="text-[13.5px] text-[#2D2924]">
                  No Stage 1 sketch saved yet — jot down your first instinct below.
                </span>
                <button
                  onClick={() => onJumpToStage('predict')}
                  className="font-mono text-[11.5px] font-bold text-[#E63B2E] hover:underline shrink-0 ml-3 cursor-pointer"
                >
                  Sketch →
                </button>
              </div>
            )}

            <textarea
              value={usedToThink}
              onChange={(e) => {
                setUsedToThink(e.target.value);
                setShared(false);
              }}
              rows={4}
              placeholder="Before watching the wheel, I thought height h would…"
              className="w-full bg-transparent border-b-2 border-[#181613]/20 focus:border-[#E63B2E] outline-none py-2.5 text-[16px] leading-relaxed text-[#181613] placeholder:text-[#2D2924]/50 resize-none transition"
            />
          </div>

          {/* Right Column: Now I think… */}
          <div className="lg:border-l border-[#181613]/14 lg:pl-10 flex flex-col gap-5">
            <h2 className="font-serif-editorial text-[28px] leading-tight text-[#0D8A65]">
              Now I think…
            </h2>

            <textarea
              value={nowIThink}
              onChange={(e) => {
                setNowIThink(e.target.value);
                setShared(false);
              }}
              rows={5}
              placeholder="Now I think the graph curves smoothly (and period T changes with B) because…"
              className="w-full bg-[#FBF9F4]/80 rounded-xl border border-[#181613]/14 focus:border-[#0D8A65] outline-none p-4 text-[16px] leading-relaxed text-[#181613] placeholder:text-[#2D2924]/50 resize-none transition"
            />

            {!RECORDED_COACH && (
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  onClick={handleShareWithCoach}
                  className="px-5 py-2.5 rounded-full text-[14px] font-bold bg-[#181613] hover:bg-[#0D8A65] text-[#F7F3EA] transition flex items-center gap-2 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  {shared ? 'Shared with Gemini Coach ✓' : 'Share with Gemini Coach →'}
                </button>

                <button
                  onClick={onOpenTutor}
                  className="px-4 py-2.5 rounded-full text-[13.5px] font-bold border border-[#E63B2E]/40 text-[#E63B2E] hover:bg-[#E63B2E]/8 transition flex items-center gap-2 cursor-pointer"
                >
                  <Mic className="w-4 h-4" />
                  Hold [Space] to talk it through
                </button>
              </div>
            )}
          </div>
        </div>

        {/* 3. Minimal, Warm Single-Row "Ideas Explored" Pill Strip (Not a Test Scorecard!) */}
        <div className="border-t border-[#181613]/14 pt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] font-bold uppercase tracking-[0.12em] text-[#2D2924] mr-1">
              Ideas Explored
            </span>
            {IDEAS_EXPLORED.map((idea) => {
              const signal = assessments[idea.id]?.signal ?? 'not_observed';
              const isExplored =
                signal === 'demonstrated' || signal === 'developing' || signal === 'emerging';
              const needsRevisit = signal === 'misconception_detected';
              const dotClass = needsRevisit
                ? 'bg-[#D98A00]'
                : isExplored
                  ? 'bg-[#0D8A65]'
                  : 'bg-[#181613]/25';

              return (
                <span
                  key={idea.id}
                  title={
                    needsRevisit
                      ? 'Gemini Coach can help revisit this idea'
                      : isExplored
                        ? 'Explored during your session'
                        : 'Ready to explore'
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#FBF9F4] border border-[#181613]/12 text-[12.5px] font-semibold text-[#181613]"
                >
                  <span className={`w-2 h-2 rounded-full ${dotClass}`} />
                  {idea.label}
                </span>
              );
            })}
          </div>

          <button
            onClick={() => onJumpToStage('experiment')}
            className="text-[13px] font-semibold text-[#2D2924] hover:text-[#181613] flex items-center gap-1 transition cursor-pointer shrink-0"
          >
            Back to Experiment <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>
  );
};

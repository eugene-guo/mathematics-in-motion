import React from 'react';
import { CheckCircle2, Circle, AlertTriangle, Sparkles, Mic } from 'lucide-react';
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

const SIGNAL_STYLES: Record<
  UnderstandingSignal,
  { label: string; badge: string; icon: React.ReactNode }
> = {
  not_observed: {
    label: 'Not observed',
    badge: 'bg-slate-800/80 text-slate-400 border-slate-700/60',
    icon: <Circle className="w-3.5 h-3.5 text-slate-500" />,
  },
  misconception_detected: {
    label: 'Revisit',
    badge: 'bg-rose-500/15 text-rose-300 border-rose-500/40',
    icon: <AlertTriangle className="w-3.5 h-3.5 text-rose-400" />,
  },
  emerging: {
    label: 'Emerging',
    badge: 'bg-amber-500/15 text-amber-300 border-amber-500/40',
    icon: <Sparkles className="w-3.5 h-3.5 text-amber-400" />,
  },
  developing: {
    label: 'Developing',
    badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40',
    icon: <Sparkles className="w-3.5 h-3.5 text-cyan-400" />,
  },
  demonstrated: {
    label: 'Demonstrated',
    badge: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/40',
    icon: <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" />,
  },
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
    <div className="h-full w-full overflow-y-auto px-5 pb-6 pt-2">
      <div className="max-w-6xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left 8 cols: Discovery Journey + 7 Conceptual Objective Pills */}
        <div className="lg:col-span-8 flex flex-col gap-4">
          {/* Discovery Summary Card */}
          <div className="studio-glass rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-medium uppercase tracking-wider text-cyan-400">
                  Your Discovery Summary
                </div>
                <h2 className="mt-1 text-xl font-semibold text-slate-100">
                  From Physical Rotation to{' '}
                  <span className="font-mono text-emerald-300">y(t) = A sin(Bt + φ) + C</span>
                </h2>
              </div>
              <div className="font-mono text-xs px-3 py-1.5 rounded-xl bg-slate-900/90 border border-slate-700/70 text-slate-200">
                y(t) = <span className="text-emerald-300">{eff.amplitude.toFixed(1)}</span> sin(
                <span className="text-cyan-300">{eff.angularSpeed.toFixed(2)}</span>t
                {Math.abs(eff.phase) > 0.02
                  ? `${eff.phase >= 0 ? '+' : '−'}${Math.abs(eff.phase).toFixed(2)}`
                  : ''}
                )
                {eff.verticalShift >= 0 ? ' + ' : ' − '}
                <span className="text-amber-300">{Math.abs(eff.verticalShift).toFixed(1)}</span>{' '}
                <span className="text-slate-500">{trial.unitLabel}</span>
              </div>
            </div>

            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="rounded-xl bg-slate-900/75 border border-slate-800/80 p-3">
                <div className="text-[11px] text-slate-400">Stage 1 Prediction</div>
                <div className="mt-1 text-sm font-semibold text-rose-300">
                  {studentPrediction.length > 7 ? predClass.label : 'Not sketched yet'}
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  {studentPrediction.length > 7
                    ? predClass.description
                    : 'Try sketching in Stage 1 to compare intuition vs reality.'}
                </p>
              </div>

              <div className="rounded-xl bg-slate-900/75 border border-slate-800/80 p-3">
                <div className="text-[11px] text-slate-400">Key Physical Insight</div>
                <div className="mt-1 text-sm font-semibold text-amber-300">
                  v_y = 0 at Peaks & Troughs
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  Equal-time strobe dots crowd near extrema, forcing the graph’s slope to flatten smoothly.
                </p>
              </div>

              <div className="rounded-xl bg-slate-900/75 border border-slate-800/80 p-3">
                <div className="text-[11px] text-slate-400">Inverse Speed–Period Law</div>
                <div className="mt-1 text-sm font-semibold text-violet-300 font-mono">
                  T = 2π / |B| = {eff.period.toFixed(2)} s
                </div>
                <p className="mt-1 text-[11px] text-slate-400">
                  Doubling angular speed B packs 2 full cycles into the original period without changing A or C.
                </p>
              </div>
            </div>
          </div>

          {/* 7 Conceptual Objective Progress Pills */}
          <div className="studio-glass rounded-2xl p-5">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-100">
                  Conceptual Mastery Signals (Provisional)
                </h3>
                <p className="text-xs text-slate-400">
                  Updated live as you experiment or discuss with the Gemini Voice Tutor.
                </p>
              </div>
              <span className="font-mono text-xs px-2.5 py-1 rounded-full bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                {demonstratedCount} / {CONCEPT_OBJECTIVES.length} active
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {CONCEPT_OBJECTIVES.map((obj) => {
                const assessment = assessments[obj.id];
                const style = SIGNAL_STYLES[assessment.signal];
                return (
                  <div
                    key={obj.id}
                    className="rounded-xl bg-slate-900/70 border border-slate-800/80 p-3 flex flex-col justify-between gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-2">
                        {style.icon}
                        <span className="text-xs font-semibold text-slate-200">{obj.title}</span>
                      </div>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-medium border shrink-0 ${style.badge}`}
                      >
                        {style.label}
                      </span>
                    </div>
                    <p className="text-[11px] text-slate-400 leading-relaxed">
                      {assessment.evidenceSummary || obj.shortDesc}
                    </p>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right 4 cols: Socratic Voice & Prompt Reflection Studio */}
        <div className="lg:col-span-4 studio-glass rounded-2xl p-5 flex flex-col justify-between min-h-[380px] border border-cyan-500/25">
          <div>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-cyan-500/30 to-emerald-500/25 border border-cyan-400/45 flex items-center justify-center">
                  <Mic className="w-4 h-4 text-cyan-300" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-slate-100">Reflect with Gemini</div>
                  <div className="text-[11px] text-emerald-400">Live Voice & Socratic Check-In</div>
                </div>
              </div>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                Live Ready
              </span>
            </div>

            <p className="mt-3 text-xs text-slate-400 leading-relaxed">
              Explain your discoveries in your own words — tap a reflection prompt below or start a
              live voice conversation:
            </p>

            <div className="mt-3 flex flex-col gap-2">
              {[
                {
                  tag: 'Dot Clustering',
                  prompt:
                    'Why did the vertical strobe dots bunch up near the top and bottom even though the ball spun at constant speed?',
                },
                {
                  tag: 'Inverse B–T Law',
                  prompt:
                    'When we doubled angular speed B to 2×, why did the period T halve while amplitude A stayed the same?',
                },
                {
                  tag: '3D Geometry',
                  prompt:
                    'How does the 3D Helix prove that a sine wave is just circular motion viewed from the side through time?',
                },
              ].map((item) => (
                <button
                  key={item.tag}
                  onClick={() => onAskReflectionPrompt(item.prompt)}
                  className="w-full text-left rounded-xl bg-slate-900/80 hover:bg-slate-800/90 border border-slate-800 hover:border-cyan-400/45 p-3 transition group"
                >
                  <div className="flex items-center justify-between text-[10px] font-mono text-cyan-300 mb-1">
                    <span>{item.tag}</span>
                    <span className="text-slate-500 group-hover:text-cyan-300 transition">Ask Gemini →</span>
                  </div>
                  <div className="text-xs text-slate-200 leading-snug">“{item.prompt}”</div>
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 flex flex-col gap-2">
            <button
              onClick={onOpenTutor}
              className="w-full py-2.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 transition shadow-[0_0_16px_rgba(34,211,238,0.3)] flex items-center justify-center gap-2"
            >
              <Mic className="w-3.5 h-3.5" />
              Start Voice Reflection with Gemini
            </button>
            <button
              onClick={() => onJumpToStage('experiment')}
              className="w-full py-2 rounded-xl text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-400/35 transition"
            >
              Return to Stage 7 Experimentation
            </button>
            <button
              onClick={() => onJumpToStage('construct')}
              className="w-full py-2 rounded-xl text-xs font-medium bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 border border-slate-700/60 transition"
            >
              Replay Stage 5 Unspool Choreography
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

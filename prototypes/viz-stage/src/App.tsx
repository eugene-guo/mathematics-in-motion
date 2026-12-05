import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import type {
  AppContextSnapshot,
  AppControlAPI,
  CapturedTrial,
  ConceptObjectiveId,
  LearningStage,
  ObjectiveAssessment,
  StudentPredictionPoint,
  TutorToolCall,
  VisualState,
} from '../../../shared/contracts';
import {
  classifyPredictionShape,
  DEMO_TRIALS,
  type DemoTrialPresetId,
  getEffectiveModel,
} from './data/demoTrials';
import { createInitialAssessments, getVisualStateForStage } from './state/stagePresets';
import { TopStageNav } from './components/TopStageNav';
import { PredictCanvas } from './components/PredictCanvas';
import { MotionStage2D } from './components/MotionStage2D';
import { HelixStage3D } from './components/HelixStage3D';
import { AngularHudOverlay } from './components/AngularHudOverlay';
import { BottomControlDock } from './components/BottomControlDock';
import { ReflectView } from './components/ReflectView';
import { AiToolSimulatorDrawer } from './components/AiToolSimulatorDrawer';

declare global {
  interface Window {
    __MATH_IN_MOTION_API__?: AppControlAPI;
  }
}

interface ActiveChallenge {
  title: string;
  prompt: string;
  targetObjectiveId: ConceptObjectiveId;
}

export const App: React.FC = () => {
  const [trial, setTrial] = useState<CapturedTrial>(DEMO_TRIALS.standard);
  const [visualState, setVisualState] = useState<VisualState>(() =>
    getVisualStateForStage('construct')
  );
  const [studentPrediction, setStudentPrediction] = useState<StudentPredictionPoint[]>(() => {
    // Pre-seed a realistic triangle/zigzag student prediction so Stage 5 overlay is immediately compelling
    const pts: StudentPredictionPoint[] = [];
    for (let i = 0; i <= 80; i++) {
      const tNorm = i / 80;
      const phase = (tNorm * 2) % 1;
      let yNorm = 0;
      if (phase < 0.25) yNorm = phase * 4;
      else if (phase < 0.75) yNorm = 1 - (phase - 0.25) * 4;
      else yNorm = -1 + (phase - 0.75) * 4;
      pts.push({ tNorm, yNorm });
    }
    return pts;
  });
  const [assessments, setAssessments] = useState<Record<ConceptObjectiveId, ObjectiveAssessment>>(
    createInitialAssessments
  );
  const [recentEvents, setRecentEvents] = useState<string[]>([
    'Loaded Standard Orbit demo trial (T = 3.0 s)',
  ]);
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [activeChallenge, setActiveChallenge] = useState<ActiveChallenge | null>(null);

  const unspoolAnimRef = useRef<number | null>(null);

  const pushEvent = useCallback((msg: string) => {
    setRecentEvents((prev) => [msg, ...prev.slice(0, 11)]);
  }, []);

  // Master 60fps playback clock
  useEffect(() => {
    if (!visualState.isPlaying || visualState.stage === 'predict' || visualState.stage === 'reflect') {
      return;
    }
    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setVisualState((prev) => {
        if (!prev.isPlaying) return prev;
        let nextT = prev.currentTimeSec + dt;
        if (nextT > trial.durationSec) nextT = nextT % trial.durationSec;
        return { ...prev, currentTimeSec: nextT };
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [visualState.isPlaying, visualState.stage, trial.durationSec]);

  // Smoothly animate Stage 5 unspoolProgress
  const runUnspoolAnimation = useCallback((targetProgress = 1, durationMs = 2000, startFromZero = true) => {
    if (unspoolAnimRef.current !== null) cancelAnimationFrame(unspoolAnimRef.current);
    const startVal = startFromZero ? 0 : visualState.unspoolProgress;
    const t0 = performance.now();

    const step = (now: number) => {
      const frac = Math.min(1, (now - t0) / Math.max(100, durationMs));
      const eased = 1 - Math.pow(1 - frac, 3);
      const val = startVal + (targetProgress - startVal) * eased;
      setVisualState((prev) => ({ ...prev, unspoolProgress: val }));
      if (frac < 1) {
        unspoolAnimRef.current = requestAnimationFrame(step);
      } else {
        unspoolAnimRef.current = null;
      }
    };

    unspoolAnimRef.current = requestAnimationFrame(step);
  }, [visualState.unspoolProgress]);

  const handleSelectStage = useCallback(
    (stage: LearningStage) => {
      setVisualState((prev) => getVisualStateForStage(stage, prev));
      pushEvent(`Switched to Stage: ${stage}`);
    },
    [pushEvent]
  );

  // Refs for stable AppControlAPI snapshot
  const latestRef = useRef({ trial, visualState, studentPrediction, assessments, recentEvents });
  latestRef.current = { trial, visualState, studentPrediction, assessments, recentEvents };

  // Full imperative AppControlAPI implementation from shared/contracts.ts
  const appControlApi = useMemo<AppControlAPI>(
    () => ({
      executeToolCall(call: TutorToolCall) {
        switch (call.name) {
          case 'set_stage': {
            setVisualState((prev) => getVisualStateForStage(call.args.stage, prev));
            pushEvent(`AI → set_stage(${call.args.stage})`);
            return { ok: true, summary: `Moved to stage '${call.args.stage}'.` };
          }
          case 'control_playback': {
            const { action, seekTimeSec } = call.args;
            setVisualState((prev) => ({
              ...prev,
              isPlaying: action === 'pause' ? false : true,
              currentTimeSec:
                action === 'replay'
                  ? 0
                  : typeof seekTimeSec === 'number'
                    ? Math.max(0, Math.min(latestRef.current.trial.durationSec, seekTimeSec))
                    : prev.currentTimeSec,
            }));
            pushEvent(`AI → control_playback(${action})`);
            return { ok: true, summary: `Playback ${action}.` };
          }
          case 'set_playback_speed': {
            const { speed, showBaselineGhost } = call.args;
            setVisualState((prev) => ({
              ...prev,
              stage: prev.stage === 'predict' || prev.stage === 'reflect' ? 'experiment' : prev.stage,
              playbackSpeed: speed,
              unspoolProgress: 1,
              layers: {
                ...prev.layers,
                showSineCurve: true,
                showFittedModel: true,
                showBaselineGhostOverlay:
                  typeof showBaselineGhost === 'boolean'
                    ? showBaselineGhost
                    : prev.layers.showBaselineGhostOverlay,
              },
            }));
            pushEvent(`AI → set_playback_speed(${speed}×, ghost=${Boolean(showBaselineGhost)})`);
            return { ok: true, summary: `Speed set to ${speed}× (ghost=${Boolean(showBaselineGhost)}).` };
          }
          case 'toggle_visual_layer': {
            const { layer, visible } = call.args;
            setVisualState((prev) => ({
              ...prev,
              layers: { ...prev.layers, [layer]: visible },
            }));
            pushEvent(`AI → toggle_visual_layer(${layer}=${visible})`);
            return { ok: true, summary: `Layer '${layer}' set to ${visible}.` };
          }
          case 'animate_graph_construction': {
            const { targetProgress, durationMs = 2000 } = call.args;
            setVisualState((prev) => ({
              ...getVisualStateForStage('construct', prev),
              unspoolProgress: 0,
            }));
            runUnspoolAnimation(targetProgress, durationMs, true);
            pushEvent(`AI → animate_graph_construction(${Math.round(targetProgress * 100)}%)`);
            return { ok: true, summary: `Animating graph unspool to ${Math.round(targetProgress * 100)}%.` };
          }
          case 'highlight_feature': {
            setVisualState((prev) => ({
              ...prev,
              highlight: call.args,
            }));
            pushEvent(`AI → highlight_feature(${call.args.kind})`);
            return { ok: true, summary: `Highlighted '${call.args.kind}'.` };
          }
          case 'set_math_parameters': {
            const { amplitudeScale, verticalShiftOffset, phaseOffsetRad, showBaselineGhost } = call.args;
            setVisualState((prev) => ({
              ...prev,
              stage: prev.stage === 'predict' || prev.stage === 'reflect' ? 'experiment' : prev.stage,
              unspoolProgress: 1,
              layers: {
                ...prev.layers,
                showSineCurve: true,
                showBaselineGhostOverlay:
                  typeof showBaselineGhost === 'boolean'
                    ? showBaselineGhost
                    : prev.layers.showBaselineGhostOverlay,
              },
              simOverrides: {
                amplitudeScale: amplitudeScale ?? prev.simOverrides.amplitudeScale,
                verticalShiftOffset: verticalShiftOffset ?? prev.simOverrides.verticalShiftOffset,
                phaseOffsetRad: phaseOffsetRad ?? prev.simOverrides.phaseOffsetRad,
              },
            }));
            pushEvent(`AI → set_math_parameters(A=${amplitudeScale ?? '—'}, C=${verticalShiftOffset ?? '—'})`);
            return { ok: true, summary: `Updated math parameters.` };
          }
          case 'set_angle_unit': {
            setVisualState((prev) => ({ ...prev, angleUnit: call.args.unit }));
            pushEvent(`AI → set_angle_unit(${call.args.unit})`);
            return { ok: true, summary: `Angle unit set to ${call.args.unit}.` };
          }
          case 'set_camera_perspective': {
            setVisualState((prev) => ({
              ...prev,
              stage: prev.stage === 'predict' || prev.stage === 'reflect' ? 'experiment' : prev.stage,
              perspective: call.args.perspective,
            }));
            pushEvent(`AI → set_camera_perspective(${call.args.perspective})`);
            return { ok: true, summary: `Perspective switched to ${call.args.perspective}.` };
          }
          case 'load_demo_trial': {
            const nextTrial = DEMO_TRIALS[call.args.presetId];
            setTrial(nextTrial);
            setVisualState((prev) => ({ ...prev, currentTimeSec: 0 }));
            pushEvent(`AI → load_demo_trial(${call.args.presetId})`);
            return { ok: true, summary: `Loaded demo trial '${nextTrial.label}'.` };
          }
          case 'record_assessment_signal': {
            const { objectiveId, signal, evidenceSummary, misconception } = call.args;
            setAssessments((prev) => ({
              ...prev,
              [objectiveId]: {
                objectiveId,
                signal,
                evidenceSummary,
                detectedMisconceptions: misconception
                  ? [...prev[objectiveId].detectedMisconceptions, misconception]
                  : prev[objectiveId].detectedMisconceptions,
                updatedAtIso: new Date().toISOString(),
              },
            }));
            pushEvent(`AI → assessment(${objectiveId} = ${signal})`);
            return { ok: true, summary: `Recorded ${signal} for ${objectiveId}.` };
          }
          case 'present_challenge': {
            setActiveChallenge(call.args);
            pushEvent(`AI → present_challenge(${call.args.title})`);
            return { ok: true, summary: `Presented challenge '${call.args.title}'.` };
          }
        }
      },

      getContextSnapshot(): AppContextSnapshot {
        const { trial: tr, visualState: vs, studentPrediction: pred, assessments: assess, recentEvents: evs } =
          latestRef.current;
        const eff = getEffectiveModel(tr, vs);
        const predClass = classifyPredictionShape(pred);

        return {
          experimentModule: 'rotation',
          stage: vs.stage,
          visualState: vs,
          activeTrialSummary: {
            id: tr.id,
            label: tr.label,
            source: eff.dataSource,
            durationSec: tr.durationSec,
            amplitude: eff.amplitude,
            angularSpeedRadPerSec: tr.fittedModel.angularSpeed,
            periodSec: tr.fittedModel.period,
            verticalShift: eff.verticalShift,
            effectiveAngularSpeed: eff.angularSpeed,
            effectivePeriodSec: eff.period,
            rSquared: tr.fittedModel.rSquared,
          },
          hasStudentPrediction: pred.length > 7,
          studentPredictionShapeSummary: pred.length > 7 ? predClass.label : undefined,
          assessments: assess,
          recentEvents: evs,
        };
      },
    }),
    [pushEvent, runUnspoolAnimation]
  );

  // Expose imperative API globally for browser verification & Phase 2 Gemini integration
  useEffect(() => {
    window.__MATH_IN_MOTION_API__ = appControlApi;
    return () => {
      delete window.__MATH_IN_MOTION_API__;
    };
  }, [appControlApi]);

  const effectiveModel = getEffectiveModel(trial, visualState);

  return (
    <div className="h-screen w-screen flex flex-col bg-[#070b14] text-slate-100 overflow-hidden select-none">
      {/* Top 8-Stage Navigation + Data Source Badge */}
      <TopStageNav
        currentStage={visualState.stage}
        dataSource={effectiveModel.dataSource}
        aiDrawerOpen={aiDrawerOpen}
        onSelectStage={handleSelectStage}
        onToggleAiDrawer={() => setAiDrawerOpen((o) => !o)}
      />

      {/* Main Canvas-First Studio Workspace */}
      <main className="relative flex-1 min-h-0 w-full overflow-hidden">
        {visualState.stage === 'predict' ? (
          <PredictCanvas
            points={studentPrediction}
            onChangePoints={setStudentPrediction}
            onContinue={() => handleSelectStage('capture')}
          />
        ) : visualState.stage === 'reflect' ? (
          <ReflectView
            trial={trial}
            visualState={visualState}
            studentPrediction={studentPrediction}
            assessments={assessments}
            onJumpToStage={handleSelectStage}
          />
        ) : (
          <>
            {visualState.perspective === '3d-helix' ? (
              <HelixStage3D trial={trial} visualState={visualState} />
            ) : (
              <MotionStage2D
                trial={trial}
                visualState={visualState}
                studentPrediction={studentPrediction}
                onSeekTime={(t) =>
                  setVisualState((prev) => ({ ...prev, currentTimeSec: t }))
                }
              />
            )}

            {/* Floating Synchronised Angular Distance vs Elapsed Time HUD */}
            <AngularHudOverlay
              trial={trial}
              visualState={visualState}
              onToggleAngleUnit={(unit) =>
                setVisualState((prev) => ({ ...prev, angleUnit: unit }))
              }
              onToggleOneCycleHighlight={() =>
                setVisualState((prev) => ({
                  ...prev,
                  highlight:
                    prev.highlight.kind === 'one-cycle'
                      ? { kind: 'none' }
                      : {
                          kind: 'one-cycle',
                          annotation: `1 full cycle = ${effectiveModel.period.toFixed(2)}s (360° / 2π rad)`,
                        },
                }))
              }
            />

            {/* Floating Stage-Aware Bottom Control Dock */}
            <BottomControlDock
              trial={trial}
              visualState={visualState}
              hasPrediction={studentPrediction.length > 7}
              onTogglePlay={() =>
                setVisualState((prev) => ({ ...prev, isPlaying: !prev.isPlaying }))
              }
              onReplay={() =>
                setVisualState((prev) => ({ ...prev, currentTimeSec: 0, isPlaying: true }))
              }
              onSeekTime={(t) =>
                setVisualState((prev) => ({ ...prev, currentTimeSec: t }))
              }
              onSetUnspoolProgress={(p) =>
                setVisualState((prev) => ({ ...prev, unspoolProgress: p }))
              }
              onAnimateUnspool={() => runUnspoolAnimation(1, 2200, true)}
              onSetSpeed={(speed) =>
                setVisualState((prev) => ({
                  ...prev,
                  playbackSpeed: speed,
                  highlight:
                    speed !== 1 && prev.layers.showBaselineGhostOverlay
                      ? {
                          kind: 'period-comparison',
                          annotation: `${speed}× angular speed B → period T is ${(1 / speed).toFixed(2)}× original`,
                        }
                      : prev.highlight,
                }))
              }
              onToggleLayer={(layer) =>
                setVisualState((prev) => ({
                  ...prev,
                  layers: { ...prev.layers, [layer]: !prev.layers[layer] },
                }))
              }
              onSetSimOverrides={(overrides) =>
                setVisualState((prev) => ({
                  ...prev,
                  simOverrides: { ...prev.simOverrides, ...overrides },
                }))
              }
              onSetPerspective={(perspective) =>
                setVisualState((prev) => ({ ...prev, perspective }))
              }
              onSelectTrial={(presetId: DemoTrialPresetId) => {
                setTrial(DEMO_TRIALS[presetId]);
                setVisualState((prev) => ({ ...prev, currentTimeSec: 0 }));
              }}
              onResetParams={() =>
                setVisualState((prev) => ({
                  ...prev,
                  playbackSpeed: 1,
                  simOverrides: { amplitudeScale: 1, verticalShiftOffset: 0, phaseOffsetRad: 0 },
                  highlight: { kind: 'none' },
                }))
              }
            />
          </>
        )}

        {/* Active Gemini Challenge Banner (if triggered via present_challenge) */}
        {activeChallenge && (
          <div className="absolute bottom-20 left-4 z-30 max-w-sm studio-glass rounded-2xl p-3.5 border border-cyan-400/45 shadow-2xl">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-cyan-300">
                <Sparkles className="w-3.5 h-3.5" />
                {activeChallenge.title}
              </div>
              <button
                onClick={() => setActiveChallenge(null)}
                className="text-slate-400 hover:text-slate-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-slate-200 leading-relaxed">
              {activeChallenge.prompt}
            </p>
          </div>
        )}
      </main>

      {/* Collapsible Simulate AI Tool Call Drawer */}
      <AiToolSimulatorDrawer
        open={aiDrawerOpen}
        api={appControlApi}
        onClose={() => setAiDrawerOpen(false)}
      />
    </div>
  );
};

export default App;

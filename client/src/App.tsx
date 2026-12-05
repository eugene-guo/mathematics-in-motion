import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import type {
  AppContextSnapshot,
  AppControlAPI,
  CapturedTrial,
  ConceptObjectiveId,
  LearningStage,
  ObjectiveAssessment,
  PerspectiveMode,
  StudentPredictionPoint,
  TutorToolCall,
  VisualState,
} from '../../shared/contracts';
import {
  classifyPredictionShape,
  DEMO_TRIALS,
  type DemoTrialPresetId,
  getEffectiveModel,
} from './data/demoTrials';
import {
  CONCEPT_OBJECTIVES,
  createInitialAssessments,
  getVisualStateForStage,
  STAGES,
} from './state/stagePresets';
import { TopStageNav, type ExperimentModuleId } from './components/TopStageNav';
import { PredictCanvas } from './components/PredictCanvas';
import { CaptureStage2 } from './components/CaptureStage2';
import { MotionStage2D, type VisualThemeMode } from './components/MotionStage2D';
import { HelixStage3D } from './components/HelixStage3D';
import { AngularHudOverlay } from './components/AngularHudOverlay';
import { BottomControlDock } from './components/BottomControlDock';
import { ReflectView } from './components/ReflectView';
import { TutorDock } from './components/TutorDock';
import { RecordedCoachDock } from './components/RecordedCoachDock';
import { RECORDED_COACH } from './copyMode';
import { FlightModule, BounceModule, SoundModule } from './modules';
import type { GeminiLiveAudioClient } from './ai/liveAudioClient';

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

const VALID_STAGES = new Set<LearningStage>(STAGES.map((s) => s.id));
const STAGE_ORDER: LearningStage[] = STAGES.map((s) => s.id);
const VALID_PERSPECTIVES = new Set<PerspectiveMode>(['2d-front', '2d-edge', '3d-helix']);
const VALID_OBJECTIVES = new Set<ConceptObjectiveId>(CONCEPT_OBJECTIVES.map((o) => o.id));
const VALID_LAYERS = new Set<keyof VisualState['layers']>([
  'showTrajectory',
  'showVerticalProjection',
  'showStrobeDots',
  'showVelocityVector',
  'showSineCurve',
  'showFittedModel',
  'showStudentPrediction',
  'showAngularGauge',
  'showSlopeProbe',
  'showBaselineGhostOverlay',
]);

// '' for the full version; '/builds/mathematics-in-motion/app' for the keyless copy.
const ROUTE_BASE = import.meta.env.BASE_URL.replace(/\/$/, '');

function stripRouteBase(pathname: string): string {
  if (ROUTE_BASE && pathname.startsWith(ROUTE_BASE)) {
    return pathname.slice(ROUTE_BASE.length) || '/';
  }
  return pathname;
}

function parseRoute(pathname: string): { module: ExperimentModuleId; stage: LearningStage } {
  const segments = stripRouteBase(pathname)
    .toLowerCase()
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0 || segments[0] === 'rotation') {
    const sub = segments[1];
    if (!sub) return { module: 'rotation', stage: 'predict' };
    const asNum = Number(sub);
    if (Number.isInteger(asNum) && asNum >= 1 && asNum <= STAGE_ORDER.length) {
      return { module: 'rotation', stage: STAGE_ORDER[asNum - 1] };
    }
    if (VALID_STAGES.has(sub as LearningStage)) {
      return { module: 'rotation', stage: sub as LearningStage };
    }
    return { module: 'rotation', stage: 'predict' };
  }

  if (segments[0] === 'flight' || segments[0] === 'bounce' || segments[0] === 'sound') {
    return { module: segments[0], stage: 'predict' };
  }

  return { module: 'rotation', stage: 'predict' };
}

function buildRoutePath(module: ExperimentModuleId, stage: LearningStage): string {
  if (module === 'rotation') {
    const idx = STAGE_ORDER.indexOf(stage);
    return `${ROUTE_BASE}/rotation/${idx >= 0 ? idx + 1 : 1}`;
  }
  return `${ROUTE_BASE}/${module}`;
}

export const App: React.FC = () => {
  const initialRoute = useMemo(
    () =>
      parseRoute(typeof window !== 'undefined' ? window.location.pathname : '/rotation/1'),
    []
  );
  const [activeModule, setActiveModule] = useState<ExperimentModuleId>(initialRoute.module);
  const [visualThemeMode, setVisualThemeMode] = useState<VisualThemeMode>('ferris');
  const [trial, setTrial] = useState<CapturedTrial>(DEMO_TRIALS.standard);
  const [visualState, setVisualState] = useState<VisualState>(() =>
    getVisualStateForStage(initialRoute.stage)
  );
  const hasSyncedInitialRouteRef = useRef(false);
  const handlingPopStateRef = useRef(false);

  // Sync URL pathname with activeModule + visualState.stage (replaceState on initial load, pushState on navigation)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const targetPath = buildRoutePath(activeModule, visualState.stage);
    if (!hasSyncedInitialRouteRef.current) {
      hasSyncedInitialRouteRef.current = true;
      if (window.location.pathname !== targetPath) {
        window.history.replaceState(null, '', targetPath);
      }
      return;
    }
    if (handlingPopStateRef.current) {
      handlingPopStateRef.current = false;
      return;
    }
    if (window.location.pathname !== targetPath) {
      window.history.pushState(null, '', targetPath);
    }
  }, [activeModule, visualState.stage]);

  // Listen to browser Back/Forward navigation
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onPopState = () => {
      const next = parseRoute(window.location.pathname);
      handlingPopStateRef.current = true;
      setActiveModule(next.module);
      setVisualState((prev) =>
        prev.stage === next.stage ? prev : getVisualStateForStage(next.stage, prev)
      );
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);
  const [studentPrediction, setStudentPrediction] = useState<StudentPredictionPoint[]>([]);
  const [assessments, setAssessments] = useState<Record<ConceptObjectiveId, ObjectiveAssessment>>(
    createInitialAssessments
  );
  const [recentEvents, setRecentEvents] = useState<string[]>([
    'Loaded Standard Spin demo trial (10 cm, T = 2.0 s)',
  ]);
  const [tutorOpen, setTutorOpen] = useState(true);
  const [pendingPrompt, setPendingPrompt] = useState<string | null>(null);
  const [activeChallenge, setActiveChallenge] = useState<ActiveChallenge | null>(null);
  const [toolToast, setToolToast] = useState<string | null>(null);

  const liveClientRef = useRef<GeminiLiveAudioClient | null>(null);
  const unspoolAnimRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const pushEvent = useCallback((msg: string) => {
    setRecentEvents((prev) => [msg, ...prev.slice(0, 11)]);
  }, []);

  const showToolToast = useCallback((summary: string) => {
    setToolToast(summary);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToolToast(null);
      toastTimerRef.current = null;
    }, 4500);
  }, []);

  const mergeAssessments = useCallback(
    (updates: Partial<Record<ConceptObjectiveId, ObjectiveAssessment>>) => {
      setAssessments((prev) => {
        const next = { ...prev };
        for (const [k, v] of Object.entries(updates)) {
          const id = k as ConceptObjectiveId;
          if (VALID_OBJECTIVES.has(id) && v) {
            next[id] = v;
          }
        }
        return next;
      });
    },
    []
  );

  // Master 60fps playback clock
  useEffect(() => {
    if (
      activeModule !== 'rotation' ||
      !visualState.isPlaying ||
      visualState.stage === 'predict' ||
      visualState.stage === 'reflect'
    ) {
      return;
    }
    let rafId = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      setVisualState((prev) => {
        if (!prev.isPlaying) return prev;
        const dur = Math.max(0.1, trial.durationSec);
        let nextT = prev.currentTimeSec + dt;
        if (nextT > dur) nextT = nextT % dur;
        return { ...prev, currentTimeSec: nextT };
      });
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [activeModule, visualState.isPlaying, visualState.stage, trial.durationSec]);

  const runUnspoolAnimation = useCallback(
    (targetProgress = 1, durationMs = 2000, startFromZero = true) => {
      if (unspoolAnimRef.current !== null) cancelAnimationFrame(unspoolAnimRef.current);
      const clampedTarget = Math.max(0, Math.min(1, targetProgress));
      const startVal = startFromZero ? 0 : visualState.unspoolProgress;
      const t0 = performance.now();

      const step = (now: number) => {
        const frac = Math.min(1, (now - t0) / Math.max(100, durationMs));
        const eased = 1 - Math.pow(1 - frac, 3);
        const val = startVal + (clampedTarget - startVal) * eased;
        setVisualState((prev) => ({ ...prev, unspoolProgress: val }));
        if (frac < 1) {
          unspoolAnimRef.current = requestAnimationFrame(step);
        } else {
          unspoolAnimRef.current = null;
        }
      };

      unspoolAnimRef.current = requestAnimationFrame(step);
    },
    [visualState.unspoolProgress]
  );

  const handleSelectStage = useCallback(
    (stage: LearningStage) => {
      setToolToast(null);
      setVisualState((prev) => getVisualStateForStage(stage, prev));
      pushEvent(`Switched to Stage: ${stage}`);
      window.setTimeout(() => {
        liveClientRef.current?.sendContextUpdate({
          trigger: 'stage_transition',
          note: `Student moved to Stage: ${stage}`,
        });
      }, 60);
    },
    [pushEvent]
  );

  const latestRef = useRef({
    activeModule,
    trial,
    visualState,
    studentPrediction,
    assessments,
    recentEvents,
  });
  latestRef.current = {
    activeModule,
    trial,
    visualState,
    studentPrediction,
    assessments,
    recentEvents,
  };

  // One-time Camera + Mic permission pre-warm on app load (green LED stays OFF until needed)
  useEffect(() => {
    // The keyless copy asks for the camera or microphone only when a stage needs it.
    if (RECORDED_COACH) return;
    let cancelled = false;
    const prewarmMediaPermissions = async () => {
      try {
        if (!navigator.mediaDevices?.getUserMedia) return;
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        if (!cancelled || stream) {
          stream.getTracks().forEach((t) => t.stop());
        }
      } catch {
        // Gracefully ignore in headless / no-device / denied environments
      }
    };
    void prewarmMediaPermissions();
    return () => {
      cancelled = true;
    };
  }, []);

  // Push immediate context update whenever activeModule OR visualState.stage changes
  useEffect(() => {
    const timer = window.setTimeout(() => {
      liveClientRef.current?.sendContextUpdate({
        trigger: 'stage_transition',
        note: `Student is now on module '${activeModule}', stage '${visualState.stage}'. Stay strictly on this tab and stage.`,
      });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [activeModule, visualState.stage]);

  const appControlApi = useMemo<AppControlAPI>(
    () => ({
      executeToolCall(call: TutorToolCall) {
        if (!call || typeof call !== 'object' || !('name' in call)) {
          return { ok: false, summary: 'Invalid tool call payload.' };
        }
        const currentStage = latestRef.current.visualState.stage;

        // Hard client-side guardrail: never allow spoiler visual tools in Stage 1 (predict) or Stage 2 (capture)
        if (
          (currentStage === 'predict' || currentStage === 'capture') &&
          (call.name === 'set_playback_speed' ||
            call.name === 'animate_graph_construction' ||
            call.name === 'set_math_parameters' ||
            call.name === 'set_camera_perspective')
        ) {
          return {
            ok: false,
            summary: `Student is still in ${currentStage} — stay conversational here without spoiling the graph.`,
          };
        }

        switch (call.name) {
          case 'set_stage': {
            if (!VALID_STAGES.has(call.args?.stage)) {
              return { ok: false, summary: `Unknown stage '${String(call.args?.stage)}'.` };
            }
            const curIdx = STAGE_ORDER.indexOf(currentStage);
            const targetIdx = STAGE_ORDER.indexOf(call.args.stage);
            if (
              currentStage === 'predict' ||
              currentStage === 'capture' ||
              targetIdx - curIdx > 1
            ) {
              return {
                ok: false,
                summary: `STAY on the student's current stage (${currentStage}) — do NOT jump tabs or reveal later stages! Keep conversing back-and-forth right here.`,
              };
            }
            setToolToast(null);
            setActiveModule('rotation');
            setVisualState((prev) => getVisualStateForStage(call.args.stage, prev));
            pushEvent(`AI → set_stage(${call.args.stage})`);
            return { ok: true, summary: `Moved to stage '${call.args.stage}'.` };
          }
          case 'control_playback': {
            const { action, seekTimeSec } = call.args ?? {};
            if (action !== 'play' && action !== 'pause' && action !== 'replay') {
              return { ok: false, summary: `Invalid playback action '${String(action)}'.` };
            }
            setVisualState((prev) => ({
              ...prev,
              isPlaying: action === 'pause' ? false : true,
              currentTimeSec:
                action === 'replay'
                  ? 0
                  : typeof seekTimeSec === 'number' && Number.isFinite(seekTimeSec)
                    ? Math.max(0, Math.min(latestRef.current.trial.durationSec, seekTimeSec))
                    : prev.currentTimeSec,
            }));
            pushEvent(`AI → control_playback(${action})`);
            return { ok: true, summary: `Playback ${action}.` };
          }
          case 'set_playback_speed': {
            const { speed, showBaselineGhost } = call.args ?? {};
            if (typeof speed !== 'number' || !Number.isFinite(speed) || speed <= 0 || speed > 5) {
              return { ok: false, summary: `Invalid speed '${String(speed)}'.` };
            }
            setVisualState((prev) => {
              const isEarlyStage =
                prev.stage === 'capture' || prev.stage === 'project' || prev.stage === 'cluster';
              const nextStage =
                prev.stage === 'predict' || prev.stage === 'reflect' ? 'experiment' : prev.stage;
              const revealCurve = !isEarlyStage || Boolean(showBaselineGhost);
              return {
                ...prev,
                stage: nextStage,
                playbackSpeed: speed,
                unspoolProgress: revealCurve ? 1 : prev.unspoolProgress,
                layers: {
                  ...prev.layers,
                  showSineCurve: revealCurve ? true : prev.layers.showSineCurve,
                  showFittedModel: revealCurve ? true : prev.layers.showFittedModel,
                  showBaselineGhostOverlay:
                    typeof showBaselineGhost === 'boolean'
                      ? showBaselineGhost
                      : prev.layers.showBaselineGhostOverlay,
                },
              };
            });
            pushEvent(`AI → set_playback_speed(${speed}×, ghost=${Boolean(showBaselineGhost)})`);
            return {
              ok: true,
              summary: `Speed set to ${speed}× (ghost=${Boolean(showBaselineGhost)}).`,
            };
          }
          case 'toggle_visual_layer': {
            const { layer, visible } = call.args ?? {};
            if (!VALID_LAYERS.has(layer)) {
              return { ok: false, summary: `Unknown layer '${String(layer)}'.` };
            }
            setVisualState((prev) => ({
              ...prev,
              layers: { ...prev.layers, [layer]: Boolean(visible) },
            }));
            pushEvent(`AI → toggle_visual_layer(${layer}=${Boolean(visible)})`);
            return { ok: true, summary: `Layer '${layer}' set to ${Boolean(visible)}.` };
          }
          case 'animate_graph_construction': {
            const targetProgress =
              typeof call.args?.targetProgress === 'number' &&
              Number.isFinite(call.args.targetProgress)
                ? Math.max(0, Math.min(1, call.args.targetProgress))
                : 1;
            const durationMs =
              typeof call.args?.durationMs === 'number' && call.args.durationMs > 50
                ? call.args.durationMs
                : 2000;
            setActiveModule('rotation');
            setVisualState((prev) => ({
              ...getVisualStateForStage('construct', prev),
              unspoolProgress: 0,
            }));
            runUnspoolAnimation(targetProgress, durationMs, true);
            pushEvent(`AI → animate_graph_construction(${Math.round(targetProgress * 100)}%)`);
            return {
              ok: true,
              summary: `Animating dots onto time axis (${Math.round(targetProgress * 100)}%).`,
            };
          }
          case 'highlight_feature': {
            if (!call.args?.kind) {
              return { ok: false, summary: 'Missing highlight kind.' };
            }
            setVisualState((prev) => ({
              ...prev,
              highlight: call.args,
            }));
            pushEvent(`AI → highlight_feature(${call.args.kind})`);
            return { ok: true, summary: `Highlighted '${call.args.kind}'.` };
          }
          case 'set_math_parameters': {
            const { amplitudeScale, verticalShiftOffset, phaseOffsetRad, showBaselineGhost } =
              call.args ?? {};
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
                amplitudeScale:
                  typeof amplitudeScale === 'number' &&
                  Number.isFinite(amplitudeScale) &&
                  amplitudeScale > 0.1
                    ? Math.min(3, amplitudeScale)
                    : prev.simOverrides.amplitudeScale,
                verticalShiftOffset:
                  typeof verticalShiftOffset === 'number' && Number.isFinite(verticalShiftOffset)
                    ? verticalShiftOffset
                    : prev.simOverrides.verticalShiftOffset,
                phaseOffsetRad:
                  typeof phaseOffsetRad === 'number' && Number.isFinite(phaseOffsetRad)
                    ? phaseOffsetRad
                    : prev.simOverrides.phaseOffsetRad,
              },
            }));
            pushEvent(
              `AI → set_math_parameters(A=${amplitudeScale ?? '—'}, C=${verticalShiftOffset ?? '—'})`
            );
            return { ok: true, summary: `Updated math parameters.` };
          }
          case 'set_angle_unit': {
            if (call.args?.unit !== 'deg' && call.args?.unit !== 'rad') {
              return { ok: false, summary: `Invalid angle unit '${String(call.args?.unit)}'.` };
            }
            setVisualState((prev) => ({ ...prev, angleUnit: call.args.unit }));
            pushEvent(`AI → set_angle_unit(${call.args.unit})`);
            return { ok: true, summary: `Angle unit set to ${call.args.unit}.` };
          }
          case 'set_camera_perspective': {
            if (!VALID_PERSPECTIVES.has(call.args?.perspective)) {
              return {
                ok: false,
                summary: `Unknown perspective '${String(call.args?.perspective)}'.`,
              };
            }
            setActiveModule('rotation');
            setVisualState((prev) => ({
              ...prev,
              stage: prev.stage === 'predict' || prev.stage === 'reflect' ? 'experiment' : prev.stage,
              perspective: call.args.perspective,
            }));
            pushEvent(`AI → set_camera_perspective(${call.args.perspective})`);
            return { ok: true, summary: `Perspective switched to ${call.args.perspective}.` };
          }
          case 'load_demo_trial': {
            const presetId = call.args?.presetId as DemoTrialPresetId;
            const nextTrial = DEMO_TRIALS[presetId];
            if (!nextTrial) {
              return { ok: false, summary: `Unknown demo preset '${String(presetId)}'.` };
            }
            setTrial(nextTrial);
            setVisualState((prev) => ({ ...prev, currentTimeSec: 0 }));
            pushEvent(`AI → load_demo_trial(${presetId})`);
            return { ok: true, summary: `Loaded demo trial '${nextTrial.label}'.` };
          }
          case 'record_assessment_signal': {
            const { objectiveId, signal, evidenceSummary, misconception } = call.args ?? {};
            if (!VALID_OBJECTIVES.has(objectiveId)) {
              return { ok: false, summary: `Unknown objectiveId '${String(objectiveId)}'.` };
            }
            setAssessments((prev) => ({
              ...prev,
              [objectiveId]: {
                objectiveId,
                signal,
                evidenceSummary: evidenceSummary ?? '',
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
            if (!call.args?.title || !call.args?.prompt) {
              return { ok: false, summary: 'Challenge requires title and prompt.' };
            }
            setActiveChallenge(call.args);
            pushEvent(`AI → present_challenge(${call.args.title})`);
            return { ok: true, summary: `Presented challenge '${call.args.title}'.` };
          }
          default:
            return { ok: false, summary: 'Unsupported tool call.' };
        }
      },

      getContextSnapshot(): AppContextSnapshot {
        const {
          activeModule: mod,
          trial: tr,
          visualState: vs,
          studentPrediction: pred,
          assessments: assess,
          recentEvents: evs,
        } = latestRef.current;
        const eff = getEffectiveModel(tr, vs);
        const predClass = classifyPredictionShape(pred);

        return {
          experimentModule: mod,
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

  useEffect(() => {
    window.__MATH_IN_MOTION_API__ = appControlApi;
    return () => {
      delete window.__MATH_IN_MOTION_API__;
    };
  }, [appControlApi]);

  const effectiveModel = getEffectiveModel(trial, visualState);
  const masteredCount = Object.values(assessments).filter(
    (a) => a.signal === 'demonstrated' || a.signal === 'developing'
  ).length;

  return (
    <div className="h-screen w-screen flex flex-col bg-[#F7F3EA] text-[#181613] overflow-hidden select-none">
      {/* Whisper-thin Editorial Header (56px) */}
      <TopStageNav
        activeModule={activeModule}
        onSelectModule={setActiveModule}
        currentStage={visualState.stage}
        dataSource={effectiveModel.dataSource}
        tutorOpen={tutorOpen}
        onSelectStage={handleSelectStage}
        onToggleTutor={() => setTutorOpen((o) => !o)}
      />

      {/* Main Flex Row: Canvas Stage (flex-1) + Co-Present Gemini Companion Sidebar (zero overlap!) */}
      <div className="flex-1 min-h-0 w-full flex overflow-hidden">
      <main className="relative flex-1 min-w-0 h-full overflow-hidden">
        {activeModule === 'bounce' ? (
          <div className="h-full w-full overflow-y-auto atelier-paper">
            <BounceModule />
          </div>
        ) : activeModule === 'sound' ? (
          <div className="h-full w-full overflow-y-auto atelier-paper">
            <SoundModule />
          </div>
        ) : activeModule === 'flight' ? (
          <div className="h-full w-full overflow-y-auto atelier-paper">
            <FlightModule />
          </div>
        ) : visualState.stage === 'predict' ? (
          <PredictCanvas
            points={studentPrediction}
            onChangePoints={setStudentPrediction}
            onContinue={(keyframeJpeg) => {
              if (keyframeJpeg) {
                liveClientRef.current?.sendContextUpdate({
                  trigger: 'prediction_submitted',
                  keyframeJpegBase64: keyframeJpeg,
                  note: `Student submitted Stage 1 prediction (${classifyPredictionShape(studentPrediction).label}).`,
                });
              }
              handleSelectStage('capture');
            }}
          />
        ) : visualState.stage === 'capture' ? (
          <CaptureStage2
            trial={trial}
            visualState={visualState}
            visualThemeMode={visualThemeMode}
            studentPrediction={studentPrediction}
            onSeekTime={(t) =>
              setVisualState((prev) => ({ ...prev, currentTimeSec: t }))
            }
            onSelectDemoPreset={(presetId) => {
              setTrial(DEMO_TRIALS[presetId]);
              setVisualState((prev) => ({ ...prev, currentTimeSec: 0 }));
              pushEvent(`Loaded demo trial: ${presetId}`);
            }}
            onTrialCaptured={(captured) => {
              const isFastSpin = captured.fittedModel.period < 1.2;
              setTrial(captured);
              setVisualState((prev) => ({
                ...prev,
                currentTimeSec: 0,
                playbackSpeed: isFastSpin ? 0.5 : 1,
                simOverrides: { amplitudeScale: 1, verticalShiftOffset: 0, phaseOffsetRad: 0 },
              }));
              pushEvent(
                `Captured live webcam spin (T = ${captured.fittedModel.period.toFixed(2)}s${isFastSpin ? ', 0.5× study speed' : ''})`
              );
              liveClientRef.current?.sendContextUpdate({
                trigger: 'capture_completed',
                note: `Student completed live webcam capture: A=${captured.fittedModel.amplitude.toFixed(1)}cm, T=${captured.fittedModel.period.toFixed(2)}s`,
              });
            }}
            onAdvanceToProject={() => handleSelectStage('project')}
          />
        ) : visualState.stage === 'reflect' ? (
          <ReflectView
            trial={trial}
            visualState={visualState}
            studentPrediction={studentPrediction}
            assessments={assessments}
            onJumpToStage={handleSelectStage}
            onOpenTutor={() => setTutorOpen(true)}
            onAskReflectionPrompt={(prompt) => {
              setPendingPrompt(prompt);
              setTutorOpen(true);
            }}
          />
        ) : (
          <>
            {visualState.perspective === '3d-helix' ? (
              <HelixStage3D
                trial={trial}
                visualState={visualState}
                visualThemeMode={visualThemeMode}
              />
            ) : (
              <MotionStage2D
                trial={trial}
                visualState={visualState}
                visualThemeMode={visualThemeMode}
                studentPrediction={studentPrediction}
                onSeekTime={(t) =>
                  setVisualState((prev) => ({ ...prev, currentTimeSec: t }))
                }
              />
            )}

            <AngularHudOverlay
              trial={trial}
              visualState={visualState}
              tutorOpen={tutorOpen}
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

            <BottomControlDock
              trial={trial}
              visualState={visualState}
              visualThemeMode={visualThemeMode}
              tutorOpen={tutorOpen}
              hasPrediction={studentPrediction.length > 7}
              onSetVisualThemeMode={setVisualThemeMode}
              onTogglePlay={() =>
                setVisualState((prev) => ({ ...prev, isPlaying: !prev.isPlaying }))
              }
              onReplay={() =>
                setVisualState((prev) => ({ ...prev, currentTimeSec: 0, isPlaying: true }))
              }
              onSeekTime={(t) =>
                setVisualState((prev) => ({ ...prev, currentTimeSec: t }))
              }
              onJumpAndPause={(t) =>
                setVisualState((prev) => ({ ...prev, currentTimeSec: t, isPlaying: false }))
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

        {/* Whisper-Minimal Tool Action Status Line (top-left below callout) */}
        {toolToast && (
          <div className="absolute top-[118px] left-7 z-30 border-l-2 border-[#0D8A65] pl-2.5 pr-2 py-1 bg-[#F7F3EA]/95 font-mono text-[11.5px] font-medium text-[#0D8A65]">
            {toolToast}
          </div>
        )}

        {/* Editorial Challenge Margin Note */}
        {activeChallenge && (
          <div className="absolute top-[152px] left-6 z-30 max-w-sm bg-[#FBF9F4]/95 border-l-2 border-[#E63B2E] pl-3.5 pr-3 py-2.5 shadow-[0_2px_10px_rgba(24,22,19,0.08)]">
            <div className="flex items-start justify-between gap-2">
              <div className="font-mono text-[10.5px] uppercase tracking-[0.12em] font-semibold text-[#E63B2E]">
                {activeChallenge.title}
              </div>
              <button
                onClick={() => setActiveChallenge(null)}
                className="text-[#6E685F] hover:text-[#181613] cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <p className="mt-1 text-[12px] text-[#181613] leading-relaxed">
              {activeChallenge.prompt}
            </p>
          </div>
        )}
      </main>

      {/* Always-Open Co-Present Gemini Companion Sidebar (Flex Sibling — Zero Overlap!) */}
      {RECORDED_COACH ? (
        <RecordedCoachDock
          open={tutorOpen}
          currentStage={visualState.stage}
          activeModule={activeModule}
          onToggleOpen={() => setTutorOpen((o) => !o)}
          api={appControlApi}
          onToolToast={showToolToast}
        />
      ) : (
        <TutorDock
          open={tutorOpen}
          currentStage={visualState.stage}
          onToggleOpen={() => setTutorOpen((o) => !o)}
          api={appControlApi}
          liveClientRef={liveClientRef}
          masteredCount={masteredCount}
          totalObjectives={CONCEPT_OBJECTIVES.length}
          pendingPrompt={pendingPrompt}
          onConsumePendingPrompt={() => setPendingPrompt(null)}
          onMergeAssessments={mergeAssessments}
          onToolToast={showToolToast}
        />
      )}
      </div>
    </div>
  );
};

export default App;

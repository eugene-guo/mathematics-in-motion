import type {
  AppContextSnapshot,
  AppControlAPI,
  ConceptObjectiveId,
  ObjectiveAssessment,
  TutorToolCall,
  VisualState,
} from '../../../shared/contracts.js';
import { GeminiLiveAudioClient } from './liveAudioClient.js';

function createInitialAssessments(): Record<ConceptObjectiveId, ObjectiveAssessment> {
  const now = new Date().toISOString();
  const ids: ConceptObjectiveId[] = [
    'vertical_projection',
    'dot_clustering',
    'sine_curve_shape',
    'amplitude_A',
    'vertical_translation_C',
    'angular_speed_vs_period',
    'inverse_B_T_relationship',
  ];
  return Object.fromEntries(
    ids.map((objectiveId) => [
      objectiveId,
      {
        objectiveId,
        signal: 'not_observed',
        evidenceSummary: '',
        detectedMisconceptions: [],
        updatedAtIso: now,
      },
    ]),
  ) as unknown as Record<ConceptObjectiveId, ObjectiveAssessment>;
}

const visualState: VisualState = {
  stage: 'experiment',
  isPlaying: true,
  currentTimeSec: 1.2,
  playbackSpeed: 1,
  unspoolProgress: 1,
  layers: {
    showTrajectory: true,
    showVerticalProjection: true,
    showStrobeDots: true,
    showVelocityVector: false,
    showSineCurve: true,
    showFittedModel: true,
    showStudentPrediction: false,
    showAngularGauge: true,
    showSlopeProbe: false,
    showBaselineGhostOverlay: false,
  },
  simOverrides: {
    amplitudeScale: 1,
    verticalShiftOffset: 0,
    phaseOffsetRad: 0,
  },
  angleUnit: 'rad',
  perspective: '2d-front',
  highlight: { kind: 'none' },
};

const snapshotState: AppContextSnapshot = {
  experimentModule: 'rotation',
  stage: 'experiment',
  visualState,
  activeTrialSummary: {
    id: 'demo-standard',
    label: 'Standard Circular Spin',
    source: 'measured',
    durationSec: 6.0,
    amplitude: 1.0,
    angularSpeedRadPerSec: Math.PI,
    periodSec: 2.0,
    verticalShift: 0,
    effectiveAngularSpeed: Math.PI,
    effectivePeriodSec: 2.0,
    rSquared: 0.996,
  },
  hasStudentPrediction: true,
  studentPredictionShapeSummary: 'triangular zigzag sketch',
  assessments: createInitialAssessments(),
  recentEvents: ['loaded demo-standard', 'entered stage experiment'],
};

const statePre = document.getElementById('state-json') as HTMLPreElement;
const logDiv = document.getElementById('log') as HTMLDivElement;
const statusSpan = document.getElementById('status') as HTMLSpanElement;
const micMeter = document.getElementById('mic-meter') as HTMLProgressElement;
const textInput = document.getElementById('prompt-input') as HTMLInputElement;

function appendLog(kind: string, message: string): void {
  const line = document.createElement('div');
  line.className = `log-entry log-${kind}`;
  line.textContent = `[${new Date().toLocaleTimeString()}] [${kind}] ${message}`;
  logDiv.prepend(line);
}

function renderState(): void {
  statePre.textContent = JSON.stringify(snapshotState, null, 2);
}

const mockAppControl: AppControlAPI = {
  executeToolCall(call: TutorToolCall) {
    let summary = '';
    switch (call.name) {
      case 'set_stage':
        snapshotState.stage = call.args.stage;
        visualState.stage = call.args.stage;
        summary = `Stage set to ${call.args.stage}`;
        break;
      case 'control_playback':
        visualState.isPlaying = call.args.action !== 'pause';
        if (call.args.action === 'replay') visualState.currentTimeSec = 0;
        if (call.args.seekTimeSec !== undefined) visualState.currentTimeSec = call.args.seekTimeSec;
        summary = `Playback ${call.args.action}`;
        break;
      case 'set_playback_speed':
        visualState.playbackSpeed = call.args.speed;
        if (call.args.showBaselineGhost !== undefined) {
          visualState.layers.showBaselineGhostOverlay = call.args.showBaselineGhost;
        }
        if (snapshotState.activeTrialSummary) {
          snapshotState.activeTrialSummary.effectiveAngularSpeed =
            snapshotState.activeTrialSummary.angularSpeedRadPerSec * call.args.speed;
          snapshotState.activeTrialSummary.effectivePeriodSec =
            snapshotState.activeTrialSummary.periodSec / call.args.speed;
        }
        summary = `Speed=${call.args.speed}x (ghost=${visualState.layers.showBaselineGhostOverlay})`;
        break;
      case 'toggle_visual_layer':
        visualState.layers[call.args.layer] = call.args.visible;
        summary = `Layer ${call.args.layer}=${call.args.visible}`;
        break;
      case 'animate_graph_construction':
        visualState.unspoolProgress = call.args.targetProgress;
        summary = `Unspool progress -> ${call.args.targetProgress}`;
        break;
      case 'highlight_feature':
        visualState.highlight = call.args;
        summary = `Highlight ${call.args.kind}`;
        break;
      case 'set_math_parameters':
        if (call.args.amplitudeScale !== undefined) visualState.simOverrides.amplitudeScale = call.args.amplitudeScale;
        if (call.args.verticalShiftOffset !== undefined) visualState.simOverrides.verticalShiftOffset = call.args.verticalShiftOffset;
        if (call.args.phaseOffsetRad !== undefined) visualState.simOverrides.phaseOffsetRad = call.args.phaseOffsetRad;
        if (call.args.showBaselineGhost !== undefined) {
          visualState.layers.showBaselineGhostOverlay = call.args.showBaselineGhost;
        }
        summary = `Params updated: ${JSON.stringify(visualState.simOverrides)}`;
        break;
      case 'set_angle_unit':
        visualState.angleUnit = call.args.unit;
        summary = `Angle unit=${call.args.unit}`;
        break;
      case 'set_camera_perspective':
        visualState.perspective = call.args.perspective;
        summary = `Perspective=${call.args.perspective}`;
        break;
      case 'load_demo_trial':
        summary = `Loaded demo preset ${call.args.presetId}`;
        break;
      case 'record_assessment_signal':
        snapshotState.assessments[call.args.objectiveId] = {
          objectiveId: call.args.objectiveId,
          signal: call.args.signal,
          evidenceSummary: call.args.evidenceSummary,
          detectedMisconceptions: call.args.misconception ? [call.args.misconception] : [],
          updatedAtIso: new Date().toISOString(),
        };
        summary = `Recorded ${call.args.objectiveId}=${call.args.signal}`;
        break;
      case 'present_challenge':
        summary = `Challenge: ${call.args.title}`;
        break;
    }

    snapshotState.recentEvents.push(summary);
    if (snapshotState.recentEvents.length > 10) snapshotState.recentEvents.shift();
    renderState();
    return { ok: true, summary, newStateSnapshot: visualState };
  },
  getContextSnapshot() {
    return snapshotState;
  },
};

const client = new GeminiLiveAudioClient({
  appControl: mockAppControl,
  transport: 'ephemeral',
  callbacks: {
    onStateChange: (s) => {
      statusSpan.textContent = s;
      appendLog('state', s);
    },
    onInputTranscript: (t, interim) => appendLog(interim ? 'student-interim' : 'student', t),
    onOutputTranscript: (t) => appendLog('tutor-voice', t),
    onToolExecuted: (call, res) => appendLog('tool', `${call.name}(${JSON.stringify(call.args)}) -> ${res.summary}`),
    onMicLevel: (rms) => {
      micMeter.value = Math.min(1, rms * 8);
    },
    onInterrupted: () => appendLog('barge-in', 'Playback flushed on student interruption'),
    onError: (err) => appendLog('error', err.message),
  },
});

document.getElementById('btn-connect')?.addEventListener('click', async () => {
  try {
    await client.connect();
    await client.startMicrophone();
  } catch (err) {
    appendLog('error', err instanceof Error ? err.message : String(err));
  }
});

document.getElementById('btn-disconnect')?.addEventListener('click', async () => {
  await client.disconnect();
});

document.getElementById('btn-send-text')?.addEventListener('click', async () => {
  const msg = textInput.value.trim();
  if (!msg) return;
  appendLog('student', msg);
  const res = await client.sendTextTurn(msg);
  appendLog('tutor', `[${res.provider}, ${res.latencyMs}ms] ${res.reply}`);
});

document.getElementById('btn-assess')?.addEventListener('click', async () => {
  const msg = textInput.value.trim();
  if (!msg) return;
  const res = await client.assessUtterance(msg);
  appendLog(
    'assess',
    `[${res.provider}, ${res.latencyMs}ms] nextAction=${res.decision.nextAction} stage=${res.decision.recommendedStage} | Q: ${res.decision.guidingQuestion}`,
  );
  for (const [objId, assessment] of Object.entries(res.updatedAssessments)) {
    if (assessment) {
      snapshotState.assessments[objId as ConceptObjectiveId] = assessment;
    }
  }
  renderState();
});

renderState();

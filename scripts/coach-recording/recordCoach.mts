/**
 * One-time recorder for the keyless copy of Mathematics in Motion.
 *
 * Runs the real Gemini Live coach with the hackathon build's own settings
 * (system instruction, 12 tools, voice, context format, tool replies) against
 * each stage's three starter questions, and saves Gemini's audio, transcript
 * and tool calls so the copy can replay them with no key and no model.
 *
 * Reads the key only through the build's own server/src/env.ts (repo .env).
 * Never prints the key.
 *
 *   tsx recordCoach.mts --dry                 print what would be sent
 *   tsx recordCoach.mts --only cluster-1 --takes 1
 *   tsx recordCoach.mts --takes 2 --concurrency 3
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { GoogleGenAI, type LiveServerMessage, type Session } from '@google/genai';

// The build whose settings are recorded: this repo, unless MIM_REPO points elsewhere.
const REPO =
  process.env.MIM_REPO || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = process.env.MIM_OUT || path.resolve('out');
const argv = process.argv.slice(2);
const has = (n: string) => argv.includes(n);
const opt = (n: string, d: string) => {
  const i = argv.indexOf(n);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};
const DRY = has('--dry');
const TAKES = Math.max(1, Number(opt('--takes', '2')));
const CONCURRENCY = Math.max(1, Number(opt('--concurrency', '3')));
const ONLY = opt('--only', '');
const VOICE = 'Aoede'; // the build's default voice

const imp = (rel: string) => import(pathToFileURL(path.join(REPO, rel)).href);
const { getServerConfig } = await imp('server/src/env.ts');
const { buildLiveConnectConfig } = await imp('server/src/liveTransport.ts');
const { getVisualStateForStage, createInitialAssessments } = await imp(
  'client/src/state/stagePresets.ts',
);
const { DEMO_TRIALS, getEffectiveModel } = await imp('client/src/data/demoTrials.ts');

// Copied verbatim from client/src/components/TutorDock.tsx (STAGE_STARTERS prompts).
const STARTERS: Record<string, string[]> = {
  predict: [
    'I think height h rises in a sharp zigzag',
    'I think it curves smoothly at the top',
    'What happens to vertical speed at the peak?',
  ],
  capture: [
    'How does the tracker fit a circle?',
    'What stays constant while spinning?',
    'Switch to the Large A demo spin',
  ],
  project: [
    'Why does circular motion become 1D up-and-down?',
    'Where is the capsule moving fastest vertically?',
    'Show me the 2D Edge view',
  ],
  cluster: [
    'Why do dots cluster at the top?',
    'Why are dots spread out in the middle?',
    'Highlight extrema clustering',
  ],
  construct: [
    'Why is the real graph curved instead of zigzag?',
    'Replay the graph-building animation',
    'Why do dots cluster at the top?',
  ],
  explain: [
    'Why is the slope zero at the peak?',
    'Where is the wave steepest?',
    'How does dot spacing prove the slope?',
  ],
  experiment: [
    'Why does the period halve when B doubles?',
    'Show me in 3D!',
    'What does changing hub height D do?',
  ],
  reflect: [
    'Explain why T = 2π / |B|',
    'How do A, B, and D map to the Ferris wheel?',
    'Check my conceptual mastery',
  ],
};
const ORDER = ['predict', 'capture', 'project', 'cluster', 'construct', 'explain', 'experiment', 'reflect'];

const VALID_LAYERS = new Set([
  'showTrajectory', 'showVerticalProjection', 'showStrobeDots', 'showVelocityVector', 'showSineCurve',
  'showFittedModel', 'showStudentPrediction', 'showAngularGauge', 'showSlopeProbe', 'showBaselineGhostOverlay',
]);
const VALID_PERSPECTIVES = new Set(['2d-front', '2d-edge', '3d-helix']);
const VALID_OBJECTIVES = new Set([
  'vertical_projection', 'dot_clustering', 'sine_curve_shape', 'amplitude_A', 'vertical_translation_C',
  'angular_speed_vs_period', 'inverse_B_T_relationship',
]);

interface SimState {
  module: string;
  trial: any;
  vs: any;
  events: string[];
  assessments: any;
}

/** The state a teacher has after stepping Stage 1 to this stage in the app (App.tsx handleSelectStage). */
function initialState(stage: string): SimState {
  const idx = ORDER.indexOf(stage);
  let vs: any = undefined;
  for (const s of ORDER.slice(0, idx + 1)) vs = getVisualStateForStage(s, vs);
  const events = ['Loaded Standard Spin demo trial (10 cm, T = 2.0 s)'];
  for (const s of ORDER.slice(1, idx + 1)) events.unshift(`Switched to Stage: ${s}`);
  return {
    module: 'rotation',
    trial: DEMO_TRIALS.standard,
    vs,
    events: events.slice(0, 12),
    assessments: createInitialAssessments(),
  };
}

/** Mirrors App.tsx getContextSnapshot(). */
function snapshot(st: SimState) {
  const eff = getEffectiveModel(st.trial, st.vs);
  return {
    experimentModule: st.module,
    stage: st.vs.stage,
    visualState: st.vs,
    activeTrialSummary: {
      id: st.trial.id,
      label: st.trial.label,
      source: eff.dataSource,
      durationSec: st.trial.durationSec,
      amplitude: eff.amplitude,
      angularSpeedRadPerSec: st.trial.fittedModel.angularSpeed,
      periodSec: st.trial.fittedModel.period,
      verticalShift: eff.verticalShift,
      effectiveAngularSpeed: eff.angularSpeed,
      effectivePeriodSec: eff.period,
      rSquared: st.trial.fittedModel.rSquared,
    },
    hasStudentPrediction: false,
    assessments: st.assessments,
    recentEvents: st.events,
  };
}

/** Copied verbatim from client/src/ai/liveAudioClient.ts (module-private there). */
function serializeClientContext(snapshot: any): string {
  const vs = snapshot.visualState;
  const trial = snapshot.activeTrialSummary;
  const trialLine = trial
    ? `trial(${trial.source}): A=${trial.amplitude.toFixed(2)} B=${trial.angularSpeedRadPerSec.toFixed(2)} T=${trial.periodSec.toFixed(2)}s effB=${trial.effectiveAngularSpeed.toFixed(2)} effT=${trial.effectivePeriodSec.toFixed(2)}s`
    : 'trial: none';

  return [
    `[APP_CONTEXT module=${snapshot.experimentModule} stage=${snapshot.stage} perspective=${vs.perspective} unit=${vs.angleUnit}]`,
    `playback: ${vs.isPlaying ? 'playing' : 'paused'} t=${vs.currentTimeSec.toFixed(2)}s speed=${vs.playbackSpeed}x unspool=${Math.round(vs.unspoolProgress * 100)}%`,
    trialLine,
    snapshot.recentEvents.length > 0 ? `recent: ${snapshot.recentEvents.slice(-4).join(' -> ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

const pushEvent = (st: SimState, msg: string) => {
  st.events = [msg, ...st.events.slice(0, 11)];
};

/** Mirrors App.tsx appControlApi.executeToolCall() (guards, state changes and summaries). */
function execTool(st: SimState, call: { name: string; args: any }): { ok: boolean; summary: string } {
  const a = call.args ?? {};
  const currentStage = st.vs.stage;
  if (
    (currentStage === 'predict' || currentStage === 'capture') &&
    ['set_playback_speed', 'animate_graph_construction', 'set_math_parameters', 'set_camera_perspective'].includes(
      call.name,
    )
  ) {
    return {
      ok: false,
      summary: `Student is still in ${currentStage} — stay conversational here without spoiling the graph.`,
    };
  }
  switch (call.name) {
    case 'set_stage': {
      if (!ORDER.includes(a.stage)) return { ok: false, summary: `Unknown stage '${String(a.stage)}'.` };
      const curIdx = ORDER.indexOf(currentStage);
      const targetIdx = ORDER.indexOf(a.stage);
      if (currentStage === 'predict' || currentStage === 'capture' || targetIdx - curIdx > 1) {
        return {
          ok: false,
          summary: `STAY on the student's current stage (${currentStage}) — do NOT jump tabs or reveal later stages! Keep conversing back-and-forth right here.`,
        };
      }
      st.module = 'rotation';
      st.vs = getVisualStateForStage(a.stage, st.vs);
      pushEvent(st, `AI → set_stage(${a.stage})`);
      return { ok: true, summary: `Moved to stage '${a.stage}'.` };
    }
    case 'control_playback': {
      const { action, seekTimeSec } = a;
      if (action !== 'play' && action !== 'pause' && action !== 'replay') {
        return { ok: false, summary: `Invalid playback action '${String(action)}'.` };
      }
      st.vs = {
        ...st.vs,
        isPlaying: action !== 'pause',
        currentTimeSec:
          action === 'replay'
            ? 0
            : typeof seekTimeSec === 'number' && Number.isFinite(seekTimeSec)
              ? Math.max(0, Math.min(st.trial.durationSec, seekTimeSec))
              : st.vs.currentTimeSec,
      };
      pushEvent(st, `AI → control_playback(${action})`);
      return { ok: true, summary: `Playback ${action}.` };
    }
    case 'set_playback_speed': {
      const { speed, showBaselineGhost } = a;
      if (typeof speed !== 'number' || !Number.isFinite(speed) || speed <= 0 || speed > 5) {
        return { ok: false, summary: `Invalid speed '${String(speed)}'.` };
      }
      const prev = st.vs;
      const isEarlyStage = prev.stage === 'capture' || prev.stage === 'project' || prev.stage === 'cluster';
      const nextStage = prev.stage === 'predict' || prev.stage === 'reflect' ? 'experiment' : prev.stage;
      const revealCurve = !isEarlyStage || Boolean(showBaselineGhost);
      st.vs = {
        ...prev,
        stage: nextStage,
        playbackSpeed: speed,
        unspoolProgress: revealCurve ? 1 : prev.unspoolProgress,
        layers: {
          ...prev.layers,
          showSineCurve: revealCurve ? true : prev.layers.showSineCurve,
          showFittedModel: revealCurve ? true : prev.layers.showFittedModel,
          showBaselineGhostOverlay:
            typeof showBaselineGhost === 'boolean' ? showBaselineGhost : prev.layers.showBaselineGhostOverlay,
        },
      };
      pushEvent(st, `AI → set_playback_speed(${speed}×, ghost=${Boolean(showBaselineGhost)})`);
      return { ok: true, summary: `Speed set to ${speed}× (ghost=${Boolean(showBaselineGhost)}).` };
    }
    case 'toggle_visual_layer': {
      const { layer, visible } = a;
      if (!VALID_LAYERS.has(layer)) return { ok: false, summary: `Unknown layer '${String(layer)}'.` };
      st.vs = { ...st.vs, layers: { ...st.vs.layers, [layer]: Boolean(visible) } };
      pushEvent(st, `AI → toggle_visual_layer(${layer}=${Boolean(visible)})`);
      return { ok: true, summary: `Layer '${layer}' set to ${Boolean(visible)}.` };
    }
    case 'animate_graph_construction': {
      const targetProgress =
        typeof a.targetProgress === 'number' && Number.isFinite(a.targetProgress)
          ? Math.max(0, Math.min(1, a.targetProgress))
          : 1;
      st.module = 'rotation';
      st.vs = { ...getVisualStateForStage('construct', st.vs), unspoolProgress: 0 };
      pushEvent(st, `AI → animate_graph_construction(${Math.round(targetProgress * 100)}%)`);
      return { ok: true, summary: `Animating dots onto time axis (${Math.round(targetProgress * 100)}%).` };
    }
    case 'highlight_feature': {
      if (!a.kind) return { ok: false, summary: 'Missing highlight kind.' };
      st.vs = { ...st.vs, highlight: a };
      pushEvent(st, `AI → highlight_feature(${a.kind})`);
      return { ok: true, summary: `Highlighted '${a.kind}'.` };
    }
    case 'set_math_parameters': {
      const { amplitudeScale, verticalShiftOffset, phaseOffsetRad, showBaselineGhost } = a;
      const prev = st.vs;
      st.vs = {
        ...prev,
        stage: prev.stage === 'predict' || prev.stage === 'reflect' ? 'experiment' : prev.stage,
        unspoolProgress: 1,
        layers: {
          ...prev.layers,
          showSineCurve: true,
          showBaselineGhostOverlay:
            typeof showBaselineGhost === 'boolean' ? showBaselineGhost : prev.layers.showBaselineGhostOverlay,
        },
        simOverrides: {
          amplitudeScale:
            typeof amplitudeScale === 'number' && Number.isFinite(amplitudeScale) && amplitudeScale > 0.1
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
      };
      pushEvent(st, `AI → set_math_parameters(A=${amplitudeScale ?? '—'}, C=${verticalShiftOffset ?? '—'})`);
      return { ok: true, summary: `Updated math parameters.` };
    }
    case 'set_angle_unit': {
      if (a.unit !== 'deg' && a.unit !== 'rad') return { ok: false, summary: `Invalid angle unit '${String(a.unit)}'.` };
      st.vs = { ...st.vs, angleUnit: a.unit };
      pushEvent(st, `AI → set_angle_unit(${a.unit})`);
      return { ok: true, summary: `Angle unit set to ${a.unit}.` };
    }
    case 'set_camera_perspective': {
      if (!VALID_PERSPECTIVES.has(a.perspective)) {
        return { ok: false, summary: `Unknown perspective '${String(a.perspective)}'.` };
      }
      st.module = 'rotation';
      st.vs = {
        ...st.vs,
        stage: st.vs.stage === 'predict' || st.vs.stage === 'reflect' ? 'experiment' : st.vs.stage,
        perspective: a.perspective,
      };
      pushEvent(st, `AI → set_camera_perspective(${a.perspective})`);
      return { ok: true, summary: `Perspective switched to ${a.perspective}.` };
    }
    case 'load_demo_trial': {
      const next = DEMO_TRIALS[a.presetId];
      if (!next) return { ok: false, summary: `Unknown demo preset '${String(a.presetId)}'.` };
      st.trial = next;
      st.vs = { ...st.vs, currentTimeSec: 0 };
      pushEvent(st, `AI → load_demo_trial(${a.presetId})`);
      return { ok: true, summary: `Loaded demo trial '${next.label}'.` };
    }
    case 'record_assessment_signal': {
      const { objectiveId, signal, evidenceSummary, misconception } = a;
      if (!VALID_OBJECTIVES.has(objectiveId)) return { ok: false, summary: `Unknown objectiveId '${String(objectiveId)}'.` };
      const prevA = st.assessments[objectiveId];
      st.assessments = {
        ...st.assessments,
        [objectiveId]: {
          objectiveId,
          signal,
          evidenceSummary: evidenceSummary ?? '',
          detectedMisconceptions: misconception
            ? [...prevA.detectedMisconceptions, misconception]
            : prevA.detectedMisconceptions,
          updatedAtIso: new Date().toISOString(),
        },
      };
      pushEvent(st, `AI → assessment(${objectiveId} = ${signal})`);
      return { ok: true, summary: `Recorded ${signal} for ${objectiveId}.` };
    }
    case 'present_challenge': {
      if (!a.title || !a.prompt) return { ok: false, summary: 'Challenge requires title and prompt.' };
      pushEvent(st, `AI → present_challenge(${a.title})`);
      return { ok: true, summary: `Presented challenge '${a.title}'.` };
    }
    default:
      return { ok: false, summary: 'Unsupported tool call.' };
  }
}

function wavFromPcm16(pcm: Buffer, rate: number): Buffer {
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + pcm.length, 4);
  h.write('WAVE', 8);
  h.write('fmt ', 12);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([h, pcm]);
}

interface Moment {
  id: string;
  stage: string;
  prompt: string;
}
const MOMENTS: Moment[] = ORDER.flatMap((stage) =>
  STARTERS[stage].map((prompt, i) => ({ id: `${stage}-${i + 1}`, stage, prompt })),
).filter((m) => !ONLY || ONLY.split(',').includes(m.id));

const cfg = getServerConfig();
console.log(
  `repo=${REPO}\nout=${OUT}\nmodel=${cfg.liveModel} apiVersion=${cfg.liveApiVersion} voice=${VOICE} keyPresent=${Boolean(cfg.geminiApiKey)}\nmoments=${MOMENTS.length} takes=${TAKES} concurrency=${CONCURRENCY}`,
);

if (DRY) {
  for (const m of MOMENTS) {
    const st = initialState(m.stage);
    console.log(`\n--- ${m.id}: ${m.prompt}\nStudent activated Gemini Voice session.\n${serializeClientContext(snapshot(st))}`);
  }
  process.exit(0);
}

if (!cfg.geminiApiKey) {
  console.error('No GEMINI_API_KEY found through the build .env. Stopping.');
  process.exit(1);
}

const liveConfig = buildLiveConnectConfig({ voiceName: VOICE });
let connectCombo: { apiVersion: string; model: string } | null = null;

async function openSession(callbacks: any): Promise<{ session: Session; apiVersion: string; model: string }> {
  const versions = connectCombo ? [connectCombo.apiVersion] : [cfg.liveApiVersion, 'v1alpha'];
  const models = connectCombo
    ? [connectCombo.model]
    : cfg.liveModel.startsWith('models/')
      ? [cfg.liveModel, cfg.liveModel.replace(/^models\//, '')]
      : [cfg.liveModel, `models/${cfg.liveModel}`];
  let lastErr: unknown;
  for (const apiVersion of versions) {
    for (const model of models) {
      try {
        const ai = new GoogleGenAI({ apiKey: cfg.geminiApiKey, httpOptions: { apiVersion } });
        const session = await ai.live.connect({ model, config: liveConfig, callbacks });
        connectCombo = { apiVersion, model };
        return { session, apiVersion, model };
      } catch (err) {
        lastErr = err;
      }
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

async function recordTake(m: Moment, take: number): Promise<any> {
  const st = initialState(m.stage);
  const contextText = `Student activated Gemini Voice session.\n${serializeClientContext(snapshot(st))}`;
  const rec: any = {
    id: m.id,
    stage: m.stage,
    prompt: m.prompt,
    take,
    voice: VOICE,
    recordedAtIso: new Date().toISOString(),
    trial: 'standard',
    contextText,
    transcript: [] as any[],
    toolCalls: [] as any[],
    events: [] as any[],
    usage: [] as any[],
    errors: [] as string[],
  };
  const chunks: Buffer[] = [];
  let samples = 0;
  let rate = 24000;
  const t0 = Date.now();
  let lastActivity = Date.now();
  let turnComplete = false;
  let closed = false;
  let session: Session | null = null;

  const callbacks = {
    onopen: () => {},
    onmessage: (msg: LiveServerMessage) => {
      lastActivity = Date.now();
      const wallMs = Date.now() - t0;
      const atSec = samples / rate;
      const sc = msg.serverContent;
      for (const p of sc?.modelTurn?.parts ?? []) {
        if (p.inlineData?.data && p.inlineData.mimeType?.startsWith('audio/')) {
          const m2 = /rate=(\d+)/.exec(p.inlineData.mimeType);
          if (m2) rate = Number(m2[1]);
          const b = Buffer.from(p.inlineData.data, 'base64');
          chunks.push(b);
          samples += b.length / 2;
          if (rec.firstAudioWallMs === undefined) rec.firstAudioWallMs = wallMs;
        } else if (typeof p.text === 'string' && p.text) {
          rec.events.push({ wallMs, atSec, kind: 'text', text: p.text });
        }
      }
      if (sc?.outputTranscription?.text) rec.transcript.push({ atSec, wallMs, text: sc.outputTranscription.text });
      if (sc?.inputTranscription?.text) rec.events.push({ wallMs, atSec, kind: 'inputTranscription', text: sc.inputTranscription.text });
      if (sc?.interrupted) rec.events.push({ wallMs, atSec, kind: 'interrupted' });
      if (sc?.generationComplete) rec.events.push({ wallMs, atSec, kind: 'generationComplete' });
      if (sc?.turnComplete) {
        turnComplete = true;
        rec.events.push({ wallMs, atSec, kind: 'turnComplete' });
      }
      if (msg.usageMetadata) rec.usage.push(msg.usageMetadata);
      if (msg.goAway) rec.events.push({ wallMs, kind: 'goAway' });
      const fcs = msg.toolCall?.functionCalls ?? [];
      if (fcs.length > 0) {
        turnComplete = false;
        const functionResponses = fcs.map((fc) => {
          const call = { name: fc.name ?? '', args: fc.args ?? {} };
          const result = execTool(st, call);
          const after = snapshot(st);
          rec.toolCalls.push({ atSec, wallMs, call, result });
          return {
            id: fc.id,
            name: fc.name ?? '',
            response: {
              ok: result.ok,
              summary: result.summary,
              stage: after.stage,
              playbackSpeed: after.visualState.playbackSpeed,
              effectivePeriodSec: after.activeTrialSummary?.effectivePeriodSec,
              effectiveAngularSpeed: after.activeTrialSummary?.effectiveAngularSpeed,
            },
          };
        });
        session?.sendToolResponse({ functionResponses });
      }
    },
    onerror: (e: any) => {
      rec.errors.push(String(e?.message ?? e?.error?.message ?? 'error event'));
    },
    onclose: (e: any) => {
      closed = true;
      rec.events.push({ wallMs: Date.now() - t0, kind: 'close', code: e?.code, reason: String(e?.reason ?? '') });
    },
  };

  const opened = await openSession(callbacks);
  session = opened.session;
  rec.model = opened.model;
  rec.apiVersion = opened.apiVersion;

  // Same order as TutorDock: voice connects, context note goes in, then the starter question.
  session.sendClientContent({ turns: [{ role: 'user', parts: [{ text: contextText }] }], turnComplete: false });
  session.sendClientContent({ turns: [{ role: 'user', parts: [{ text: m.prompt }] }], turnComplete: true });

  await new Promise<void>((resolve) => {
    const timer = setInterval(() => {
      const now = Date.now();
      const quiet = now - lastActivity;
      if ((turnComplete && quiet > 2500) || closed || now - t0 > 90_000 || (!samples && quiet > 30_000)) {
        clearInterval(timer);
        resolve();
      }
    }, 200);
  });
  try {
    session.close();
  } catch {
    /* already closed */
  }

  rec.audioSec = samples / rate;
  rec.sampleRate = rate;
  rec.fullTranscript = rec.transcript.map((t: any) => t.text).join('');
  const dir = path.join(OUT, m.id);
  fs.mkdirSync(dir, { recursive: true });
  if (samples > 0) fs.writeFileSync(path.join(dir, `take${take}.wav`), wavFromPcm16(Buffer.concat(chunks), rate));
  fs.writeFileSync(path.join(dir, `take${take}.json`), JSON.stringify(rec, null, 2));
  const tools = rec.toolCalls.map((t: any) => `${t.call.name}${t.result.ok ? '' : '(refused)'}`).join(', ');
  console.log(
    `${m.id} take${take}: ${rec.audioSec.toFixed(1)} s audio, tools [${tools}]${rec.errors.length ? ` errors ${rec.errors.join(' | ')}` : ''}\n   "${rec.fullTranscript.trim()}"`,
  );
  return rec;
}

const jobs: Array<[Moment, number]> = [];
for (let take = 1; take <= TAKES; take++) for (const m of MOMENTS) jobs.push([m, take]);

// First job alone, so a bad key or model name stops everything at once.
const results: any[] = [];
const first = jobs.shift();
if (first) {
  try {
    results.push(await recordTake(first[0], first[1]));
  } catch (err) {
    console.error(`First session failed: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(2);
  }
}
let next = 0;
async function worker() {
  while (next < jobs.length) {
    const [m, take] = jobs[next++];
    try {
      results.push(await recordTake(m, take));
    } catch (err) {
      console.error(`${m.id} take${take} failed: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
fs.writeFileSync(
  path.join(OUT, `index-${Date.now()}.json`),
  JSON.stringify(
    results.map((r) => ({ id: r.id, take: r.take, audioSec: r.audioSec, tools: r.toolCalls.length, errors: r.errors })),
    null,
    2,
  ),
);
console.log(`done: ${results.length} takes`);

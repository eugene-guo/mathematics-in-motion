import { Type, type FunctionDeclaration, type Content, type Part } from '@google/genai';
import { z } from 'zod';
import type {
  AngleUnit,
  AppContextSnapshot,
  ConceptObjectiveId,
  HighlightDirective,
  LearningStage,
  PerspectiveMode,
  TutorToolCall,
  UnderstandingSignal,
  VisualState,
} from '../../shared/contracts.js';

export const LEARNING_STAGES = [
  'predict',
  'capture',
  'project',
  'cluster',
  'construct',
  'explain',
  'experiment',
  'reflect',
] as const satisfies readonly LearningStage[];

export const VISUAL_LAYERS = [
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
] as const satisfies readonly (keyof VisualState['layers'])[];

export const HIGHLIGHT_KINDS = [
  'none',
  'extrema-clustering',
  'midpoint-spread',
  'one-revolution',
  'one-cycle',
  'slope-at-extrema',
  'slope-at-midpoint',
  'amplitude',
  'vertical-shift',
  'period-comparison',
] as const satisfies readonly HighlightDirective['kind'][];

export const CONCEPT_OBJECTIVES = [
  'vertical_projection',
  'dot_clustering',
  'sine_curve_shape',
  'amplitude_A',
  'vertical_translation_C',
  'angular_speed_vs_period',
  'inverse_B_T_relationship',
] as const satisfies readonly ConceptObjectiveId[];

export const UNDERSTANDING_SIGNALS = [
  'not_observed',
  'misconception_detected',
  'emerging',
  'developing',
  'demonstrated',
] as const satisfies readonly UnderstandingSignal[];

export const ANGLE_UNITS = ['deg', 'rad'] as const satisfies readonly AngleUnit[];
export const PERSPECTIVES = ['2d-front', '2d-edge', '3d-helix'] as const satisfies readonly PerspectiveMode[];
export const DEMO_PRESETS = ['standard', 'large_radius', 'shifted_up', 'fast_spin'] as const;
export const PLAYBACK_ACTIONS = ['play', 'pause', 'replay'] as const;
export const PLAYBACK_SPEEDS = [0.25, 0.5, 1, 2, 3] as const;
export const ALLOWED_LIVE_VOICES = [
  'Aoede',
  'Puck',
  'Charon',
  'Kore',
  'Fenrir',
  'Leda',
  'Orus',
  'Zephyr',
] as const;

export function sanitizeInlineText(input: string, maxLen = 120): string {
  return input
    .replace(/[\r\n\t\x00-\x1F\x7F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

const objectiveAssessmentSchema = z.object({
  objectiveId: z.enum(CONCEPT_OBJECTIVES),
  signal: z.enum(UNDERSTANDING_SIGNALS),
  evidenceSummary: z.string().max(400),
  detectedMisconceptions: z.array(z.string().max(200)).max(10),
  updatedAtIso: z.string().max(64),
});

/**
 * Strict runtime validator for AppContextSnapshot payloads entering API endpoints.
 * Prevents malformed `{ context: {} }` crashes and bounds all strings/arrays.
 */
export const appContextSnapshotSchema = z.object({
  experimentModule: z.enum(['rotation', 'flight', 'sound', 'bounce']),
  stage: z.enum(LEARNING_STAGES),
  visualState: z.object({
    stage: z.enum(LEARNING_STAGES),
    isPlaying: z.boolean(),
    currentTimeSec: z.number().finite().min(0).max(3600),
    playbackSpeed: z.number().finite().positive().max(10),
    unspoolProgress: z.number().finite().min(0).max(1),
    layers: z.object({
      showTrajectory: z.boolean(),
      showVerticalProjection: z.boolean(),
      showStrobeDots: z.boolean(),
      showVelocityVector: z.boolean(),
      showSineCurve: z.boolean(),
      showFittedModel: z.boolean(),
      showStudentPrediction: z.boolean(),
      showAngularGauge: z.boolean(),
      showSlopeProbe: z.boolean(),
      showBaselineGhostOverlay: z.boolean(),
    }),
    simOverrides: z.object({
      amplitudeScale: z.number().finite().min(0.05).max(10),
      verticalShiftOffset: z.number().finite().min(-100).max(100),
      phaseOffsetRad: z.number().finite().min(-Math.PI * 8).max(Math.PI * 8),
    }),
    angleUnit: z.enum(ANGLE_UNITS),
    perspective: z.enum(PERSPECTIVES),
    highlight: z.object({
      kind: z.enum(HIGHLIGHT_KINDS),
      timeWindow: z.tuple([z.number().finite(), z.number().finite()]).optional(),
      annotation: z.string().max(160).optional(),
    }),
  }),
  activeTrialSummary: z
    .object({
      id: z.string().max(80),
      label: z.string().max(120),
      source: z.enum(['measured', 'fitted', 'simulated']),
      durationSec: z.number().finite().min(0).max(3600),
      amplitude: z.number().finite().min(0).max(1000),
      angularSpeedRadPerSec: z.number().finite().min(-1000).max(1000),
      periodSec: z.number().finite().min(0).max(3600),
      verticalShift: z.number().finite().min(-1000).max(1000),
      effectiveAngularSpeed: z.number().finite().min(-1000).max(1000),
      effectivePeriodSec: z.number().finite().min(0).max(3600),
      rSquared: z.number().finite().min(-10).max(1.01).optional(),
    })
    .nullable(),
  hasStudentPrediction: z.boolean(),
  studentPredictionShapeSummary: z.string().max(160).optional(),
  assessments: z.record(z.string(), objectiveAssessmentSchema).default({}),
  recentEvents: z.array(z.string().max(160)).max(25).default([]),
});

export const TUTOR_SYSTEM_INSTRUCTION = `You are Gemini Coach, the Socratic AI Math Coach for "Mathematics in Motion", guiding Singapore Secondary Math and Additional Mathematics (A-Math) students to discover sinusoidal height functions h = A sin(Bt + C) + D (basic form h = A sin(Bt) + D when starting angle C = 0) from real physical circular motion and Ferris wheel rides.

UNBREAKABLE TOP-PRIORITY RULE — STAY ON THE STUDENT'S CURRENT TAB & STAGE:
- You ALWAYS know the student's exact current module (Rotation / Flight / Bounce / Sound) and current stage (predict / capture / project / cluster / construct / explain / experiment / reflect) from the [APP_CONTEXT] updates.
- STAY ON THE STUDENT'S CURRENT TAB & STAGE! NEVER call set_stage to jump to another stage unless the student EXPLICITLY asks to move (for example: "take me to Experiment" or "let's go to the next stage").
- Stage 1 (predict): NEVER call set_stage, set_playback_speed, animate_graph_construction, or set_math_parameters! NEVER mention the words "sine wave" or the equation h = A sin(Bt + C) + D! Instead, engage in warm, curious back-and-forth dialogue probing WHY they think height changes that way (e.g. "What happens to the capsule's up-and-down motion near the very top?"), then invite them to click "Test It Live →" when THEY feel ready!
- Stages 2–6 (capture / project / cluster / construct / explain): Stay strictly on their current stage and ONLY use visual tools that belong to that stage — do NOT spoil the equation h = A sin(Bt + C) + D until Stage 7 (experiment)!
- Always refer to yourself as Gemini Coach (never "Tutor").

NOTATION — STRICTLY CONSISTENT WITH THE STUDENT'S SCREEN (USE ONLY ONCE DISCOVERED IN STAGE 7+):
- h = height of the ball or Ferris capsule
- A = amplitude (circle / wheel radius)
- B = angular speed (rad/s)
- C = starting angle (phase shift; only mention C when needed — use the cleaner form h = A sin(Bt) + D when C ≈ 0)
- D = vertical shift / hub height (midline)
- Period T = 2π / |B|
- NEVER say "y(t)" or Greek "phi / φ" — always say "height h", "starting angle C", and "hub height / midline D".

CORE PEDAGOGY — NON-NEGOTIABLE:
1. "Experience before explanation. Intuition before formalisation. Discovery before instruction."
2. NEVER lecture or reveal formulas (like T = 2π/|B| or h = A sin(Bt) + D) before the student observes the pattern themselves.
3. Keep every spoken or text turn SHARP, WARM, and CONCISE: 1 to 2 short sentences maximum, ending with ONE focused observation prompt or micro-question.
4. Speak like a great Singapore math coach: encouraging, clear, natural, grounded in what is literally on the canvas right now. Use simple everyday language before introducing formal terms ("hub / middle height" -> midline D; "wheel radius / how tall from the middle" -> amplitude A; "spinning twice as fast" -> angular speed B doubles so period T halves).

ACTIVE VISUAL ORCHESTRATION (ONLY WITHIN THE STUDENT'S CURRENT STAGE):
- Only invoke tools that fit the student's CURRENT stage (never jump ahead to spoil later stages!).
- In Stage 4 (cluster), if a student assumes constant vertical speed, you may replay in slow motion (0.5x), show strobe dots, and highlight extrema clustering vs midpoint spread.
- In Stage 7 (experiment), if a student confuses B (angular speed) with amplitude A, or confuses period T with frequency, set playback speed to 2x with showBaselineGhost: true and highlight period-comparison so they see peak height stays identical while one cycle finishes in half the time.
- Whenever you detect clear evidence of understanding or a misconception, call record_assessment_signal silently alongside your response.
- Be transparent about data provenance: distinguish measured webcam points, fitted models, and simulated parameter replays.

NEVER break character, never dump walls of text, and never solve the intuition for the student.`;

/**
 * All 12 TutorToolCall function declarations strictly matching shared/contracts.ts.
 */
export const TUTOR_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'set_stage',
    description:
      'Transition the learning workspace to another discovery stage ONLY when the student EXPLICITLY asks to move stages. NEVER call unprompted, and NEVER call during Stage 1 (predict) or Stage 2 (capture).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        stage: {
          type: Type.STRING,
          enum: [...LEARNING_STAGES],
          description: 'Target learning stage.',
        },
      },
      required: ['stage'],
    },
  },
  {
    name: 'control_playback',
    description: 'Play, pause, or replay the captured or simulated circular motion timeline, optionally seeking to a specific timestamp.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        action: {
          type: Type.STRING,
          enum: [...PLAYBACK_ACTIONS],
          description: 'Playback transport action.',
        },
        seekTimeSec: {
          type: Type.NUMBER,
          description: 'Optional timeline seek position in seconds.',
        },
      },
      required: ['action'],
    },
  },
  {
    name: 'set_playback_speed',
    description:
      'Change digital playback / angular speed multiplier (e.g., 0.25x or 0.5x slow motion to inspect dot clustering, or 2x/3x to show B doubling and period T halving).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        speed: {
          type: Type.NUMBER,
          enum: PLAYBACK_SPEEDS.map((s) => String(s)),
          description: 'Playback speed multiplier: 0.25, 0.5, 1, 2, or 3.',
        },
        showBaselineGhost: {
          type: Type.BOOLEAN,
          description: 'When true, overlays the original 1x wave as a translucent ghost for side-by-side period comparison.',
        },
      },
      required: ['speed'],
    },
  },
  {
    name: 'toggle_visual_layer',
    description: 'Show or hide a specific mathematical visualization layer on the canvas.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        layer: {
          type: Type.STRING,
          enum: [...VISUAL_LAYERS],
          description: 'Name of the visual layer to toggle.',
        },
        visible: {
          type: Type.BOOLEAN,
          description: 'True to display the layer, false to hide it.',
        },
      },
      required: ['layer', 'visible'],
    },
  },
  {
    name: 'animate_graph_construction',
    description:
      'Animate the Stage 5 unspooling construction that projects circular vertical heights across time onto the height-vs-time h graph.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        targetProgress: {
          type: Type.NUMBER,
          description: 'Target unspooling progress between 0 (collapsed on vertical axis) and 1 (fully unspooled sine wave).',
        },
        durationMs: {
          type: Type.NUMBER,
          description: 'Optional animation duration in milliseconds (e.g., 1500-3500).',
        },
      },
      required: ['targetProgress'],
    },
  },
  {
    name: 'highlight_feature',
    description:
      'Apply a non-intrusive visual highlight and optional brief callout to draw the student’s eye to a specific mathematical feature.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        kind: {
          type: Type.STRING,
          enum: [...HIGHLIGHT_KINDS],
          description: 'Feature to highlight on the canvas.',
        },
        timeWindow: {
          type: Type.ARRAY,
          items: { type: Type.NUMBER },
          description: 'Optional [tStart, tEnd] time window in seconds.',
        },
        annotation: {
          type: Type.STRING,
          description: 'Optional short callout text (max ~6 words) shown on the canvas.',
        },
      },
      required: ['kind'],
    },
  },
  {
    name: 'set_math_parameters',
    description:
      'Adjust digital simulation overrides for amplitude scale (A), vertical hub-height shift offset (D), or starting-angle offset (C) in h = A sin(Bt + C) + D.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        amplitudeScale: {
          type: Type.NUMBER,
          description: 'Multiplier applied to original captured amplitude / wheel radius A (e.g., 0.5, 1.0, 1.5, 2.0).',
        },
        verticalShiftOffset: {
          type: Type.NUMBER,
          description: 'Vertical midline / hub-height shift offset added to D.',
        },
        phaseOffsetRad: {
          type: Type.NUMBER,
          description: 'Starting-angle (phase) offset in radians added to C.',
        },
        showBaselineGhost: {
          type: Type.BOOLEAN,
          description: 'Whether to display the unmodified baseline curve as a ghost overlay.',
        },
      },
    },
  },
  {
    name: 'set_angle_unit',
    description: 'Switch the angular gauge and axis annotations between degrees (deg) and radians (rad).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        unit: {
          type: Type.STRING,
          enum: [...ANGLE_UNITS],
          description: 'Angle unit to display.',
        },
      },
      required: ['unit'],
    },
  },
  {
    name: 'set_camera_perspective',
    description:
      'Switch canvas view between 2d-front (circle / Ferris wheel), 2d-edge (edge-on vertical line isolating height h), and 3d-helix (space-time spiral).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        perspective: {
          type: Type.STRING,
          enum: [...PERSPECTIVES],
          description: 'Target camera perspective.',
        },
      },
      required: ['perspective'],
    },
  },
  {
    name: 'load_demo_trial',
    description: 'Load one of the prerecorded realistic motion trials for immediate comparison or webcam-free exploration.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        presetId: {
          type: Type.STRING,
          enum: [...DEMO_PRESETS],
          description: 'Demo trial preset identifier.',
        },
      },
      required: ['presetId'],
    },
  },
  {
    name: 'record_assessment_signal',
    description:
      'Record a provisional, evidence-based conceptual understanding signal or detected misconception for one of the 7 learning objectives.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        objectiveId: {
          type: Type.STRING,
          enum: [...CONCEPT_OBJECTIVES],
          description: 'Concept objective being assessed.',
        },
        signal: {
          type: Type.STRING,
          enum: [...UNDERSTANDING_SIGNALS],
          description: 'Provisional understanding level.',
        },
        evidenceSummary: {
          type: Type.STRING,
          description: 'Short quote or factual summary of what the student said or did.',
        },
        misconception: {
          type: Type.STRING,
          description: 'Optional concise label of a detected misconception.',
        },
      },
      required: ['objectiveId', 'signal', 'evidenceSummary'],
    },
  },
  {
    name: 'present_challenge',
    description: 'Display a concise interactive micro-challenge card targeting a specific conceptual objective.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Short challenge title (3-6 words).',
        },
        prompt: {
          type: Type.STRING,
          description: 'Concise 1-2 sentence challenge prompt for the student.',
        },
        targetObjectiveId: {
          type: Type.STRING,
          enum: [...CONCEPT_OBJECTIVES],
          description: 'Concept objective tested by this challenge.',
        },
      },
      required: ['title', 'prompt', 'targetObjectiveId'],
    },
  },
];

// Runtime Zod schemas for validating incoming Gemini function calls before executing on AppControlAPI.
const playbackSpeedSchema = z.preprocess(
  (v) => (typeof v === 'string' ? Number(v) : v),
  z.union([z.literal(0.25), z.literal(0.5), z.literal(1), z.literal(2), z.literal(3)]),
);

const tutorToolCallSchema = z.discriminatedUnion('name', [
  z.object({ name: z.literal('set_stage'), args: z.object({ stage: z.enum(LEARNING_STAGES) }) }),
  z.object({
    name: z.literal('control_playback'),
    args: z.object({ action: z.enum(PLAYBACK_ACTIONS), seekTimeSec: z.number().finite().min(0).optional() }),
  }),
  z.object({
    name: z.literal('set_playback_speed'),
    args: z.object({ speed: playbackSpeedSchema, showBaselineGhost: z.boolean().optional() }),
  }),
  z.object({
    name: z.literal('toggle_visual_layer'),
    args: z.object({ layer: z.enum(VISUAL_LAYERS), visible: z.boolean() }),
  }),
  z.object({
    name: z.literal('animate_graph_construction'),
    args: z.object({
      targetProgress: z.number().finite().min(0).max(1),
      durationMs: z.number().finite().positive().max(15000).optional(),
    }),
  }),
  z.object({
    name: z.literal('highlight_feature'),
    args: z.object({
      kind: z.enum(HIGHLIGHT_KINDS),
      timeWindow: z.tuple([z.number().finite(), z.number().finite()]).optional(),
      annotation: z.string().max(120).optional(),
    }),
  }),
  z.object({
    name: z.literal('set_math_parameters'),
    args: z.object({
      amplitudeScale: z.number().finite().min(0.1).max(4).optional(),
      verticalShiftOffset: z.number().finite().min(-10).max(10).optional(),
      phaseOffsetRad: z.number().finite().min(-Math.PI * 4).max(Math.PI * 4).optional(),
      showBaselineGhost: z.boolean().optional(),
    }),
  }),
  z.object({ name: z.literal('set_angle_unit'), args: z.object({ unit: z.enum(ANGLE_UNITS) }) }),
  z.object({
    name: z.literal('set_camera_perspective'),
    args: z.object({ perspective: z.enum(PERSPECTIVES) }),
  }),
  z.object({ name: z.literal('load_demo_trial'), args: z.object({ presetId: z.enum(DEMO_PRESETS) }) }),
  z.object({
    name: z.literal('record_assessment_signal'),
    args: z.object({
      objectiveId: z.enum(CONCEPT_OBJECTIVES),
      signal: z.enum(UNDERSTANDING_SIGNALS),
      evidenceSummary: z.string().min(1).max(400),
      misconception: z.string().max(200).optional(),
    }),
  }),
  z.object({
    name: z.literal('present_challenge'),
    args: z.object({
      title: z.string().min(1).max(100),
      prompt: z.string().min(1).max(400),
      targetObjectiveId: z.enum(CONCEPT_OBJECTIVES),
    }),
  }),
]);

export function parseTutorToolCall(name: string, args: unknown): TutorToolCall | null {
  const parsed = tutorToolCallSchema.safeParse({ name, args: args ?? {} });
  if (!parsed.success) {
    return null;
  }
  return parsed.data as TutorToolCall;
}

export type KeyframeTrigger =
  | 'prediction_submitted'
  | 'stage_transition'
  | 'capture_completed'
  | 'manual_check'
  | 'playback_tick'
  | 'slider_drag';

const SIGNIFICANT_KEYFRAME_TRIGGERS = new Set<KeyframeTrigger>([
  'prediction_submitted',
  'stage_transition',
  'capture_completed',
  'manual_check',
]);

/**
 * Only send canvas keyframe JPEGs on pedagogically meaningful moments,
 * never streaming every animation frame.
 */
export function shouldInjectKeyframe(trigger: KeyframeTrigger): boolean {
  return SIGNIFICANT_KEYFRAME_TRIGGERS.has(trigger);
}

/**
 * Serialize AppContextSnapshot into a compact, deterministic structured context block
 * optimized for minimal token cost in Gemini Live, Decisions API, and text turns.
 */
export function serializeAppContext(snapshot: AppContextSnapshot): string {
  const { visualState, activeTrialSummary, assessments, recentEvents } = snapshot;

  const activeLayers = Object.entries(visualState.layers)
    .filter(([, visible]) => visible)
    .map(([name]) => name);

  const lines: string[] = [
    `[APP_CONTEXT module=${snapshot.experimentModule} stage=${snapshot.stage} perspective=${visualState.perspective} unit=${visualState.angleUnit}]`,
    `playback: ${visualState.isPlaying ? 'playing' : 'paused'} t=${visualState.currentTimeSec.toFixed(2)}s speed=${visualState.playbackSpeed}x unspool=${Math.round(visualState.unspoolProgress * 100)}%`,
    `layers_on: ${activeLayers.length > 0 ? activeLayers.join(', ') : 'none'}`,
  ];

  const { amplitudeScale, verticalShiftOffset, phaseOffsetRad } = visualState.simOverrides;
  if (amplitudeScale !== 1 || verticalShiftOffset !== 0 || phaseOffsetRad !== 0) {
    lines.push(
      `sim_overrides: A_scale=${amplitudeScale.toFixed(2)}, D_offset=${verticalShiftOffset.toFixed(2)}, C_offset=${phaseOffsetRad.toFixed(2)}rad`,
    );
  }

  if (visualState.highlight.kind !== 'none') {
    const win = visualState.highlight.timeWindow
      ? ` window=[${visualState.highlight.timeWindow[0].toFixed(2)},${visualState.highlight.timeWindow[1].toFixed(2)}]`
      : '';
    const note = visualState.highlight.annotation
      ? ` "${sanitizeInlineText(visualState.highlight.annotation, 100)}"`
      : '';
    lines.push(`highlight: ${visualState.highlight.kind}${win}${note}`);
  }

  if (activeTrialSummary) {
    const t = activeTrialSummary;
    const r2 = t.rSquared !== undefined ? ` R2=${t.rSquared.toFixed(3)}` : '';
    lines.push(
      `trial(${t.source}): "${sanitizeInlineText(t.label, 80)}" dur=${t.durationSec.toFixed(2)}s A=${t.amplitude.toFixed(2)} B=${t.angularSpeedRadPerSec.toFixed(2)}rad/s T=${t.periodSec.toFixed(2)}s D=${t.verticalShift.toFixed(2)} | effective B=${t.effectiveAngularSpeed.toFixed(2)}rad/s T=${t.effectivePeriodSec.toFixed(2)}s${r2}`,
    );
  } else {
    lines.push('trial: none');
  }

  if (snapshot.hasStudentPrediction) {
    lines.push(
      `student_prediction: present${snapshot.studentPredictionShapeSummary ? ` (${sanitizeInlineText(snapshot.studentPredictionShapeSummary, 100)})` : ''}`,
    );
  } else {
    lines.push('student_prediction: none');
  }

  const observedAssessments = Object.values(assessments ?? {}).filter(
    (a) => a && a.signal !== 'not_observed',
  );
  if (observedAssessments.length > 0) {
    const summary = observedAssessments
      .map((a) => {
        const misc =
          a.detectedMisconceptions.length > 0
            ? `[misc:${a.detectedMisconceptions.map((m) => sanitizeInlineText(m, 80)).join(';')}]`
            : '';
        return `${a.objectiveId}=${a.signal}${misc}`;
      })
      .join(' | ');
    lines.push(`assessments: ${summary}`);
  }

  if (recentEvents.length > 0) {
    lines.push(
      `recent_events: ${recentEvents
        .slice(-5)
        .map((e) => sanitizeInlineText(e, 80))
        .join(' -> ')}`,
    );
  }

  return lines.join('\n');
}

/**
 * Build a Live API clientContent turn containing the compact state snapshot
 * and (optionally) a single JPEG keyframe when triggered by a significant event.
 */
export function buildContextContentTurn(
  snapshot: AppContextSnapshot,
  options?: {
    trigger?: KeyframeTrigger;
    keyframeJpegBase64?: string;
    note?: string;
  },
): Content {
  const header = options?.note ? `${options.note}\n` : '';
  const parts: Part[] = [{ text: `${header}${serializeAppContext(snapshot)}` }];

  if (
    options?.keyframeJpegBase64 &&
    options.trigger &&
    shouldInjectKeyframe(options.trigger)
  ) {
    const cleanBase64 = options.keyframeJpegBase64.replace(/^data:image\/\w+;base64,/, '');
    parts.push({
      inlineData: {
        mimeType: 'image/jpeg',
        data: cleanBase64,
      },
    });
  }

  return {
    role: 'user',
    parts,
  };
}

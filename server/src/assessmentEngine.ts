import { GoogleGenAI, ThinkingLevel, Type, type Decisions } from '@google/genai';
import type {
  AppContextSnapshot,
  ConceptObjectiveId,
  LearningStage,
  ObjectiveAssessment,
  PedagogicalDecision,
  TutorToolCall,
  UnderstandingSignal,
} from '../../shared/contracts.js';
import { getServerConfig } from './env.js';
import {
  CONCEPT_OBJECTIVES,
  LEARNING_STAGES,
  serializeAppContext,
} from './tutorConfig.js';

export type AssessmentProvider = 'gemini-decisions' | 'gemini-structured-json' | 'offline-heuristic';

export interface AssessmentRequest {
  utterance: string;
  context: AppContextSnapshot;
  recentTurns?: Array<{ role: 'student' | 'tutor'; text: string }>;
}

export interface AssessmentResult {
  provider: AssessmentProvider;
  latencyMs: number;
  updatedAssessments: Partial<Record<ConceptObjectiveId, ObjectiveAssessment>>;
  detectedMisconceptions: MisconceptionFlag[];
  decision: PedagogicalDecision;
  rawConfidence?: Record<string, number>;
}

export interface MisconceptionFlag {
  id: MisconceptionId;
  label: string;
  objectiveId: ConceptObjectiveId;
  probability: number;
}

export type MisconceptionId =
  | 'misc_b_amplitude'
  | 'misc_period_frequency'
  | 'misc_constant_vertical_velocity'
  | 'misc_midline_amplitude';

export const MISCONCEPTION_CATALOG: Record<
  MisconceptionId,
  {
    label: string;
    objectiveId: ConceptObjectiveId;
    instructions: string;
    trueDescription: string;
    falseDescription: string;
    suggestedTools: TutorToolCall[];
    guidingQuestion: string;
  }
> = {
  misc_b_amplitude: {
    label: 'Confusing angular speed B with amplitude A (height)',
    objectiveId: 'angular_speed_vs_period',
    instructions:
      'Does the student claim or imply that spinning faster (increasing angular speed B) makes the wave taller, bigger in amplitude, or changes the maximum/minimum height?',
    trueDescription: 'Student links spin speed or B to wave height/amplitude.',
    falseDescription: 'Student does not confuse B with amplitude/height.',
    suggestedTools: [
      { name: 'set_stage', args: { stage: 'experiment' } },
      { name: 'set_playback_speed', args: { speed: 2, showBaselineGhost: true } },
      { name: 'highlight_feature', args: { kind: 'amplitude', annotation: 'Same peak height at 2x speed' } },
    ],
    guidingQuestion:
      'Look at the 2x wave right on top of the original ghost wave — did the highest peak move up at all, or what actually changed?',
  },
  misc_period_frequency: {
    label: 'Confusing period T with frequency or expecting larger B to increase T',
    objectiveId: 'inverse_B_T_relationship',
    instructions:
      'Does the student confuse period T (seconds per cycle) with frequency (cycles per second), or claim that doubling spin speed B makes the period T double/longer?',
    trueDescription: 'Student equates higher B with longer period T, or mixes up T and frequency.',
    falseDescription: 'Student does not show period-vs-frequency or direct-B-T confusion.',
    suggestedTools: [
      { name: 'set_stage', args: { stage: 'experiment' } },
      { name: 'set_playback_speed', args: { speed: 2, showBaselineGhost: true } },
      { name: 'highlight_feature', args: { kind: 'period-comparison', annotation: 'Compare 1 full cycle time' } },
    ],
    guidingQuestion:
      'Count how many full cycles the 2x wave finishes in the same time the ghost wave takes for one — so did the time for ONE cycle get longer or shorter?',
  },
  misc_constant_vertical_velocity: {
    label: 'Assuming constant vertical velocity (triangle / zigzag wave)',
    objectiveId: 'dot_clustering',
    instructions:
      'Does the student expect the height-vs-time graph to be straight lines, a triangle/zigzag wave, or assume the ball moves up and down at a constant vertical speed?',
    trueDescription: 'Student predicts straight lines / triangle wave or constant vertical speed.',
    falseDescription: 'Student recognizes varying vertical speed or curved turnaround.',
    suggestedTools: [
      { name: 'set_stage', args: { stage: 'cluster' } },
      { name: 'toggle_visual_layer', args: { layer: 'showStrobeDots', visible: true } },
      { name: 'set_playback_speed', args: { speed: 0.5 } },
      { name: 'highlight_feature', args: { kind: 'extrema-clustering', annotation: 'Dots bunch up at top & bottom' } },
    ],
    guidingQuestion:
      'Watch those equal-time strobe dots near the very top compared to the middle — if vertical speed were constant, would the dots bunch up like that?',
  },
  misc_midline_amplitude: {
    label: 'Confusing vertical shift / hub height D with amplitude A',
    objectiveId: 'vertical_translation_C',
    instructions:
      'Does the student think shifting the whole circle/Ferris wheel hub up or down (changing D) changes the amplitude A or stretches the wave?',
    trueDescription: 'Student thinks moving the wheel hub higher changes amplitude or stretches the graph.',
    falseDescription: 'Student distinguishes vertical hub shift D from amplitude A.',
    suggestedTools: [
      { name: 'set_stage', args: { stage: 'experiment' } },
      { name: 'set_math_parameters', args: { verticalShiftOffset: 0.5, showBaselineGhost: true } },
      { name: 'highlight_feature', args: { kind: 'vertical-shift', annotation: 'Whole wave shifts up equally' } },
    ],
    guidingQuestion:
      'Compare the distance from the hub midline D to the peak before and after shifting up — did the wave stretch, or did every point just ride the same lift upwards?',
  },
};

const OBJECTIVE_RUBRICS: Record<ConceptObjectiveId, { name: string; focus: string }> = {
  vertical_projection: {
    name: 'Vertical Height Projection h',
    focus: 'Isolating only the vertical height h of circular / Ferris wheel motion onto a vertical number line.',
  },
  dot_clustering: {
    name: 'Equal-Time Strobe Dot Clustering',
    focus: 'Noticing that equal-time dots bunch closely near top/bottom extrema (vertical speed v_h ≈ 0) and spread widest at the midline (max |v_h|).',
  },
  sine_curve_shape: {
    name: 'Smooth Sine Curve Shape',
    focus: 'Connecting varying vertical velocity / dot spacing to the curved, rounded peaks and steepest midline slope of the height graph h.',
  },
  amplitude_A: {
    name: 'Amplitude A (Wheel Radius)',
    focus: 'Connecting circle / Ferris wheel radius to half the peak-to-trough height (distance from midline D to peak), independent of spin speed B.',
  },
  vertical_translation_C: {
    name: 'Vertical Shift / Hub Height D',
    focus: 'Connecting the height of the circle / Ferris wheel hub to the midline vertical shift D in h = A sin(Bt + C) + D without altering amplitude A or period T.',
  },
  angular_speed_vs_period: {
    name: 'Angular Speed B vs Period T',
    focus: 'Understanding that faster spinning (larger B) compresses the graph horizontally so each revolution completes sooner while A and D stay unchanged.',
  },
  inverse_B_T_relationship: {
    name: 'Inverse Relationship T = 2π / |B|',
    focus: 'Articulating that multiplying angular speed B by k divides the period T by k (e.g., 2x B -> half T; T = 2π/|B|).',
  },
};

const SCORE_LEVELS: string[] = [
  '0 - not_observed: The student utterance and context provide no direct evidence about this concept yet.',
  '1 - misconception_detected: The student expresses an explicit misconception about this concept.',
  '2 - emerging: The student notices a raw visual cue or gives a partial hunch without explaining why.',
  '3 - developing: The student states a mostly accurate pattern in everyday words with minor imprecision.',
  '4 - demonstrated: The student clearly and accurately explains the mathematical relationship with evidence.',
];

const NEXT_ACTIONS = [
  'probe_deeper',
  'demonstrate_visually',
  'replay_slow_motion',
  'compare_double_speed',
  'scaffold_hint',
  'advance_stage',
  'celebrate_discovery',
] as const satisfies readonly PedagogicalDecision['nextAction'][];

const STAGE_ORDER: readonly LearningStage[] = LEARNING_STAGES;

export function scoreToSignal(score: number): UnderstandingSignal {
  const rounded = Math.max(0, Math.min(4, Math.round(score)));
  switch (rounded) {
    case 0:
      return 'not_observed';
    case 1:
      return 'misconception_detected';
    case 2:
      return 'emerging';
    case 3:
      return 'developing';
    default:
      return 'demonstrated';
  }
}

export function buildAssessmentInput(req: AssessmentRequest): string {
  const history =
    req.recentTurns && req.recentTurns.length > 0
      ? `\n[RECENT_DIALOGUE]\n${req.recentTurns
          .slice(-6)
          .map((t) => `${t.role.toUpperCase()}: ${t.text}`)
          .join('\n')}`
      : '';

  return `${serializeAppContext(req.context)}${history}\n\n[LATEST_STUDENT_UTTERANCE]\n"${req.utterance.trim()}"`;
}

/**
 * Constructs the single-pass Decisions API question batch:
 * - 7 ScoreQuestions for ConceptObjectiveId rubrics
 * - 4 NoulQuestions for high-value math misconceptions
 * - 2 ChoiceQuestions for PedagogicalDecision (nextAction + recommendedStage)
 */
export function buildDecisionQuestions(): Record<string, Decisions.Question> {
  const questions: Record<string, Decisions.Question> = {};

  for (const objectiveId of CONCEPT_OBJECTIVES) {
    const rubric = OBJECTIVE_RUBRICS[objectiveId];
    questions[`obj_${objectiveId}`] = {
      type: 'score',
      instructions: `Evaluate the student's current demonstrated understanding of "${rubric.name}" (${rubric.focus}) based ONLY on the latest student utterance and context. Pick 0 if the utterance does not touch this objective.`,
      criteria: SCORE_LEVELS,
    };
  }

  for (const [id, spec] of Object.entries(MISCONCEPTION_CATALOG) as Array<
    [MisconceptionId, (typeof MISCONCEPTION_CATALOG)[MisconceptionId]]
  >) {
    questions[id] = {
      type: 'noul',
      instructions: spec.instructions,
      criteria: {
        true_description: spec.trueDescription,
        false_description: spec.falseDescription,
      },
    };
  }

  questions['next_action'] = {
    type: 'choice',
    instructions:
      'Choose the single best Socratic next pedagogical action for the tutor right now. Prefer visual demonstration or slow-motion replay over lecturing when a misconception or confusion is present.',
    criteria: {
      probe_deeper: 'Student has an emerging or developing idea; ask a sharp follow-up question to deepen reasoning.',
      demonstrate_visually: 'Show a visual layer, highlight, or parameter shift to make a pattern directly observable.',
      replay_slow_motion: 'Replay at 0.25x or 0.5x speed with strobe dots so student sees varying vertical velocity and clustering.',
      compare_double_speed: 'Overlay 2x speed against the 1x baseline ghost so student directly observes B doubling and T halving.',
      scaffold_hint: 'Student is stuck or uncertain; offer a tiny observation cue without giving away the formula.',
      advance_stage: 'Student demonstrated the current stage objective; ready to transition to the next discovery stage.',
      celebrate_discovery: 'Student articulated a key mathematical insight (e.g., T = 2π/|B| or why sine curves round off); affirm concisely and prompt synthesis.',
    },
  };

  questions['recommended_stage'] = {
    type: 'choice',
    instructions:
      'Choose the most appropriate LearningStage to be in for the next tutoring step given the current stage and student response.',
    criteria: {
      predict: 'Student should predict height-vs-time h shape before seeing motion.',
      capture: 'Student should capture or load circular ball / Ferris wheel motion.',
      project: 'Isolate vertical height h on a vertical number line.',
      cluster: 'Inspect equal-time strobe dot clustering at extrema vs midpoint.',
      construct: 'Unspool vertical height onto time axis to form the sine curve.',
      explain: 'Connect dot spacing and vertical speed v_h to curve slope/gradient.',
      experiment: 'Manipulate A (radius), B (spin speed), and D (hub height) with baseline ghost overlays.',
      reflect: 'Synthesize h = A sin(Bt + C) + D (basic form h = A sin(Bt) + D) and inverse B-T relationship.',
    },
  };

  return questions;
}

function buildToolsAndQuestionForAction(
  action: PedagogicalDecision['nextAction'],
  recommendedStage: LearningStage,
  context: AppContextSnapshot,
  topMisconception: MisconceptionFlag | undefined,
): { suggestedToolCalls: TutorToolCall[]; guidingQuestion: string } {
  if (topMisconception) {
    const spec = MISCONCEPTION_CATALOG[topMisconception.id];
    return {
      suggestedToolCalls: spec.suggestedTools,
      guidingQuestion: spec.guidingQuestion,
    };
  }

  switch (action) {
    case 'replay_slow_motion':
      return {
        suggestedToolCalls: [
          { name: 'set_playback_speed', args: { speed: 0.5 } },
          { name: 'toggle_visual_layer', args: { layer: 'showStrobeDots', visible: true } },
          { name: 'highlight_feature', args: { kind: 'extrema-clustering', annotation: 'Watch spacing near the peak' } },
          { name: 'control_playback', args: { action: 'replay' } },
        ],
        guidingQuestion:
          'I slowed it down with strobe dots — where on the vertical line are the dots packed closest together, and where are they furthest apart?',
      };
    case 'compare_double_speed':
      return {
        suggestedToolCalls: [
          { name: 'set_stage', args: { stage: 'experiment' } },
          { name: 'set_playback_speed', args: { speed: 2, showBaselineGhost: true } },
          { name: 'highlight_feature', args: { kind: 'period-comparison', annotation: '2x speed vs 1x ghost' } },
        ],
        guidingQuestion:
          'With the 1x ghost behind the 2x wave, how many seconds does one full cycle take now compared to before?',
      };
    case 'demonstrate_visually':
      if (context.stage === 'construct' || recommendedStage === 'construct') {
        return {
          suggestedToolCalls: [
            { name: 'set_stage', args: { stage: 'construct' } },
            { name: 'animate_graph_construction', args: { targetProgress: 1, durationMs: 2200 } },
          ],
          guidingQuestion:
            'As the vertical dots unspool across time, why do the top and bottom round off gently instead of forming sharp corners?',
        };
      }
      return {
        suggestedToolCalls: [
          { name: 'toggle_visual_layer', args: { layer: 'showVerticalProjection', visible: true } },
          { name: 'highlight_feature', args: { kind: 'midpoint-spread', annotation: 'Fastest vertical drop here' } },
        ],
        guidingQuestion:
          'Look closely at the highlighted region — how is the ball’s vertical motion changing right there?',
      };
    case 'advance_stage': {
      const targetStage =
        recommendedStage !== context.stage
          ? recommendedStage
          : STAGE_ORDER[Math.min(STAGE_ORDER.indexOf(context.stage) + 1, STAGE_ORDER.length - 1)];
      return {
        suggestedToolCalls: [{ name: 'set_stage', args: { stage: targetStage } }],
        guidingQuestion:
          targetStage === 'experiment'
            ? 'Nice observation — let’s move to Experiment and see what happens if we spin twice as fast. What do you predict will happen to the time for one cycle?'
            : `Great spot — let’s step into ${targetStage}. What pattern stands out to you first?`,
      };
    }
    case 'celebrate_discovery': {
      const stage = context.stage;
      if (stage === 'predict' || stage === 'capture' || stage === 'project') {
        return {
          suggestedToolCalls: [
            { name: 'set_stage', args: { stage: 'cluster' } },
            { name: 'toggle_visual_layer', args: { layer: 'showStrobeDots', visible: true } },
          ],
          guidingQuestion:
            'Spot on — you isolated the vertical shadow! Now watch equal-time strobe dots along that line: where do they pack closest together?',
        };
      }
      if (stage === 'cluster') {
        return {
          suggestedToolCalls: [
            { name: 'highlight_feature', args: { kind: 'extrema-clustering', annotation: 'Slowest near top & bottom' } },
            { name: 'set_stage', args: { stage: 'construct' } },
            { name: 'animate_graph_construction', args: { targetProgress: 1, durationMs: 2200 } },
          ],
          guidingQuestion:
            'Exactly — the ball slows vertically near the top and bottom! As those dots unspool across time, what shape do those clustered turnarounds create?',
        };
      }
      if (stage === 'construct' || stage === 'explain') {
        return {
          suggestedToolCalls: [
            { name: 'highlight_feature', args: { kind: 'slope-at-midpoint', annotation: 'Steepest slope at midline' } },
          ],
          guidingQuestion:
            'Brilliant connection — varying vertical speed explains the smooth rounded peaks! Ready to test in Experiment what happens if we spin twice as fast?',
        };
      }
      return {
        suggestedToolCalls: [
          { name: 'highlight_feature', args: { kind: 'one-cycle', annotation: 'One full cycle = Period T' } },
        ],
        guidingQuestion:
          'Spot on! If we tripled the spin speed B instead of doubling it, what would happen to the period T?',
      };
    }
    case 'scaffold_hint':
      return {
        suggestedToolCalls: [
          { name: 'toggle_visual_layer', args: { layer: 'showStrobeDots', visible: true } },
          { name: 'highlight_feature', args: { kind: 'slope-at-extrema', annotation: 'Almost flat at the peak' } },
        ],
        guidingQuestion:
          'Focus just on the very top of the circle for a split second — is the ball moving mostly sideways or mostly up-and-down there?',
      };
    case 'probe_deeper':
    default:
      return {
        suggestedToolCalls: [],
        guidingQuestion: 'Interesting — what on the graph or circle makes you say that?',
      };
  }
}

/**
 * Pure parser converting a Decisions API `CreateDecisionResponse` into our shared
 * `ObjectiveAssessment` map + `PedagogicalDecision`. Exported for deterministic unit tests.
 */
export function parseDecisionResponse(
  response: Decisions.CreateDecisionResponse,
  req: AssessmentRequest,
  latencyMs: number,
): AssessmentResult {
  const answers = response.answers ?? {};
  const nowIso = new Date().toISOString();
  const rawConfidence: Record<string, number> = {};

  // 1. Parse misconception noul probabilities
  const detectedMisconceptions: MisconceptionFlag[] = [];
  for (const [id, spec] of Object.entries(MISCONCEPTION_CATALOG) as Array<
    [MisconceptionId, (typeof MISCONCEPTION_CATALOG)[MisconceptionId]]
  >) {
    const ans = answers[id];
    if (ans && ans.type === 'noul') {
      rawConfidence[id] = ans.noul;
      if (ans.noul >= 0.6) {
        detectedMisconceptions.push({
          id,
          label: spec.label,
          objectiveId: spec.objectiveId,
          probability: ans.noul,
        });
      }
    }
  }
  detectedMisconceptions.sort((a, b) => b.probability - a.probability);

  // 2. Parse 7 objective score answers
  const updatedAssessments: Partial<Record<ConceptObjectiveId, ObjectiveAssessment>> = {};
  for (const objectiveId of CONCEPT_OBJECTIVES) {
    const key = `obj_${objectiveId}`;
    const ans = answers[key];
    const relatedMisc = detectedMisconceptions
      .filter((m) => m.objectiveId === objectiveId)
      .map((m) => m.label);

    if (ans && ans.type === 'score') {
      rawConfidence[key] = ans.confidence;
      let signal = scoreToSignal(ans.score);
      if (relatedMisc.length > 0 && signal !== 'demonstrated') {
        signal = 'misconception_detected';
      }
      if (signal !== 'not_observed' || relatedMisc.length > 0) {
        updatedAssessments[objectiveId] = {
          objectiveId,
          signal,
          evidenceSummary: `Student said: "${req.utterance.trim().slice(0, 140)}" (calibrated score ${ans.score.toFixed(2)}/4, conf ${(ans.confidence * 100).toFixed(0)}%)`,
          detectedMisconceptions: relatedMisc,
          updatedAtIso: nowIso,
        };
      }
    } else if (relatedMisc.length > 0) {
      updatedAssessments[objectiveId] = {
        objectiveId,
        signal: 'misconception_detected',
        evidenceSummary: `Student said: "${req.utterance.trim().slice(0, 140)}"`,
        detectedMisconceptions: relatedMisc,
        updatedAtIso: nowIso,
      };
    }
  }

  // 3. Parse next_action & recommended_stage choice answers
  const actionAns = answers['next_action'];
  let nextAction: PedagogicalDecision['nextAction'] = 'probe_deeper';
  if (
    actionAns &&
    actionAns.type === 'choice' &&
    (NEXT_ACTIONS as readonly string[]).includes(actionAns.choice)
  ) {
    nextAction = actionAns.choice as PedagogicalDecision['nextAction'];
    rawConfidence['next_action'] = actionAns.confidence;
  }

  const stageAns = answers['recommended_stage'];
  let recommendedStage: LearningStage = req.context.stage;
  if (
    stageAns &&
    stageAns.type === 'choice' &&
    (LEARNING_STAGES as readonly string[]).includes(stageAns.choice)
  ) {
    recommendedStage = stageAns.choice as LearningStage;
    rawConfidence['recommended_stage'] = stageAns.confidence;
  }

  // Override action if a high-confidence misconception was detected
  const topMisconception = detectedMisconceptions[0];
  if (topMisconception) {
    if (topMisconception.id === 'misc_constant_vertical_velocity') {
      nextAction = 'replay_slow_motion';
      recommendedStage = 'cluster';
    } else if (
      topMisconception.id === 'misc_b_amplitude' ||
      topMisconception.id === 'misc_period_frequency'
    ) {
      nextAction = 'compare_double_speed';
      recommendedStage = 'experiment';
    } else if (topMisconception.id === 'misc_midline_amplitude') {
      nextAction = 'demonstrate_visually';
      recommendedStage = 'experiment';
    }
  }

  const { suggestedToolCalls, guidingQuestion } = buildToolsAndQuestionForAction(
    nextAction,
    recommendedStage,
    req.context,
    topMisconception,
  );

  const rationaleParts: string[] = [];
  if (topMisconception) {
    rationaleParts.push(
      `Detected misconception (${Math.round(topMisconception.probability * 100)}%): ${topMisconception.label}.`,
    );
  }
  const assessedKeys = Object.keys(updatedAssessments);
  if (assessedKeys.length > 0) {
    rationaleParts.push(`Updated provisional rubrics for: ${assessedKeys.join(', ')}.`);
  }
  rationaleParts.push(`Selected action=${nextAction}, stage=${recommendedStage}.`);

  return {
    provider: 'gemini-decisions',
    latencyMs,
    updatedAssessments,
    detectedMisconceptions,
    decision: {
      recommendedStage,
      nextAction,
      suggestedToolCalls,
      guidingQuestion,
      rationale: rationaleParts.join(' '),
    },
    rawConfidence,
  };
}

/**
 * Deterministic offline assessment fallback when GEMINI_API_KEY is unset or unavailable.
 */
export function runOfflineAssessment(req: AssessmentRequest, latencyMs = 1): AssessmentResult {
  const text = req.utterance.toLowerCase();
  const nowIso = new Date().toISOString();
  const detectedMisconceptions: MisconceptionFlag[] = [];
  const updatedAssessments: Partial<Record<ConceptObjectiveId, ObjectiveAssessment>> = {};

  const hasAmplitudeNegation =
    /(amplitude|height|peak|tall\w*).{0,25}(not|n't|never|same|unchanged|constant|stays?|doesn't|does not|won't)/.test(
      text,
    ) || /(same|unchanged|constant|doesn't|does not|not)\s+(change\s+)?(the\s+)?(amplitude|height|peak)/.test(text);

  if (
    !hasAmplitudeNegation &&
    (/(faster|double|2x|larger b|increase b|higher b).*(taller|higher|bigger amplitude|amplitude|peak)/.test(text) ||
      /(amplitude|taller|height).*(faster|speed|b\b)/.test(text))
  ) {
    const spec = MISCONCEPTION_CATALOG.misc_b_amplitude;
    detectedMisconceptions.push({
      id: 'misc_b_amplitude',
      label: spec.label,
      objectiveId: spec.objectiveId,
      probability: 0.91,
    });
  }

  const hasPeriodNegation =
    /(period|t\b).{0,25}(not|n't|never|doesn't|does not).{0,20}(longer|double|increase|bigger)/.test(text);

  if (
    !hasPeriodNegation &&
    (/(faster|double|2x|larger b|bigger b|increase b).*(longer period|double.*period|bigger period|period.*double|period.*increase|more time)/.test(
      text,
    ) ||
      /period.*(how many|cycles per second|frequency)/.test(text))
  ) {
    const spec = MISCONCEPTION_CATALOG.misc_period_frequency;
    detectedMisconceptions.push({
      id: 'misc_period_frequency',
      label: spec.label,
      objectiveId: spec.objectiveId,
      probability: 0.92,
    });
  }

  if (
    /(triangle|zig\s*zag|straight line|sharp peak|constant vertical|same vertical speed|linear)/.test(text) &&
    !/(not a triangle|not straight|not constant|curved instead)/.test(text)
  ) {
    const spec = MISCONCEPTION_CATALOG.misc_constant_vertical_velocity;
    detectedMisconceptions.push({
      id: 'misc_constant_vertical_velocity',
      label: spec.label,
      objectiveId: spec.objectiveId,
      probability: 0.9,
    });
  }

  if (
    !hasAmplitudeNegation &&
    /(shift|move up|higher center|hub height|vertical shift|\bd\b).*(stretch|bigger amplitude|taller amplitude|changes a)/.test(
      text,
    )
  ) {
    const spec = MISCONCEPTION_CATALOG.misc_midline_amplitude;
    detectedMisconceptions.push({
      id: 'misc_midline_amplitude',
      label: spec.label,
      objectiveId: spec.objectiveId,
      probability: 0.88,
    });
  }

  if (
    /(half|halve|1\/2|divid|shorter|less time|2\s*pi\s*\/\s*b|inverse)/.test(text) &&
    /(period|cycle|time|b\b|speed|fast|double|2x)/.test(text) &&
    detectedMisconceptions.every((m) => m.id !== 'misc_period_frequency')
  ) {
    updatedAssessments.inverse_B_T_relationship = {
      objectiveId: 'inverse_B_T_relationship',
      signal: /(2\s*pi|inverse|twice as fast.*half|double.*half)/.test(text) ? 'demonstrated' : 'developing',
      evidenceSummary: `Student connected faster angular speed B to shorter/halved period T: "${req.utterance.trim().slice(0, 120)}"`,
      detectedMisconceptions: [],
      updatedAtIso: nowIso,
    };
    updatedAssessments.angular_speed_vs_period = {
      objectiveId: 'angular_speed_vs_period',
      signal: 'demonstrated',
      evidenceSummary: 'Student recognized horizontal time compression under faster rotation.',
      detectedMisconceptions: [],
      updatedAtIso: nowIso,
    };
  }

  if (
    /(bunch|cluster|closer|slow|stop|zero|flat).*(top|bottom|peak|extrem)/.test(text) ||
    /(spread|farther|further|fastest|steep).*(middle|midline|center)/.test(text)
  ) {
    updatedAssessments.dot_clustering = {
      objectiveId: 'dot_clustering',
      signal: 'demonstrated',
      evidenceSummary: `Student observed non-uniform dot spacing / vertical velocity: "${req.utterance.trim().slice(0, 120)}"`,
      detectedMisconceptions: [],
      updatedAtIso: nowIso,
    };
    if (/(curve|round|smooth|sine|slope|gradient)/.test(text)) {
      updatedAssessments.sine_curve_shape = {
        objectiveId: 'sine_curve_shape',
        signal: 'demonstrated',
        evidenceSummary: 'Student linked dot clustering / changing vertical speed to curved sine shape.',
        detectedMisconceptions: [],
        updatedAtIso: nowIso,
      };
    }
  }

  if (/(radius|height from middle|peak to midline|how tall).*(amplitude|\ba\b)/.test(text)) {
    updatedAssessments.amplitude_A = {
      objectiveId: 'amplitude_A',
      signal: 'developing',
      evidenceSummary: `Student linked circle radius / vertical reach to amplitude A: "${req.utterance.trim().slice(0, 120)}"`,
      detectedMisconceptions: [],
      updatedAtIso: nowIso,
    };
  }

  if (/(midline|center height|hub height|shifts? up|shifts? down|moves? everything).*(\bd\b|vertical|translation|same height|same amplitude)/.test(text)) {
    updatedAssessments.vertical_translation_C = {
      objectiveId: 'vertical_translation_C',
      signal: 'developing',
      evidenceSummary: `Student described midline / hub-height vertical shift D: "${req.utterance.trim().slice(0, 120)}"`,
      detectedMisconceptions: [],
      updatedAtIso: nowIso,
    };
  }

  for (const m of detectedMisconceptions) {
    updatedAssessments[m.objectiveId] = {
      objectiveId: m.objectiveId,
      signal: 'misconception_detected',
      evidenceSummary: `Detected misconception from utterance: "${req.utterance.trim().slice(0, 120)}"`,
      detectedMisconceptions: [m.label],
      updatedAtIso: nowIso,
    };
  }

  const topMisc = detectedMisconceptions[0];
  let nextAction: PedagogicalDecision['nextAction'] = 'probe_deeper';
  let recommendedStage: LearningStage = req.context.stage;

  if (topMisc) {
    if (topMisc.id === 'misc_constant_vertical_velocity') {
      nextAction = 'replay_slow_motion';
      recommendedStage = 'cluster';
    } else if (topMisc.id === 'misc_b_amplitude' || topMisc.id === 'misc_period_frequency') {
      nextAction = 'compare_double_speed';
      recommendedStage = 'experiment';
    } else {
      nextAction = 'demonstrate_visually';
      recommendedStage = 'experiment';
    }
  } else if (Object.values(updatedAssessments).some((a) => a?.signal === 'demonstrated')) {
    nextAction = 'celebrate_discovery';
    const nextIdx = Math.min(STAGE_ORDER.indexOf(req.context.stage) + 1, STAGE_ORDER.length - 1);
    recommendedStage = STAGE_ORDER[nextIdx];
  } else if (/(why|don't know|not sure|confused|help|\?)/.test(text)) {
    nextAction = req.context.stage === 'experiment' ? 'compare_double_speed' : 'scaffold_hint';
  }

  const { suggestedToolCalls, guidingQuestion } = buildToolsAndQuestionForAction(
    nextAction,
    recommendedStage,
    req.context,
    topMisc,
  );

  return {
    provider: 'offline-heuristic',
    latencyMs,
    updatedAssessments,
    detectedMisconceptions,
    decision: {
      recommendedStage,
      nextAction,
      suggestedToolCalls,
      guidingQuestion,
      rationale: topMisc
        ? `Offline heuristic detected ${topMisc.label}; guiding visually before explaining.`
        : `Offline heuristic selected ${nextAction} (stage=${recommendedStage}).`,
    },
  };
}

/**
 * Fallback assessment via Gemini 4 Hydrogen structured JSON output if Decisions API is unavailable.
 */
async function runStructuredJsonAssessment(
  ai: GoogleGenAI,
  model: string,
  req: AssessmentRequest,
  startedAt: number,
): Promise<AssessmentResult> {
  const prompt = `Analyze the student's mathematical understanding in Mathematics in Motion.
Return concise, evidence-based provisional rubric signals and a Socratic pedagogical decision.
NEVER lecture; prefer visual demonstrations and concise 1-sentence guiding questions.

${buildAssessmentInput(req)}`;

  const response = await ai.models.generateContent({
    model,
    contents: prompt,
    config: {
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      maxOutputTokens: 1024,
      responseMimeType: 'application/json',
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          assessedObjectives: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                objectiveId: { type: Type.STRING, enum: [...CONCEPT_OBJECTIVES] },
                signal: {
                  type: Type.STRING,
                  enum: ['not_observed', 'misconception_detected', 'emerging', 'developing', 'demonstrated'],
                },
                evidenceSummary: { type: Type.STRING },
                detectedMisconceptions: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: ['objectiveId', 'signal', 'evidenceSummary', 'detectedMisconceptions'],
            },
          },
          recommendedStage: { type: Type.STRING, enum: [...LEARNING_STAGES] },
          nextAction: { type: Type.STRING, enum: [...NEXT_ACTIONS] },
          guidingQuestion: { type: Type.STRING },
          rationale: { type: Type.STRING },
        },
        required: ['assessedObjectives', 'recommendedStage', 'nextAction', 'guidingQuestion', 'rationale'],
      },
    },
  });

  const parsed = JSON.parse(response.text ?? '{}') as {
    assessedObjectives?: Array<{
      objectiveId: ConceptObjectiveId;
      signal: UnderstandingSignal;
      evidenceSummary: string;
      detectedMisconceptions: string[];
    }>;
    recommendedStage: LearningStage;
    nextAction: PedagogicalDecision['nextAction'];
    guidingQuestion: string;
    rationale: string;
  };

  const nowIso = new Date().toISOString();
  const updatedAssessments: Partial<Record<ConceptObjectiveId, ObjectiveAssessment>> = {};
  for (const item of parsed.assessedObjectives ?? []) {
    if (item.signal !== 'not_observed' || item.detectedMisconceptions.length > 0) {
      updatedAssessments[item.objectiveId] = {
        objectiveId: item.objectiveId,
        signal: item.signal,
        evidenceSummary: item.evidenceSummary,
        detectedMisconceptions: item.detectedMisconceptions,
        updatedAtIso: nowIso,
      };
    }
  }

  const { suggestedToolCalls } = buildToolsAndQuestionForAction(
    parsed.nextAction,
    parsed.recommendedStage,
    req.context,
    undefined,
  );

  return {
    provider: 'gemini-structured-json',
    latencyMs: Date.now() - startedAt,
    updatedAssessments,
    detectedMisconceptions: [],
    decision: {
      recommendedStage: parsed.recommendedStage,
      nextAction: parsed.nextAction,
      suggestedToolCalls,
      guidingQuestion: parsed.guidingQuestion,
      rationale: parsed.rationale,
    },
  };
}

/**
 * Main adaptive assessment entry point:
 * 1. Gemini Decisions API (`gemini-decision-1`, single ~200ms prefill pass, 0 output tokens)
 * 2. Automatic fallback to `gemini-4-hydrogen` structured JSON if Decisions API rejects
 * 3. Deterministic offline heuristic when `GEMINI_API_KEY` is not configured
 */
export async function evaluateStudentUnderstanding(req: AssessmentRequest): Promise<AssessmentResult> {
  const startedAt = Date.now();
  const cfg = getServerConfig();

  if (!cfg.geminiApiKey) {
    return runOfflineAssessment(req, Date.now() - startedAt);
  }

  const ai = new GoogleGenAI({
    apiKey: cfg.geminiApiKey,
    httpOptions: { apiVersion: cfg.decisionApiVersion },
  });

  const input = buildAssessmentInput(req);
  const questions = buildDecisionQuestions();

  const modelCandidates = cfg.decisionModel.startsWith('models/')
    ? [cfg.decisionModel, cfg.decisionModel.replace(/^models\//, '')]
    : [cfg.decisionModel, `models/${cfg.decisionModel}`];

  for (const model of modelCandidates) {
    try {
      const decisionRes = await ai.decisions.create({
        model,
        input,
        questions,
        api_version: cfg.decisionApiVersion,
      });
      return parseDecisionResponse(decisionRes, req, Date.now() - startedAt);
    } catch {
      // Try next candidate or structured JSON fallback below.
    }
  }

  try {
    return await runStructuredJsonAssessment(ai, cfg.textTutorModel, req, startedAt);
  } catch {
    return runOfflineAssessment(req, Date.now() - startedAt);
  }
}

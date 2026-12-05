/**
 * Shared architectural contracts for Mathematics in Motion.
 * All prototypes and integrated modules must adhere to these types.
 */

export type DataSourceKind = 'measured' | 'fitted' | 'simulated';

export type AngleUnit = 'deg' | 'rad';

export type PerspectiveMode = '2d-front' | '2d-edge' | '3d-helix';

export type LearningStage =
  | 'predict'       // Stage 1: Student predicts y(t) shape before spinning
  | 'capture'       // Stage 2: Webcam tracks physical ball rotation
  | 'project'       // Stage 3: Vertical number line isolates y(t)
  | 'cluster'       // Stage 4: Equal-time strobe dots cluster at extrema, spread at midpoint
  | 'construct'     // Stage 5: Signature unspooling animation onto time axis
  | 'explain'       // Stage 6: Connect dot spacing & vertical velocity to gradient/slope
  | 'experiment'    // Stage 7: Digital parameter manipulation (A, B, C, playback speed)
  | 'reflect';      // Stage 8: Adaptive conceptual questioning & synthesis

export interface RawTrackingPoint {
  /** Timestamp in seconds relative to trial start */
  t: number;
  /** Normalized image coordinates in [0, 1] (origin top-left) */
  nx: number;
  ny: number;
  /** Detected blob radius in normalized image units */
  radiusNorm: number;
  /** Tracking confidence in [0, 1] */
  confidence: number;
}

export interface CircleFit {
  /** Center in normalized image coordinates */
  cx: number;
  cy: number;
  /** Radius in normalized image units */
  radius: number;
  /** Root-mean-square radial residual in normalized image units */
  rmsResidual: number;
  /** Circularity quality score in [0, 1] */
  quality: number;
}

export interface SineModelParams {
  /** Amplitude A (in display units, e.g., meters or normalized radius units) */
  amplitude: number;
  /** Angular speed B in radians per second (positive or negative) */
  angularSpeed: number;
  /** Phase offset phi in radians: y(t) = A * sin(B * t + phi) + C */
  phase: number;
  /** Vertical translation C (midline height) */
  verticalShift: number;
  /** Period T = 2 * pi / |B| in seconds */
  period: number;
  /** Coefficient of determination R^2 for fitted models */
  rSquared?: number;
  /** Distinguish measured, fitted, and simulated data */
  source: DataSourceKind;
}

export interface ProcessedMotionSample {
  /** Elapsed time in seconds */
  t: number;
  /** Centered horizontal coordinate relative to circle center (scaled to physical/display units) */
  x: number;
  /** Vertical height y(t) (upwards positive, centered or shifted by C) */
  y: number;
  /** Unwrapped cumulative angular displacement in radians (monotonically increasing/decreasing) */
  angleRad: number;
  /** Instantaneous angular speed in rad/s */
  omegaRadPerSec: number;
  /** Instantaneous vertical velocity dy/dt */
  vy: number;
  /** Whether this sample is selected as an equal-time strobe snapshot */
  isStrobe?: boolean;
}

export interface CapturedTrial {
  id: string;
  label: string;
  source: DataSourceKind;
  createdAtIso: string;
  /** Original capture duration in seconds */
  durationSec: number;
  circleFit: CircleFit;
  samples: ProcessedMotionSample[];
  fittedModel: SineModelParams;
  /** Physical scale label (e.g., "cm" or "units") */
  unitLabel: string;
}

export interface StudentPredictionPoint {
  /** Normalized time in [0, 1] across the prediction canvas */
  tNorm: number;
  /** Normalized height in [-1, 1] */
  yNorm: number;
}

export interface HighlightDirective {
  kind:
    | 'none'
    | 'extrema-clustering'
    | 'midpoint-spread'
    | 'one-revolution'
    | 'one-cycle'
    | 'slope-at-extrema'
    | 'slope-at-midpoint'
    | 'amplitude'
    | 'vertical-shift'
    | 'period-comparison';
  /** Optional time window [tStart, tEnd] in seconds */
  timeWindow?: [number, number];
  /** Optional brief callout text displayed non-intrusively on canvas */
  annotation?: string;
}

export interface VisualState {
  stage: LearningStage;
  isPlaying: boolean;
  /** Current playhead time in seconds */
  currentTimeSec: number;
  /** Playback / digital angular speed multiplier (e.g., 0.5, 1, 2, 3) */
  playbackSpeed: number;
  /** Progress of Stage 5 graph unspooling animation in [0, 1] */
  unspoolProgress: number;
  /** Active visual layers */
  layers: {
    showTrajectory: boolean;
    showVerticalProjection: boolean;
    showStrobeDots: boolean;
    showVelocityVector: boolean;
    showSineCurve: boolean;
    showFittedModel: boolean;
    showStudentPrediction: boolean;
    showAngularGauge: boolean;
    showSlopeProbe: boolean;
    showBaselineGhostOverlay: boolean;
  };
  /** Digital simulation parameter overrides (null = use captured trial values) */
  simOverrides: {
    amplitudeScale: number; // 1.0 = original captured A
    verticalShiftOffset: number; // 0.0 = original captured C
    phaseOffsetRad: number; // 0.0 = original phi
  };
  angleUnit: AngleUnit;
  perspective: PerspectiveMode;
  highlight: HighlightDirective;
}

export type ConceptObjectiveId =
  | 'vertical_projection'
  | 'dot_clustering'
  | 'sine_curve_shape'
  | 'amplitude_A'
  | 'vertical_translation_C'
  | 'angular_speed_vs_period'
  | 'inverse_B_T_relationship';

export type UnderstandingSignal =
  | 'not_observed'
  | 'misconception_detected'
  | 'emerging'
  | 'developing'
  | 'demonstrated';

export interface ObjectiveAssessment {
  objectiveId: ConceptObjectiveId;
  signal: UnderstandingSignal;
  evidenceSummary: string;
  detectedMisconceptions: string[];
  updatedAtIso: string;
}

export interface PedagogicalDecision {
  recommendedStage: LearningStage;
  nextAction:
    | 'probe_deeper'
    | 'demonstrate_visually'
    | 'replay_slow_motion'
    | 'compare_double_speed'
    | 'scaffold_hint'
    | 'advance_stage'
    | 'celebrate_discovery';
  suggestedToolCalls: TutorToolCall[];
  guidingQuestion: string;
  rationale: string;
}

export interface AppContextSnapshot {
  experimentModule: 'rotation' | 'flight' | 'sound' | 'bounce';
  stage: LearningStage;
  visualState: VisualState;
  activeTrialSummary: {
    id: string;
    label: string;
    source: DataSourceKind;
    durationSec: number;
    amplitude: number;
    angularSpeedRadPerSec: number;
    periodSec: number;
    verticalShift: number;
    effectiveAngularSpeed: number;
    effectivePeriodSec: number;
    rSquared?: number;
  } | null;
  hasStudentPrediction: boolean;
  studentPredictionShapeSummary?: string;
  assessments: Record<ConceptObjectiveId, ObjectiveAssessment>;
  recentEvents: string[];
}

/**
 * Discriminated union of all AI-controlled visualization tools callable by Gemini.
 */
export type TutorToolCall =
  | { name: 'set_stage'; args: { stage: LearningStage } }
  | { name: 'control_playback'; args: { action: 'play' | 'pause' | 'replay'; seekTimeSec?: number } }
  | { name: 'set_playback_speed'; args: { speed: 0.25 | 0.5 | 1 | 2 | 3; showBaselineGhost?: boolean } }
  | {
      name: 'toggle_visual_layer';
      args: {
        layer: keyof VisualState['layers'];
        visible: boolean;
      };
    }
  | { name: 'animate_graph_construction'; args: { targetProgress: number; durationMs?: number } }
  | { name: 'highlight_feature'; args: HighlightDirective }
  | {
      name: 'set_math_parameters';
      args: {
        amplitudeScale?: number;
        verticalShiftOffset?: number;
        phaseOffsetRad?: number;
        showBaselineGhost?: boolean;
      };
    }
  | { name: 'set_angle_unit'; args: { unit: AngleUnit } }
  | { name: 'set_camera_perspective'; args: { perspective: PerspectiveMode } }
  | { name: 'load_demo_trial'; args: { presetId: 'standard' | 'large_radius' | 'shifted_up' | 'fast_spin' } }
  | {
      name: 'record_assessment_signal';
      args: {
        objectiveId: ConceptObjectiveId;
        signal: UnderstandingSignal;
        evidenceSummary: string;
        misconception?: string;
      };
    }
  | {
      name: 'present_challenge';
      args: {
        title: string;
        prompt: string;
        targetObjectiveId: ConceptObjectiveId;
      };
    };

export interface AppControlAPI {
  executeToolCall(call: TutorToolCall): { ok: boolean; summary: string; newStateSnapshot?: Partial<VisualState> };
  getContextSnapshot(): AppContextSnapshot;
}

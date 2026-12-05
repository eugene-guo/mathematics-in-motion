import type {
  ConceptObjectiveId,
  LearningStage,
  ObjectiveAssessment,
  VisualState,
} from '../../../shared/contracts';

export interface StageMeta {
  id: LearningStage;
  number: number;
  shortLabel: string;
  title: string;
  prompt: string;
  accentClass: string;
}

export const STAGES: StageMeta[] = [
  {
    id: 'predict',
    number: 1,
    shortLabel: 'Predict',
    title: 'Predict Height vs Time',
    prompt: 'Before watching the graph, sketch what you think the capsule’s height h looks like over time.',
    accentClass: 'text-rose-400',
  },
  {
    id: 'capture',
    number: 2,
    shortLabel: 'Capture',
    title: 'Track Circular Motion',
    prompt: 'Observe a physical ball rotating at steady speed. Its circular trajectory is tracked frame-by-frame.',
    accentClass: 'text-cyan-400',
  },
  {
    id: 'project',
    number: 3,
    shortLabel: 'Project',
    title: 'Isolate Vertical Height',
    prompt: 'Follow the vermilion projection beam: circular motion collapses into pure up-and-down height h on a vertical line.',
    accentClass: 'text-amber-400',
  },
  {
    id: 'cluster',
    number: 4,
    shortLabel: 'Cluster',
    title: 'Equal-Time Strobe Clustering',
    prompt: 'Strobe snapshots are evenly spaced on the circle (Δt = const), yet they cluster at the top & bottom and spread at the middle!',
    accentClass: 'text-amber-300',
  },
  {
    id: 'construct',
    number: 5,
    shortLabel: 'Construct',
    title: 'Build the Height–Time Graph',
    prompt: 'Watch each strobe dot glide horizontally to its exact timestamp t while keeping its height — revealing the smooth wave.',
    accentClass: 'text-emerald-400',
  },
  {
    id: 'explain',
    number: 6,
    shortLabel: 'Explain',
    title: 'Connect Velocity to Slope',
    prompt: 'Scrub the gradient lens along the wave: where dots cluster and v_h = 0, the curve flattens; at the midline, slope peaks.',
    accentClass: 'text-rose-400',
  },
  {
    id: 'experiment',
    number: 7,
    shortLabel: 'Experiment',
    title: 'Explore A, B, D & 3D Helix',
    prompt: 'Change spin speed B with the 1× Ghost Overlay to discover how period T responds, adjust radius A & hub height D, or orbit into the 3D Helix.',
    accentClass: 'text-violet-400',
  },
  {
    id: 'reflect',
    number: 8,
    shortLabel: 'Reflect',
    title: 'Synthesize Your Discovery',
    prompt: 'Review how your prediction evolved into h = A sin(Bt + C) + D and track your conceptual milestones.',
    accentClass: 'text-cyan-300',
  },
];

export function getVisualStateForStage(stage: LearningStage, prev?: VisualState): VisualState {
  const baseLayers: VisualState['layers'] = {
    showTrajectory: true,
    showVerticalProjection: false,
    showStrobeDots: false,
    showVelocityVector: false,
    showSineCurve: false,
    showFittedModel: false,
    showStudentPrediction: prev?.layers.showStudentPrediction ?? false,
    showAngularGauge: false,
    showSlopeProbe: false,
    showBaselineGhostOverlay: false,
  };

  let unspoolProgress = prev?.unspoolProgress ?? 0;
  let perspective = prev?.perspective ?? '2d-front';
  let playbackSpeed = prev?.playbackSpeed ?? 1;
  let simOverrides = prev?.simOverrides ?? {
    amplitudeScale: 1,
    verticalShiftOffset: 0,
    phaseOffsetRad: 0,
  };

  switch (stage) {
    case 'predict':
      perspective = '2d-front';
      break;
    case 'capture':
      perspective = '2d-front';
      baseLayers.showTrajectory = true;
      baseLayers.showAngularGauge = true;
      break;
    case 'project':
      perspective = '2d-front';
      baseLayers.showTrajectory = true;
      baseLayers.showVerticalProjection = true;
      baseLayers.showAngularGauge = true;
      break;
    case 'cluster':
      perspective = '2d-front';
      baseLayers.showTrajectory = true;
      baseLayers.showVerticalProjection = true;
      baseLayers.showStrobeDots = true;
      baseLayers.showVelocityVector = true;
      baseLayers.showAngularGauge = true;
      unspoolProgress = 0;
      break;
    case 'construct':
      perspective = '2d-front';
      baseLayers.showTrajectory = true;
      baseLayers.showVerticalProjection = true;
      baseLayers.showStrobeDots = true;
      baseLayers.showSineCurve = true;
      baseLayers.showFittedModel = true;
      baseLayers.showStudentPrediction = true;
      baseLayers.showAngularGauge = true;
      // Progressive disclosure: start at 0% so students witness dots unspool into the wave
      unspoolProgress = prev?.stage === 'construct' ? prev.unspoolProgress : 0;
      break;
    case 'explain':
      perspective = '2d-front';
      baseLayers.showTrajectory = true;
      baseLayers.showVerticalProjection = true;
      baseLayers.showStrobeDots = true;
      baseLayers.showVelocityVector = true;
      baseLayers.showSineCurve = true;
      baseLayers.showFittedModel = true;
      baseLayers.showSlopeProbe = true;
      baseLayers.showAngularGauge = true;
      unspoolProgress = 1;
      break;
    case 'experiment':
      baseLayers.showTrajectory = true;
      baseLayers.showVerticalProjection = true;
      baseLayers.showStrobeDots = true;
      baseLayers.showSineCurve = true;
      baseLayers.showFittedModel = true;
      baseLayers.showAngularGauge = true;
      baseLayers.showStudentPrediction = false;
      baseLayers.showBaselineGhostOverlay = prev?.layers.showBaselineGhostOverlay ?? true;
      unspoolProgress = 1;
      break;
    case 'reflect':
      perspective = '2d-front';
      baseLayers.showTrajectory = true;
      baseLayers.showSineCurve = true;
      baseLayers.showFittedModel = true;
      baseLayers.showStudentPrediction = true;
      unspoolProgress = 1;
      break;
  }

  return {
    stage,
    isPlaying: stage !== 'predict' && stage !== 'reflect',
    currentTimeSec:
      stage === 'cluster' && prev?.stage !== 'cluster' ? 0 : (prev?.currentTimeSec ?? 1.15),
    playbackSpeed,
    unspoolProgress,
    layers: baseLayers,
    simOverrides,
    angleUnit: prev?.angleUnit ?? 'deg',
    perspective,
    highlight: { kind: 'none' },
  };
}

export interface ConceptObjectiveMeta {
  id: ConceptObjectiveId;
  title: string;
  shortDesc: string;
}

export const CONCEPT_OBJECTIVES: ConceptObjectiveMeta[] = [
  {
    id: 'vertical_projection',
    title: 'Vertical Projection',
    shortDesc: 'Isolating height h from 2D circular rotation.',
  },
  {
    id: 'dot_clustering',
    title: 'Equal-Time Dot Clustering',
    shortDesc: 'Why equal Δt steps crowd near peaks & spread at midline.',
  },
  {
    id: 'sine_curve_shape',
    title: 'Why Smooth Sine (Not Zigzag)',
    shortDesc: 'Connecting zero vertical speed v_h at peaks to zero gradient.',
  },
  {
    id: 'amplitude_A',
    title: 'Amplitude A ↔ Wheel Radius',
    shortDesc: 'Max displacement from midline equals radius A.',
  },
  {
    id: 'vertical_translation_C',
    title: 'Hub Height D ↔ Vertical Shift',
    shortDesc: 'Raising the wheel hub shifts the entire wave by +D.',
  },
  {
    id: 'angular_speed_vs_period',
    title: 'Angular Speed B vs Elapsed Time',
    shortDesc: 'Distinguishing angle θ(t) from clock time t.',
  },
  {
    id: 'inverse_B_T_relationship',
    title: 'Inverse Law T = 2π / |B|',
    shortDesc: 'Doubling angular speed B halves period T.',
  },
];

export function createInitialAssessments(): Record<ConceptObjectiveId, ObjectiveAssessment> {
  const now = new Date().toISOString();
  const make = (
    objectiveId: ConceptObjectiveId,
    signal: ObjectiveAssessment['signal'],
    evidenceSummary: string
  ): ObjectiveAssessment => ({
    objectiveId,
    signal,
    evidenceSummary,
    detectedMisconceptions: [],
    updatedAtIso: now,
  });

  return {
    vertical_projection: make('vertical_projection', 'not_observed', 'Awaiting vertical projection observation in Stage 3.'),
    dot_clustering: make('dot_clustering', 'not_observed', 'Awaiting strobe dot spacing observation in Stage 4.'),
    sine_curve_shape: make('sine_curve_shape', 'not_observed', 'Awaiting comparison between Stage 1 sketch and the smooth wave formed by the dots.'),
    amplitude_A: make('amplitude_A', 'not_observed', 'Awaiting amplitude slider exploration in Stage 7.'),
    vertical_translation_C: make('vertical_translation_C', 'not_observed', 'Awaiting vertical shift exploration in Stage 7.'),
    angular_speed_vs_period: make('angular_speed_vs_period', 'not_observed', 'Awaiting angle-vs-time HUD discussion.'),
    inverse_B_T_relationship: make('inverse_B_T_relationship', 'not_observed', 'Awaiting 2× speed ghost comparison.'),
  };
}

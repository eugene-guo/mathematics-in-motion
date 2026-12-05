import type { TutorToolCall } from '../../../shared/contracts';

const SAMPLE_NAMES: Record<string, string> = {
  standard: 'Standard',
  large_radius: 'Large A',
  shifted_up: 'Shifted D',
  fast_spin: 'Fast spin',
};

const LAYER_NAMES: Record<string, string> = {
  showTrajectory: 'the path',
  showVerticalProjection: 'the height line',
  showStrobeDots: 'the strobe dots',
  showVelocityVector: 'the speed arrow',
  showSineCurve: 'the curve',
  showFittedModel: 'the fitted model',
  showStudentPrediction: 'the class sketch',
  showAngularGauge: 'the angle gauge',
  showSlopeProbe: 'the slope lens',
  showBaselineGhostOverlay: 'the 1x ghost',
};

/** Same names as the view buttons in the bottom bar. */
const VIEW_NAMES: Record<string, string> = {
  '2d-front': '2D Front',
  '2d-edge': '2D Edge',
  '3d-helix': '3D Helix',
};

/** The one-line note the coach panel shows when Gemini drives the screen. */
export function formatToolActionSummary(call: TutorToolCall): string {
  switch (call.name) {
    case 'set_playback_speed':
      return `Gemini set speed → ${call.args.speed}×${call.args.showBaselineGhost ? ' & overlaid 1× ghost' : ''}`;
    case 'animate_graph_construction':
      return `Gemini slid strobe dots → ${Math.round(call.args.targetProgress * 100)}%`;
    case 'highlight_feature':
      return `Gemini highlighted ${call.args.kind.replace(/-/g, ' ')}`;
    case 'set_camera_perspective':
      return `Gemini switched to ${VIEW_NAMES[call.args.perspective] ?? call.args.perspective}`;
    case 'set_stage':
      return `Gemini moved to Stage: ${call.args.stage}`;
    case 'set_math_parameters':
      return `Gemini adjusted A / D parameters`;
    case 'load_demo_trial':
      return `Gemini loaded the ${SAMPLE_NAMES[call.args.presetId] ?? call.args.presetId} sample`;
    case 'toggle_visual_layer':
      return `Gemini ${call.args.visible ? 'showed' : 'hid'} ${LAYER_NAMES[call.args.layer] ?? call.args.layer}`;
    case 'control_playback':
      return `Gemini pressed ${call.args.action}`;
    case 'present_challenge':
      return `Gemini set a challenge: ${call.args.title}`;
    case 'set_angle_unit':
      return `Gemini switched angles to ${call.args.unit === 'deg' ? 'degrees' : 'radians'}`;
    case 'record_assessment_signal':
      return 'Gemini noted an idea explored';
    default:
      return `Gemini ran ${(call as { name: string }).name}`;
  }
}

import type { TutorToolCall } from '../../../shared/contracts';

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
      return `Gemini switched view → ${call.args.perspective}`;
    case 'set_stage':
      return `Gemini moved to Stage: ${call.args.stage}`;
    case 'set_math_parameters':
      return `Gemini adjusted A / D parameters`;
    default:
      return `Gemini ran ${call.name}`;
  }
}

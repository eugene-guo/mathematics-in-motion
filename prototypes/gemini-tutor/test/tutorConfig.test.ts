import { describe, expect, it } from 'vitest';
import {
  TUTOR_SYSTEM_INSTRUCTION,
  TUTOR_TOOL_DECLARATIONS,
  buildContextContentTurn,
  parseTutorToolCall,
  serializeAppContext,
  shouldInjectKeyframe,
} from '../server/tutorConfig.js';
import { makeSampleContext } from './fixtures.js';

describe('tutorConfig', () => {
  it('registers all 12 TutorToolCall function declarations matching shared/contracts.ts', () => {
    const names = TUTOR_TOOL_DECLARATIONS.map((d) => d.name);
    expect(names).toHaveLength(12);
    expect(names).toEqual([
      'set_stage',
      'control_playback',
      'set_playback_speed',
      'toggle_visual_layer',
      'animate_graph_construction',
      'highlight_feature',
      'set_math_parameters',
      'set_angle_unit',
      'set_camera_perspective',
      'load_demo_trial',
      'record_assessment_signal',
      'present_challenge',
    ]);
    for (const decl of TUTOR_TOOL_DECLARATIONS) {
      expect(decl.description?.length).toBeGreaterThan(10);
      expect(decl.parameters).toBeDefined();
    }
  });

  it('encodes Socratic Singapore math pedagogy in system instruction', () => {
    expect(TUTOR_SYSTEM_INSTRUCTION).toContain('Experience before explanation');
    expect(TUTOR_SYSTEM_INSTRUCTION).toContain('Singapore');
    expect(TUTOR_SYSTEM_INSTRUCTION).toContain('NEVER lecture');
  });

  it('validates valid tool calls and rejects invalid arguments', () => {
    expect(parseTutorToolCall('set_stage', { stage: 'cluster' })).toEqual({
      name: 'set_stage',
      args: { stage: 'cluster' },
    });
    // Coerces stringified numeric enum from Gemini function call
    expect(parseTutorToolCall('set_playback_speed', { speed: '2', showBaselineGhost: true })).toEqual({
      name: 'set_playback_speed',
      args: { speed: 2, showBaselineGhost: true },
    });
    expect(parseTutorToolCall('set_stage', { stage: 'invalid_stage' })).toBeNull();
    expect(parseTutorToolCall('set_playback_speed', { speed: 7 })).toBeNull();
    expect(parseTutorToolCall('unknown_tool', {})).toBeNull();
  });

  it('serializes AppContextSnapshot compactly with trial, layers, highlight, and assessments', () => {
    const text = serializeAppContext(makeSampleContext());
    expect(text).toContain('[APP_CONTEXT module=rotation stage=experiment perspective=2d-front unit=rad]');
    expect(text).toContain('speed=2x');
    expect(text).toContain('showBaselineGhostOverlay');
    expect(text).toContain('highlight: period-comparison "2x speed vs ghost"');
    expect(text).toContain('trial(measured): "Standard Spin"');
    expect(text).toContain('effective B=6.28rad/s T=1.00s');
    expect(text).toContain('vertical_projection=demonstrated');
    expect(text).not.toContain('dot_clustering=not_observed');
  });

  it('injects JPEG keyframes ONLY on significant pedagogical triggers', () => {
    expect(shouldInjectKeyframe('prediction_submitted')).toBe(true);
    expect(shouldInjectKeyframe('stage_transition')).toBe(true);
    expect(shouldInjectKeyframe('capture_completed')).toBe(true);
    expect(shouldInjectKeyframe('playback_tick')).toBe(false);
    expect(shouldInjectKeyframe('slider_drag')).toBe(false);

    const ctx = makeSampleContext();
    const withFrame = buildContextContentTurn(ctx, {
      trigger: 'prediction_submitted',
      keyframeJpegBase64: 'data:image/jpeg;base64,/9j/4AAQ',
    });
    expect(withFrame.parts).toHaveLength(2);
    expect(withFrame.parts?.[1]).toEqual({
      inlineData: { mimeType: 'image/jpeg', data: '/9j/4AAQ' },
    });

    const skippedFrame = buildContextContentTurn(ctx, {
      trigger: 'playback_tick',
      keyframeJpegBase64: 'data:image/jpeg;base64,/9j/4AAQ',
    });
    expect(skippedFrame.parts).toHaveLength(1);
  });
});

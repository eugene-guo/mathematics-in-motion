import { GoogleGenAI, ThinkingLevel, type Content } from '@google/genai';
import type {
  AppContextSnapshot,
  TutorToolCall,
} from '../../shared/contracts.js';
import { getServerConfig } from './env.js';
import {
  TUTOR_SYSTEM_INSTRUCTION,
  TUTOR_TOOL_DECLARATIONS,
  buildContextContentTurn,
  parseTutorToolCall,
  type KeyframeTrigger,
} from './tutorConfig.js';

export interface TextTutorTurnRequest {
  message: string;
  context: AppContextSnapshot;
  history?: Array<{ role: 'user' | 'model'; text: string }>;
  keyframeJpegBase64?: string;
  keyframeTrigger?: KeyframeTrigger;
}

export interface TextTutorTurnResponse {
  provider: 'gemini-4-hydrogen' | 'offline-demo';
  model: string;
  reply: string;
  toolCalls: TutorToolCall[];
  latencyMs: number;
}

/**
 * Deterministic scripted Socratic responder for offline testing and demos when
 * GEMINI_API_KEY is unset. Handles showcase prompts with genuine tool calls.
 */
export function runOfflineTutorTurn(req: TextTutorTurnRequest, latencyMs = 1): TextTutorTurnResponse {
  const text = req.message.toLowerCase();

  if (
    /(period|half|halve|double|2x|twice as fast)/.test(text) &&
    /(b\b|speed|spin|period|cycle|fast|half)/.test(text)
  ) {
    const isAskingWhy = /(why|how come|explain|what happens)/.test(text);
    const reply = isAskingWhy
      ? 'Let’s put the 2x wave right over the original ghost wave so you can see it happen. In the time the ghost finishes one full revolution, how many full revolutions does the faster ball finish?'
      : 'Nice — let’s test that with the 2x wave against the 1x ghost. Notice the peak height stays identical, while one full cycle finishes in half the seconds — what happens if we spin 3x faster?';

    return {
      provider: 'offline-demo',
      model: 'offline-scripted-tutor',
      reply,
      toolCalls: [
        { name: 'set_stage', args: { stage: 'experiment' } },
        { name: 'set_playback_speed', args: { speed: 2, showBaselineGhost: true } },
        {
          name: 'highlight_feature',
          args: { kind: 'period-comparison', annotation: '2x speed = 2 cycles per ghost cycle' },
        },
        {
          name: 'record_assessment_signal',
          args: {
            objectiveId: 'inverse_B_T_relationship',
            signal: isAskingWhy ? 'emerging' : 'developing',
            evidenceSummary: `Student asked/commented on doubling B and halving T: "${req.message.slice(0, 120)}"`,
          },
        },
      ],
      latencyMs,
    };
  }

  if (/(faster|speed|b\b).*(taller|higher|amplitude|peak)/.test(text)) {
    return {
      provider: 'offline-demo',
      model: 'offline-scripted-tutor',
      reply:
        'Let’s test that hypothesis live at 2x speed with the original ghost behind it. Compare the tops of both waves — did the peak actually climb higher, or did the circle’s radius stay fixed?',
      toolCalls: [
        { name: 'set_stage', args: { stage: 'experiment' } },
        { name: 'set_playback_speed', args: { speed: 2, showBaselineGhost: true } },
        { name: 'highlight_feature', args: { kind: 'amplitude', annotation: 'Same peak height' } },
        {
          name: 'record_assessment_signal',
          args: {
            objectiveId: 'angular_speed_vs_period',
            signal: 'misconception_detected',
            evidenceSummary: `Student thought faster spin increases height: "${req.message.slice(0, 120)}"`,
            misconception: 'Confusing angular speed B with amplitude A',
          },
        },
      ],
      latencyMs,
    };
  }

  if (/(triangle|zig\s*zag|straight|sharp|dot|cluster|bunch|slow|top|bottom)/.test(text)) {
    return {
      provider: 'offline-demo',
      model: 'offline-scripted-tutor',
      reply:
        'I’ve slowed the replay down with equal-time strobe dots. Why do you think the dots crowd together near the very top and bottom, yet stretch wide apart in the middle?',
      toolCalls: [
        { name: 'set_stage', args: { stage: 'cluster' } },
        { name: 'toggle_visual_layer', args: { layer: 'showStrobeDots', visible: true } },
        { name: 'set_playback_speed', args: { speed: 0.5 } },
        {
          name: 'highlight_feature',
          args: { kind: 'extrema-clustering', annotation: 'Dots bunch near top & bottom' },
        },
        { name: 'control_playback', args: { action: 'replay' } },
      ],
      latencyMs,
    };
  }

  if (/(amplitude|radius|\ba\b|taller|bigger circle)/.test(text)) {
    return {
      provider: 'offline-demo',
      model: 'offline-scripted-tutor',
      reply:
        'Let’s scale the radius up to 1.5x while keeping the original ghost visible. Which distance on the graph stretched, and did the time for one full cycle change at all?',
      toolCalls: [
        { name: 'set_stage', args: { stage: 'experiment' } },
        { name: 'set_math_parameters', args: { amplitudeScale: 1.5, showBaselineGhost: true } },
        { name: 'highlight_feature', args: { kind: 'amplitude', annotation: 'Amplitude A = radius' } },
      ],
      latencyMs,
    };
  }

  if (/(shift|midline|hub|\bd\b|move up|higher up|lift)/.test(text)) {
    return {
      provider: 'offline-demo',
      model: 'offline-scripted-tutor',
      reply:
        'I’ve raised the wheel hub height D against the baseline ghost. Notice how the midline moves — did the wave stretch taller, or did every point shift up by the exact same amount?',
      toolCalls: [
        { name: 'set_stage', args: { stage: 'experiment' } },
        { name: 'set_math_parameters', args: { verticalShiftOffset: 0.5, showBaselineGhost: true } },
        { name: 'highlight_feature', args: { kind: 'vertical-shift', annotation: 'Hub height shifts by D' } },
      ],
      latencyMs,
    };
  }

  if (/(unspool|sine|curve|3d|helix|graph)/.test(text)) {
    const wantsHelix = /(3d|helix|spiral)/.test(text);
    return {
      provider: 'offline-demo',
      model: 'offline-scripted-tutor',
      reply: wantsHelix
        ? 'Here is the 3D helix view — the ball spins in a circle while time pulls it forward. What shape do you see when you look at that spiral strictly from the side?'
        : 'Watch the vertical height unspool across time onto the graph. Where is the curve steepest, and where is it almost completely flat?',
      toolCalls: wantsHelix
        ? [{ name: 'set_camera_perspective', args: { perspective: '3d-helix' } }]
        : [
            { name: 'set_stage', args: { stage: 'construct' } },
            { name: 'animate_graph_construction', args: { targetProgress: 1, durationMs: 2200 } },
          ],
      latencyMs,
    };
  }

  return {
    provider: 'offline-demo',
    model: 'offline-scripted-tutor',
    reply:
      'Great observation — look closely at the ball’s vertical motion right now. Where does its height seem to change the fastest, and where does it briefly pause?',
    toolCalls: [
      { name: 'toggle_visual_layer', args: { layer: 'showVerticalProjection', visible: true } },
      { name: 'highlight_feature', args: { kind: 'midpoint-spread', annotation: 'Compare middle vs top' } },
    ],
    latencyMs,
  };
}

/**
 * Execute one text-mode tutoring turn with Gemini 4 Hydrogen + full function calling,
 * automatically falling back to the scripted offline responder if GEMINI_API_KEY is unset.
 */
export async function runTextTutorTurn(req: TextTutorTurnRequest): Promise<TextTutorTurnResponse> {
  const startedAt = Date.now();
  const cfg = getServerConfig();

  if (!cfg.geminiApiKey) {
    return runOfflineTutorTurn(req, Date.now() - startedAt);
  }

  const ai = new GoogleGenAI({
    apiKey: cfg.geminiApiKey,
    httpOptions: { apiVersion: cfg.liveApiVersion },
  });

  const contents: Content[] = [];
  for (const h of (req.history ?? []).slice(-10)) {
    contents.push({
      role: h.role,
      parts: [{ text: h.text }],
    });
  }

  const contextTurn = buildContextContentTurn(req.context, {
    trigger: req.keyframeTrigger,
    keyframeJpegBase64: req.keyframeJpegBase64,
    note: `Student message: "${req.message.trim()}"\n(Include your concise 1–2 sentence Socratic text reply alongside any canvas tool calls in this turn.)`,
  });
  contents.push(contextTurn);

  const response = await ai.models.generateContent({
    model: cfg.textTutorModel,
    contents,
    config: {
      systemInstruction: TUTOR_SYSTEM_INSTRUCTION,
      tools: [{ functionDeclarations: TUTOR_TOOL_DECLARATIONS }],
      thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
      temperature: 0.5,
      maxOutputTokens: 2048,
    },
  });

  const validatedToolCalls: TutorToolCall[] = [];
  for (const fc of response.functionCalls ?? []) {
    if (!fc.name) continue;
    const parsed = parseTutorToolCall(fc.name, fc.args);
    if (parsed) {
      validatedToolCalls.push(parsed);
    }
  }

  // Extract non-thought text parts cleanly without triggering SDK mixed-parts warning
  const parts = response.candidates?.[0]?.content?.parts ?? [];
  let reply = parts
    .filter((p) => typeof p.text === 'string' && !p.thought)
    .map((p) => p.text)
    .join(' ')
    .trim();

  if (!reply && validatedToolCalls.length > 0) {
    const speedCall = validatedToolCalls.find((c) => c.name === 'set_playback_speed');
    if (speedCall && speedCall.name === 'set_playback_speed') {
      reply = `I’ve switched the playback to ${speedCall.args.speed}×${speedCall.args.showBaselineGhost ? ' with the 1× ghost overlay' : ''} — compare the peaks and how long one full cycle takes now!`;
    } else {
      reply = 'Take a look at what just updated on the canvas — what pattern stands out to you first?';
    }
  }

  return {
    provider: 'gemini-4-hydrogen',
    model: cfg.textTutorModel,
    reply,
    toolCalls: validatedToolCalls,
    latencyMs: Date.now() - startedAt,
  };
}

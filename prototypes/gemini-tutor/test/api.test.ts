import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../server/app.js';
import { buildLiveConnectConfig, translateLiveServerMessage } from '../server/liveTransport.js';
import { makeSampleContext } from './fixtures.js';

describe('Express API & Live transport', () => {
  const originalKey = process.env.GEMINI_API_KEY;

  beforeEach(() => {
    delete process.env.GEMINI_API_KEY;
  });

  afterEach(() => {
    if (originalKey !== undefined) {
      process.env.GEMINI_API_KEY = originalKey;
    } else {
      delete process.env.GEMINI_API_KEY;
    }
  });

  it('GET /api/health reports models, transports, and 12 registered tools', async () => {
    const app = createApp();
    const res = await request(app).get('/api/health');

    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
    expect(res.body.geminiConfigured).toBe(false);
    expect(res.body.toolCount).toBe(12);
    expect(res.body.models).toEqual({
      live: 'gemini-4-live',
      decision: 'models/gemini-decision-1',
      textTutor: 'gemini-4-hydrogen',
    });
  });

  it('POST /api/tutor/turn responds with Socratic demo guidance and valid toolCalls when offline', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/tutor/turn')
      .send({
        message: 'Why does the period become half when B doubles?',
        context: makeSampleContext(),
      });

    expect(res.status).toBe(200);
    expect(res.body.provider).toBe('offline-demo');
    expect(res.body.reply).toContain('ghost');
    expect(Array.isArray(res.body.toolCalls)).toBe(true);
    expect(res.body.toolCalls.some((c: { name: string }) => c.name === 'set_playback_speed')).toBe(true);
    expect(res.body.toolCalls.some((c: { name: string }) => c.name === 'highlight_feature')).toBe(true);
  });

  it('POST /api/assess returns provisional rubric assessment and PedagogicalDecision when offline', async () => {
    const app = createApp();
    const res = await request(app)
      .post('/api/assess')
      .send({
        utterance: 'Spinning faster makes the amplitude taller!',
        context: makeSampleContext(),
      });

    expect(res.status).toBe(200);
    expect(res.body.provider).toBe('offline-heuristic');
    expect(res.body.decision.nextAction).toBe('compare_double_speed');
    expect(res.body.detectedMisconceptions[0].id).toBe('misc_b_amplitude');
  });

  it('POST /api/live/token returns 503 with helpful hint when GEMINI_API_KEY is unset', async () => {
    const app = createApp();
    const res = await request(app).post('/api/live/token').send({});

    expect(res.status).toBe(503);
    expect(res.body.error).toContain('GEMINI_API_KEY');
  });

  it('buildLiveConnectConfig locks AUDIO modality, compression, resumption, all 12 tools, and omits thinkingConfig', () => {
    const cfg = buildLiveConnectConfig({ initialContext: makeSampleContext() });
    expect(cfg.responseModalities).toEqual(['AUDIO']);
    expect(cfg.contextWindowCompression).toEqual({ slidingWindow: {} });
    expect(cfg.sessionResumption).toEqual({});
    expect(cfg.thinkingConfig).toBeUndefined();
    expect(cfg.tools).toHaveLength(1);
    const decls = (cfg.tools?.[0] as { functionDeclarations?: unknown[] })?.functionDeclarations;
    expect(decls).toHaveLength(12);
  });

  it('translateLiveServerMessage extracts audio, barge-in interruption, and validated tool calls', () => {
    const events = translateLiveServerMessage({
      serverContent: {
        interrupted: true,
        modelTurn: {
          parts: [{ inlineData: { data: 'AAAA', mimeType: 'audio/pcm;rate=24000' } }],
        },
        outputTranscription: { text: 'Look at the ghost wave.' },
        turnComplete: true,
      },
      toolCall: {
        functionCalls: [
          { id: 'call-1', name: 'set_playback_speed', args: { speed: 2, showBaselineGhost: true } },
          { id: 'call-2', name: 'set_stage', args: { stage: 'not_real' } },
        ],
      },
    } as never);

    expect(events.some((e) => e.type === 'interrupted')).toBe(true);
    expect(events.some((e) => e.type === 'audio' && e.dataBase64 === 'AAAA')).toBe(true);
    expect(events.some((e) => e.type === 'output_transcript')).toBe(true);
    const tc = events.find((e) => e.type === 'tool_call');
    expect(tc && tc.type === 'tool_call' && tc.calls[0].valid).toBe(true);
    expect(tc && tc.type === 'tool_call' && tc.calls[1].valid).toBe(false);
  });
});

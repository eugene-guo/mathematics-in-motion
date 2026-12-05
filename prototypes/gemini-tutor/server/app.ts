import cors from 'cors';
import express, { type Express } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { AppContextSnapshot } from '../../../shared/contracts.js';
import { evaluateStudentUnderstanding } from './assessmentEngine.js';
import { getServerConfig } from './env.js';
import { mintLiveEphemeralToken } from './liveTransport.js';
import { runTextTutorTurn } from './textTutor.js';
import { TUTOR_TOOL_DECLARATIONS } from './tutorConfig.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const assessBodySchema = z.object({
  utterance: z.string().min(1).max(2000),
  context: z.record(z.unknown()),
  recentTurns: z
    .array(z.object({ role: z.enum(['student', 'tutor']), text: z.string() }))
    .max(20)
    .optional(),
});

const tutorTurnBodySchema = z.object({
  message: z.string().min(1).max(2000),
  context: z.record(z.unknown()),
  history: z
    .array(z.object({ role: z.enum(['user', 'model']), text: z.string() }))
    .max(20)
    .optional(),
  keyframeJpegBase64: z.string().max(500_000).optional(),
  keyframeTrigger: z
    .enum([
      'prediction_submitted',
      'stage_transition',
      'capture_completed',
      'manual_check',
      'playback_tick',
      'slider_drag',
    ])
    .optional(),
});

const liveTokenBodySchema = z
  .object({
    voiceName: z.string().min(1).max(60).optional(),
    initialContext: z.record(z.unknown()).optional(),
    resumptionHandle: z.string().min(1).max(512).optional(),
  })
  .optional();

export function createApp(): Express {
  const cfg = getServerConfig();
  const app = express();

  app.use(cors({ origin: cfg.corsOrigin }));
  app.use(express.json({ limit: '2mb' }));

  // Serve browser client bundle & minimal test harness from `public/`
  const publicDirs = [
    path.resolve(__dirname, '../public'), // when running from server/ via tsx
    path.resolve(__dirname, '../../../../public'), // when running compiled from dist/prototypes/gemini-tutor/server/
  ];
  for (const dir of publicDirs) {
    app.use(express.static(dir));
  }

  /**
   * Health check for Cloud Run readiness/liveness probes + capabilities discovery.
   */
  app.get('/api/health', (_req, res) => {
    const currentCfg = getServerConfig();
    res.json({
      status: 'ok',
      service: 'math-in-motion-gemini-tutor',
      geminiConfigured: Boolean(currentCfg.geminiApiKey),
      models: {
        live: currentCfg.liveModel,
        decision: currentCfg.decisionModel,
        textTutor: currentCfg.textTutorModel,
      },
      transports: {
        ephemeralTokenEndpoint: '/api/live/token',
        wsRelayEndpoint: '/api/live',
      },
      toolCount: TUTOR_TOOL_DECLARATIONS.length,
      timestamp: new Date().toISOString(),
    });
  });

  /**
   * Expose tool declarations metadata for debugging / inspection.
   */
  app.get('/api/tools', (_req, res) => {
    res.json({
      count: TUTOR_TOOL_DECLARATIONS.length,
      tools: TUTOR_TOOL_DECLARATIONS,
    });
  });

  /**
   * Mint a short-lived ephemeral token locking `gemini-4-live`, pedagogical system
   * instruction, and all 12 tools server-side for direct browser ↔ Gemini Live audio.
   */
  app.post('/api/live/token', async (req, res) => {
    const parsed = liveTokenBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid request body', details: parsed.error.flatten() });
      return;
    }

    const currentCfg = getServerConfig();
    if (!currentCfg.geminiApiKey) {
      res.status(503).json({
        error: 'GEMINI_API_KEY is not configured on the server.',
        hint: 'Add GEMINI_API_KEY to repo root .env or Cloud Run environment variables, or use POST /api/tutor/turn for offline demo mode.',
      });
      return;
    }

    try {
      const tokenResult = await mintLiveEphemeralToken({
        voiceName: parsed.data?.voiceName,
        initialContext: parsed.data?.initialContext as AppContextSnapshot | undefined,
        resumptionHandle: parsed.data?.resumptionHandle,
      });

      res.json({
        token: tokenResult.token,
        model: tokenResult.model,
        apiVersion: tokenResult.apiVersion,
        expireTime: tokenResult.expireTime,
        newSessionExpireTime: tokenResult.newSessionExpireTime,
      });
    } catch (err) {
      res.status(502).json({
        error: 'Failed to mint Gemini Live ephemeral token.',
        details: err instanceof Error ? err.message : String(err),
      });
    }
  });

  /**
   * Adaptive Assessment & Pedagogical Decision Engine.
   * Uses Gemini Decisions API (`gemini-decision-1`) in one ~200ms zero-output-token pass,
   * with fallback to `gemini-4-hydrogen` structured JSON or deterministic offline rubric.
   */
  app.post('/api/assess', async (req, res) => {
    const parsed = assessBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid assessment payload', details: parsed.error.flatten() });
      return;
    }

    try {
      const result = await evaluateStudentUnderstanding({
        utterance: parsed.data.utterance,
        context: parsed.data.context as unknown as AppContextSnapshot,
        recentTurns: parsed.data.recentTurns,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: 'Assessment engine failed.',
        details: err instanceof Error ? err.message : String(err),
      });
    }
  });

  /**
   * Text-mode tutoring with full Gemini function calling (`gemini-4-hydrogen`),
   * plus deterministic scripted demo fallback when GEMINI_API_KEY is unset.
   */
  app.post('/api/tutor/turn', async (req, res) => {
    const parsed = tutorTurnBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ error: 'Invalid tutor turn payload', details: parsed.error.flatten() });
      return;
    }

    try {
      const result = await runTextTutorTurn({
        message: parsed.data.message,
        context: parsed.data.context as unknown as AppContextSnapshot,
        history: parsed.data.history,
        keyframeJpegBase64: parsed.data.keyframeJpegBase64,
        keyframeTrigger: parsed.data.keyframeTrigger,
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({
        error: 'Text tutor turn failed.',
        details: err instanceof Error ? err.message : String(err),
      });
    }
  });

  return app;
}

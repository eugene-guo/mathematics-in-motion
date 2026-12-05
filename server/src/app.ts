import cors from 'cors';
import express, { type Express } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import type { AppContextSnapshot } from '../../shared/contracts.js';
import { evaluateStudentUnderstanding } from './assessmentEngine.js';
import { getServerConfig } from './env.js';
import { mintLiveEphemeralToken } from './liveTransport.js';
import { runTextTutorTurn } from './textTutor.js';
import {
  ALLOWED_LIVE_VOICES,
  TUTOR_TOOL_DECLARATIONS,
  appContextSnapshotSchema,
} from './tutorConfig.js';

const assessBodySchema = z.object({
  utterance: z.string().min(1).max(2000),
  context: appContextSnapshotSchema,
  recentTurns: z
    .array(z.object({ role: z.enum(['student', 'tutor']), text: z.string().max(1000) }))
    .max(20)
    .optional(),
});

const tutorTurnBodySchema = z.object({
  message: z.string().min(1).max(2000),
  context: appContextSnapshotSchema,
  history: z
    .array(z.object({ role: z.enum(['user', 'model']), text: z.string().max(1000) }))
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
    voiceName: z.enum(ALLOWED_LIVE_VOICES).optional(),
    initialContext: appContextSnapshotSchema.optional(),
    resumptionHandle: z.string().min(1).max(512).optional(),
  })
  .optional();

function formatServerError(err: unknown): { details?: string } {
  if (process.env.NODE_ENV === 'production') {
    return {};
  }
  return { details: err instanceof Error ? err.message : String(err) };
}

export interface CreateAppOptions {
  clientDistDir?: string;
}

export function createApp(options: CreateAppOptions = {}): Express {
  const cfg = getServerConfig();
  const clientDistDir = options.clientDistDir ?? cfg.clientDistDir;
  const app = express();

  app.disable('x-powered-by');
  app.use(cors({ origin: cfg.corsOrigin }));
  app.use(express.json({ limit: '2mb' }));

  // Cloud Run & WebRTC/Webcam/Mic security headers
  app.use((_req, res, next) => {
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self)');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    next();
  });

  /**
   * Health check for Cloud Run readiness/liveness probes.
   */
  app.get('/api/health', (_req, res) => {
    const currentCfg = getServerConfig();
    res.json({
      status: 'ok',
      service: 'math-in-motion-server',
      geminiConfigured: Boolean(currentCfg.geminiApiKey),
      models: {
        live: currentCfg.liveModel,
        decisions: currentCfg.decisionModel,
        text: currentCfg.textTutorModel,
      },
      transports: {
        ephemeralTokenEndpoint: '/api/live/token',
        wsRelayEndpoints: ['/api/live', '/ws/live'],
      },
      toolCount: TUTOR_TOOL_DECLARATIONS.length,
      timestamp: new Date().toISOString(),
    });
  });

  /**
   * Frontend capability discovery — NEVER exposes GEMINI_API_KEY.
   */
  app.get('/api/config', (_req, res) => {
    const currentCfg = getServerConfig();
    const hasApiKey = Boolean(currentCfg.geminiApiKey);
    res.json({
      hasApiKey,
      mode: hasApiKey ? 'live' : 'demo',
      models: {
        live: currentCfg.liveModel,
        decisions: currentCfg.decisionModel,
        text: currentCfg.textTutorModel,
      },
    });
  });

  /**
   * Expose registered Gemini tool declarations for inspection.
   */
  app.get('/api/tools', (_req, res) => {
    res.json({
      count: TUTOR_TOOL_DECLARATIONS.length,
      tools: TUTOR_TOOL_DECLARATIONS,
    });
  });

  /**
   * Mint a short-lived ephemeral token locking `gemini-4-live`, Socratic
   * system instruction, and all 12 tools server-side for direct browser audio.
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
      console.error('[api/live/token] error:', err);
      res.status(502).json({
        error: 'Failed to mint Gemini Live ephemeral token.',
        ...formatServerError(err),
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
      console.error('[api/assess] error:', err);
      res.status(500).json({
        error: 'Assessment engine failed.',
        ...formatServerError(err),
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
      console.error('[api/tutor/turn] error:', err);
      res.status(500).json({
        error: 'Text tutor turn failed.',
        ...formatServerError(err),
      });
    }
  });

  /**
   * Local-only capture telemetry debug sink (strictly disabled in production Cloud Run).
   */
  app.post('/api/debug/capture', (req, res) => {
    if (process.env.NODE_ENV === 'production') {
      res.status(404).json({ ok: false, error: 'Debug telemetry disabled in production.' });
      return;
    }

    try {
      const telemetryPath =
        '/Users/eugeneguoyoujun/.gemini/antigravity/brain/2aedc93b-ea20-4db2-934b-977e47390dc9/scratch/last-capture-telemetry.json';
      fs.mkdirSync(path.dirname(telemetryPath), { recursive: true });
      const payload = {
        receivedAtIso: new Date().toISOString(),
        ...(typeof req.body === 'object' && req.body !== null ? req.body : { raw: req.body }),
      };
      fs.writeFileSync(telemetryPath, JSON.stringify(payload, null, 2), 'utf8');
      res.json({ ok: true });
    } catch (err) {
      console.error('[api/debug/capture] error:', err);
      res.status(500).json({ ok: false, error: 'Failed to write capture telemetry.' });
    }
  });

  // Explicit route ensuring AudioWorklet script always serves with application/javascript MIME type
  app.get('/pcmCaptureWorklet.js', (_req, res, next) => {
    const workletPath = path.join(clientDistDir, 'pcmCaptureWorklet.js');
    if (fs.existsSync(workletPath)) {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=300');
      res.sendFile(workletPath);
      return;
    }
    next();
  });

  // Serve built Vite frontend assets from `../client/dist`
  app.use(
    express.static(clientDistDir, {
      index: 'index.html',
      setHeaders: (res, filePath) => {
        if (filePath.endsWith('.js') || filePath.endsWith('.mjs')) {
          res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        }
      },
    }),
  );

  // SPA fallback to index.html for client-side routes (never intercepts /api/* or /ws/*)
  app.use((req, res, next) => {
    if (
      req.method !== 'GET' ||
      req.path.startsWith('/api/') ||
      req.path === '/api' ||
      req.path.startsWith('/ws/')
    ) {
      next();
      return;
    }

    const indexPath = path.join(clientDistDir, 'index.html');
    if (fs.existsSync(indexPath)) {
      res.sendFile(indexPath);
      return;
    }

    res.status(404).json({
      error: 'Frontend build not found.',
      hint: 'Build client/ (`npm run build`) so client/dist/index.html is present.',
    });
  });

  return app;
}

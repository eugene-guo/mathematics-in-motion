import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { AppContextSnapshot } from '../../shared/contracts.js';
import { createApp } from '../src/app.js';
import { getServerConfig } from '../src/env.js';

const sampleContext: AppContextSnapshot = {
  experimentModule: 'rotation',
  stage: 'experiment',
  visualState: {
    stage: 'experiment',
    isPlaying: true,
    currentTimeSec: 1.2,
    playbackSpeed: 1,
    unspoolProgress: 1,
    layers: {
      showTrajectory: true,
      showVerticalProjection: true,
      showStrobeDots: true,
      showVelocityVector: false,
      showSineCurve: true,
      showFittedModel: true,
      showStudentPrediction: false,
      showAngularGauge: true,
      showSlopeProbe: false,
      showBaselineGhostOverlay: false,
    },
    simOverrides: {
      amplitudeScale: 1,
      verticalShiftOffset: 0,
      phaseOffsetRad: 0,
    },
    angleUnit: 'rad',
    perspective: '2d-front',
    highlight: { kind: 'none' },
  },
  activeTrialSummary: {
    id: 'smoke-standard',
    label: 'Standard Circular Spin',
    source: 'measured',
    durationSec: 6.0,
    amplitude: 1.0,
    angularSpeedRadPerSec: Math.PI,
    periodSec: 2.0,
    verticalShift: 0,
    effectiveAngularSpeed: Math.PI,
    effectivePeriodSec: 2.0,
    rSquared: 0.996,
  },
  hasStudentPrediction: true,
  studentPredictionShapeSummary: 'triangular zigzag sketch',
  assessments: {
    vertical_projection: {
      objectiveId: 'vertical_projection',
      signal: 'demonstrated',
      evidenceSummary: 'Isolated vertical height',
      detectedMisconceptions: [],
      updatedAtIso: new Date().toISOString(),
    },
    dot_clustering: {
      objectiveId: 'dot_clustering',
      signal: 'not_observed',
      evidenceSummary: '',
      detectedMisconceptions: [],
      updatedAtIso: new Date().toISOString(),
    },
    sine_curve_shape: {
      objectiveId: 'sine_curve_shape',
      signal: 'not_observed',
      evidenceSummary: '',
      detectedMisconceptions: [],
      updatedAtIso: new Date().toISOString(),
    },
    amplitude_A: {
      objectiveId: 'amplitude_A',
      signal: 'not_observed',
      evidenceSummary: '',
      detectedMisconceptions: [],
      updatedAtIso: new Date().toISOString(),
    },
    vertical_translation_C: {
      objectiveId: 'vertical_translation_C',
      signal: 'not_observed',
      evidenceSummary: '',
      detectedMisconceptions: [],
      updatedAtIso: new Date().toISOString(),
    },
    angular_speed_vs_period: {
      objectiveId: 'angular_speed_vs_period',
      signal: 'not_observed',
      evidenceSummary: '',
      detectedMisconceptions: [],
      updatedAtIso: new Date().toISOString(),
    },
    inverse_B_T_relationship: {
      objectiveId: 'inverse_B_T_relationship',
      signal: 'not_observed',
      evidenceSummary: '',
      detectedMisconceptions: [],
      updatedAtIso: new Date().toISOString(),
    },
  },
  recentEvents: ['loaded demo-standard', 'entered stage experiment'],
};

async function main() {
  const cfg = getServerConfig();
  if (!cfg.geminiApiKey) {
    console.error('[smoke:live] FAIL: GEMINI_API_KEY is not set in root .env or environment.');
    process.exit(1);
  }

  const targetBaseUrl = process.env.SMOKE_BASE_URL?.replace(/\/$/, '');
  let server: http.Server | null = null;
  let baseUrl = targetBaseUrl ?? '';

  if (!baseUrl) {
    const app = createApp();
    server = http.createServer(app);
    await new Promise<void>((resolve) => server!.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as AddressInfo).port;
    baseUrl = `http://127.0.0.1:${port}`;
  }

  const failures: string[] = [];

  try {
    // 1. GET /api/config
    const cfgRes = await fetch(`${baseUrl}/api/config`);
    const cfgJson = (await cfgRes.json()) as Record<string, unknown>;
    console.log(
      `[smoke:live] 1/4 GET /api/config -> HTTP ${cfgRes.status} | mode=${cfgJson.mode} hasApiKey=${cfgJson.hasApiKey} models=${JSON.stringify(cfgJson.models)}`,
    );
    if (!cfgRes.ok || cfgJson.hasApiKey !== true || cfgJson.mode !== 'live') {
      failures.push(`GET /api/config failed: ${JSON.stringify(cfgJson)}`);
    }

    // 2. POST /api/live/token (Gemini 4 Live ephemeral token minting)
    const t0 = Date.now();
    const tokenRes = await fetch(`${baseUrl}/api/live/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ voiceName: 'Aoede', initialContext: sampleContext }),
    });
    const tokenJson = (await tokenRes.json()) as Record<string, unknown>;
    const tokenMs = Date.now() - t0;
    const tokenPrefix =
      typeof tokenJson.token === 'string' ? `${tokenJson.token.slice(0, 16)}...` : 'none';
    console.log(
      `[smoke:live] 2/4 POST /api/live/token -> HTTP ${tokenRes.status} (${tokenMs}ms) | model=${tokenJson.model} apiVersion=${tokenJson.apiVersion} token=${tokenPrefix}`,
    );
    if (!tokenRes.ok || typeof tokenJson.token !== 'string' || !tokenJson.token.startsWith('auth_tokens/')) {
      failures.push(`POST /api/live/token failed: ${JSON.stringify(tokenJson)}`);
    }

    // 3. POST /api/assess (Gemini Decisions API `gemini-decision-1`)
    const t1 = Date.now();
    const assessRes = await fetch(`${baseUrl}/api/assess`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        utterance: 'If I double B and spin it twice as fast, I think the wave gets taller and period gets longer.',
        context: sampleContext,
      }),
    });
    const assessJson = (await assessRes.json()) as {
      provider?: string;
      latencyMs?: number;
      detectedMisconceptions?: Array<{ id: string; probability: number }>;
      decision?: { nextAction: string; recommendedStage: string };
    };
    console.log(
      `[smoke:live] 3/4 POST /api/assess -> HTTP ${assessRes.status} (${Date.now() - t1}ms) | provider=${assessJson.provider} action=${assessJson.decision?.nextAction} stage=${assessJson.decision?.recommendedStage} misconceptions=${JSON.stringify(assessJson.detectedMisconceptions?.map((m) => `${m.id}:${m.probability.toFixed(2)}`))}`,
    );
    if (!assessRes.ok || assessJson.provider !== 'gemini-decisions') {
      failures.push(`POST /api/assess did not use gemini-decisions: ${JSON.stringify(assessJson)}`);
    }

    // 4. POST /api/tutor/turn (Gemini 4 Hydrogen with function calling)
    const t2 = Date.now();
    const turnRes = await fetch(`${baseUrl}/api/tutor/turn`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Why does the period become half when B doubles? Show me on the graph!',
        context: sampleContext,
      }),
    });
    const turnJson = (await turnRes.json()) as {
      provider?: string;
      model?: string;
      reply?: string;
      toolCalls?: Array<{ name: string; args: unknown }>;
    };
    console.log(
      `[smoke:live] 4/4 POST /api/tutor/turn -> HTTP ${turnRes.status} (${Date.now() - t2}ms) | provider=${turnJson.provider} model=${turnJson.model} tools=${JSON.stringify(turnJson.toolCalls?.map((c) => c.name))} reply="${(turnJson.reply ?? '').slice(0, 140)}"`,
    );
    if (!turnRes.ok || turnJson.provider !== 'gemini-4-hydrogen' || !turnJson.reply) {
      failures.push(`POST /api/tutor/turn failed: ${JSON.stringify(turnJson)}`);
    }
  } finally {
    if (server) {
      await new Promise<void>((resolve) => server!.close(() => resolve()));
    }
  }

  if (failures.length > 0) {
    console.error('[smoke:live] FAILURES:\n - ' + failures.join('\n - '));
    process.exit(1);
  }

  console.log('[smoke:live] ALL 4 LIVE GEMINI 4 CHECKS PASSED!');
}

main().catch((err) => {
  console.error('[smoke:live] Fatal error:', err);
  process.exit(1);
});

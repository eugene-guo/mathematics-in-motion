import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Load GEMINI_API_KEY from repo root `.env` (works both from `server/` via tsx
 * and compiled `dist/prototypes/gemini-tutor/server/`), without overriding
 * environment variables already injected by Cloud Run or the shell.
 */
const candidateEnvPaths = [
  path.resolve(__dirname, '../../../../.env'), // from prototypes/gemini-tutor/server/
  path.resolve(__dirname, '../../../../../../../.env'), // from dist/prototypes/gemini-tutor/server/
  path.resolve(process.cwd(), '../../.env'), // cwd = prototypes/gemini-tutor
  path.resolve(process.cwd(), '.env'),
];

for (const envPath of candidateEnvPaths) {
  dotenv.config({ path: envPath, override: false });
}

export interface TutorServerConfig {
  port: number;
  geminiApiKey: string | undefined;
  liveModel: string;
  liveApiVersion: string;
  decisionModel: string;
  decisionApiVersion: string;
  textTutorModel: string;
  corsOrigin: string;
  ephemeralTokenTtlMinutes: number;
  ephemeralNewSessionTtlSeconds: number;
}

export function getServerConfig(): TutorServerConfig {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || undefined;
  return {
    port: Number(process.env.PORT ?? 8080),
    geminiApiKey: apiKey && apiKey !== 'your_api_key_here' ? apiKey : undefined,
    liveModel: process.env.GEMINI_LIVE_MODEL ?? 'gemini-4-live',
    liveApiVersion: process.env.GEMINI_LIVE_API_VERSION ?? 'v1beta',
    decisionModel: process.env.GEMINI_DECISION_MODEL ?? 'models/gemini-decision-1',
    decisionApiVersion: process.env.GEMINI_DECISION_API_VERSION ?? 'v1beta',
    textTutorModel: process.env.GEMINI_TEXT_MODEL ?? 'gemini-4-hydrogen',
    corsOrigin: process.env.CORS_ORIGIN ?? '*',
    ephemeralTokenTtlMinutes: Number(process.env.LIVE_TOKEN_TTL_MINUTES ?? 30),
    ephemeralNewSessionTtlSeconds: Number(process.env.LIVE_NEW_SESSION_TTL_SECONDS ?? 120),
  };
}

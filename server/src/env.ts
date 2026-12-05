import dotenv from 'dotenv';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Resolve repo root reliably whether executed via:
 * - `tsx src/index.ts` (`__dirname` = `<repo>/server/src`)
 * - `node dist/server/src/index.js` (`__dirname` = `<repo>/server/dist/server/src`)
 * - Docker container `/app/server/dist/server/src/index.js`
 */
export function resolveRepoRoot(): string {
  const candidates = [
    path.resolve(__dirname, '../..'), // from server/src
    path.resolve(__dirname, '../../../..'), // from server/dist/server/src
    path.resolve(process.cwd(), '..'), // cwd = server/
    process.cwd(),
  ];

  for (const dir of candidates) {
    if (
      fs.existsSync(path.join(dir, 'shared', 'contracts.ts')) ||
      fs.existsSync(path.join(dir, 'client', 'dist')) ||
      fs.existsSync(path.join(dir, '.env'))
    ) {
      return dir;
    }
  }

  return candidates[0];
}

// Load repo root `.env` without overriding environment variables set by Cloud Run or shell.
const repoRoot = resolveRepoRoot();
const candidateEnvPaths = [
  path.join(repoRoot, '.env'),
  path.resolve(repoRoot, '../..', '.env'), // when running inside .worktrees/<name>/
  path.resolve(process.cwd(), '..', '.env'),
  path.resolve(process.cwd(), '.env'),
];

for (const envPath of candidateEnvPaths) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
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
  clientDistDir: string;
  /** Local-only debug sink file, kept inside the repo (gitignored), never in a shared temp folder. */
  debugCapturePath: string;
  ephemeralTokenTtlMinutes: number;
  ephemeralNewSessionTtlSeconds: number;
}

export function resolveClientDistDir(): string {
  if (process.env.CLIENT_DIST_DIR) {
    return path.resolve(process.env.CLIENT_DIST_DIR);
  }
  const root = resolveRepoRoot();
  const candidates = [
    path.join(root, 'client', 'dist'),
    path.resolve(__dirname, '../../..', 'client', 'dist'),
    path.resolve(__dirname, '../../../../..', 'client', 'dist'),
    path.resolve(process.cwd(), '..', 'client', 'dist'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      return candidate;
    }
  }
  return candidates[0];
}

export function getServerConfig(): TutorServerConfig {
  const apiKey = process.env.GEMINI_API_KEY?.trim() || undefined;
  return {
    port: Number(process.env.PORT) || 8080,
    geminiApiKey: apiKey && apiKey !== 'your_api_key_here' ? apiKey : undefined,
    liveModel: process.env.GEMINI_LIVE_MODEL?.trim() || 'gemini-4-live',
    liveApiVersion: process.env.GEMINI_LIVE_API_VERSION?.trim() || 'v1beta',
    decisionModel: process.env.GEMINI_DECISION_MODEL?.trim() || 'gemini-decision-1',
    decisionApiVersion: process.env.GEMINI_DECISION_API_VERSION?.trim() || 'v1beta',
    textTutorModel: process.env.GEMINI_TEXT_MODEL?.trim() || 'gemini-4-hydrogen',
    corsOrigin: process.env.CORS_ORIGIN?.trim() || '*',
    clientDistDir: resolveClientDistDir(),
    debugCapturePath: path.join(repoRoot, '.debug', 'last-capture-telemetry.json'),
    ephemeralTokenTtlMinutes: Number(process.env.LIVE_TOKEN_TTL_MINUTES) || 30,
    ephemeralNewSessionTtlSeconds: Number(process.env.LIVE_NEW_SESSION_TTL_SECONDS) || 120,
  };
}

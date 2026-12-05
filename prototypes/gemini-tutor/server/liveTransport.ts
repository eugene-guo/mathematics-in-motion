import {
  GoogleGenAI,
  Modality,
  type LiveConnectConfig,
  type LiveServerMessage,
  type Session,
} from '@google/genai';
import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import type { AppContextSnapshot } from '../../../shared/contracts.js';
import { getServerConfig } from './env.js';
import {
  TUTOR_SYSTEM_INSTRUCTION,
  TUTOR_TOOL_DECLARATIONS,
  buildContextContentTurn,
  parseTutorToolCall,
  serializeAppContext,
  type KeyframeTrigger,
} from './tutorConfig.js';

export interface LiveSessionOptions {
  voiceName?: string;
  initialContext?: AppContextSnapshot;
  resumptionHandle?: string;
}

export interface EphemeralTokenResult {
  token: string;
  model: string;
  apiVersion: string;
  expireTime: string;
  newSessionExpireTime: string;
  liveConfig: LiveConnectConfig;
}

/**
 * Build the locked Gemini Live connection configuration for `gemini-4-live`.
 * Deliberately omits `thinkingConfig` for lowest TTFA and full tool support.
 */
export function buildLiveConnectConfig(options: LiveSessionOptions = {}): LiveConnectConfig {
  const contextSuffix = options.initialContext
    ? `\n\nINITIAL WORKSPACE STATE:\n${serializeAppContext(options.initialContext)}`
    : '';

  return {
    responseModalities: [Modality.AUDIO],
    systemInstruction: `${TUTOR_SYSTEM_INSTRUCTION}${contextSuffix}`,
    tools: [{ functionDeclarations: TUTOR_TOOL_DECLARATIONS }],
    sessionResumption: options.resumptionHandle ? { handle: options.resumptionHandle } : {},
    contextWindowCompression: { slidingWindow: {} },
    inputAudioTranscription: {},
    outputAudioTranscription: {},
    speechConfig: {
      voiceConfig: {
        prebuiltVoiceConfig: {
          voiceName: options.voiceName ?? 'Aoede',
        },
      },
    },
  };
}

/**
 * Mint a single-use ephemeral token with server-locked `liveConnectConstraints`
 * so the browser connects directly to Gemini Live without exposing GEMINI_API_KEY
 * or pinning Cloud Run WebSocket instances.
 */
export async function mintLiveEphemeralToken(
  options: LiveSessionOptions = {},
): Promise<EphemeralTokenResult> {
  const cfg = getServerConfig();
  if (!cfg.geminiApiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }

  const now = Date.now();
  const expireTime = new Date(now + cfg.ephemeralTokenTtlMinutes * 60_000).toISOString();
  const newSessionExpireTime = new Date(
    now + cfg.ephemeralNewSessionTtlSeconds * 1000,
  ).toISOString();
  const liveConfig = buildLiveConnectConfig(options);

  // Primary: configured apiVersion (default 'v1beta' per Gemini 4 Live docs);
  // Fallback: 'v1alpha' if an endpoint still gates auth_tokens on v1alpha.
  const versionCandidates =
    cfg.liveApiVersion === 'v1alpha' ? ['v1alpha'] : [cfg.liveApiVersion, 'v1alpha'];

  let lastError: unknown;
  for (const apiVersion of versionCandidates) {
    try {
      const ai = new GoogleGenAI({
        apiKey: cfg.geminiApiKey,
        httpOptions: { apiVersion },
      });

      const authToken = await ai.authTokens.create({
        config: {
          uses: 1,
          expireTime,
          newSessionExpireTime,
          liveConnectConstraints: {
            model: cfg.liveModel,
            config: liveConfig,
          },
        },
      });

      if (!authToken.name) {
        throw new Error('Gemini authTokens.create returned empty token name.');
      }

      return {
        token: authToken.name,
        model: cfg.liveModel,
        apiVersion,
        expireTime,
        newSessionExpireTime,
        liveConfig,
      };
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError instanceof Error ? lastError : new Error(String(lastError));
}

// Relay WebSocket protocol messages (optional fallback transport on WS /api/live)
export type RelayClientMessage =
  | { type: 'start'; voiceName?: string; initialContext?: AppContextSnapshot; resumptionHandle?: string }
  | { type: 'audio'; dataBase64: string; mimeType?: string }
  | { type: 'audio_end' }
  | { type: 'context'; snapshot: AppContextSnapshot; trigger?: KeyframeTrigger; keyframeJpegBase64?: string; note?: string; turnComplete?: boolean }
  | { type: 'text'; text: string }
  | { type: 'tool_response'; responses: Array<{ id?: string; name: string; response: Record<string, unknown> }> }
  | { type: 'stop' };

export type RelayServerMessage =
  | { type: 'ready'; model: string; sessionId?: string }
  | { type: 'audio'; dataBase64: string; mimeType: string }
  | { type: 'interrupted' }
  | { type: 'turn_complete' }
  | { type: 'input_transcript'; text: string; interim?: boolean }
  | { type: 'output_transcript'; text: string }
  | { type: 'tool_call'; calls: Array<{ id?: string; name: string; args: Record<string, unknown>; valid: boolean }> }
  | { type: 'tool_call_cancellation'; ids: string[] }
  | { type: 'session_resumption'; handle?: string; resumable?: boolean }
  | { type: 'go_away'; timeLeft?: string }
  | { type: 'error'; message: string };

function sendRelayJson(ws: WebSocket, payload: RelayServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

/**
 * Translates a raw `LiveServerMessage` from `@google/genai` into concise relay events.
 * Shared helper that cleanly extracts 24kHz PCM audio, barge-in interruptions,
 * transcripts, and validated tool calls.
 */
export function translateLiveServerMessage(msg: LiveServerMessage): RelayServerMessage[] {
  const out: RelayServerMessage[] = [];

  if (msg.setupComplete) {
    out.push({ type: 'ready', model: getServerConfig().liveModel, sessionId: msg.setupComplete.sessionId });
  }

  if (msg.serverContent?.interrupted) {
    out.push({ type: 'interrupted' });
  }

  const parts = msg.serverContent?.modelTurn?.parts ?? [];
  for (const part of parts) {
    if (part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/')) {
      out.push({
        type: 'audio',
        dataBase64: part.inlineData.data,
        mimeType: part.inlineData.mimeType,
      });
    }
  }

  if (msg.serverContent?.interimInputTranscription?.text) {
    out.push({
      type: 'input_transcript',
      text: msg.serverContent.interimInputTranscription.text,
      interim: true,
    });
  }

  if (msg.serverContent?.inputTranscription?.text) {
    out.push({
      type: 'input_transcript',
      text: msg.serverContent.inputTranscription.text,
      interim: false,
    });
  }

  if (msg.serverContent?.outputTranscription?.text) {
    out.push({
      type: 'output_transcript',
      text: msg.serverContent.outputTranscription.text,
    });
  }

  if (msg.toolCall?.functionCalls && msg.toolCall.functionCalls.length > 0) {
    out.push({
      type: 'tool_call',
      calls: msg.toolCall.functionCalls.map((fc) => {
        const name = fc.name ?? '';
        const parsed = parseTutorToolCall(name, fc.args);
        return {
          id: fc.id,
          name,
          args: (parsed ? parsed.args : (fc.args ?? {})) as Record<string, unknown>,
          valid: parsed !== null,
        };
      }),
    });
  }

  if (msg.toolCallCancellation?.ids && msg.toolCallCancellation.ids.length > 0) {
    out.push({ type: 'tool_call_cancellation', ids: msg.toolCallCancellation.ids });
  }

  if (msg.sessionResumptionUpdate) {
    out.push({
      type: 'session_resumption',
      handle: msg.sessionResumptionUpdate.newHandle,
      resumable: msg.sessionResumptionUpdate.resumable,
    });
  }

  if (msg.goAway) {
    out.push({ type: 'go_away', timeLeft: msg.goAway.timeLeft });
  }

  if (msg.serverContent?.turnComplete) {
    out.push({ type: 'turn_complete' });
  }

  return out;
}

/**
 * Optional bidirectional WebSocket relay on `/api/live`.
 * Useful as a seamless fallback when browsers cannot reach Gemini Live directly
 * or when debugging Live frames server-side.
 */
export function attachLiveWebSocketRelay(server: HttpServer, path = '/api/live'): WebSocketServer {
  const wss = new WebSocketServer({ server, path });

  wss.on('connection', (ws) => {
    let liveSession: Session | null = null;

    const cleanup = () => {
      if (liveSession) {
        try {
          liveSession.close();
        } catch {
          // ignore close errors
        }
        liveSession = null;
      }
    };

    ws.on('close', cleanup);
    ws.on('error', cleanup);

    ws.on('message', async (raw) => {
      let msg: RelayClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as RelayClientMessage;
      } catch {
        sendRelayJson(ws, { type: 'error', message: 'Invalid JSON frame.' });
        return;
      }

      if (msg.type === 'start') {
        cleanup();
        const cfg = getServerConfig();
        if (!cfg.geminiApiKey) {
          sendRelayJson(ws, {
            type: 'error',
            message: 'GEMINI_API_KEY is not configured; live audio unavailable (use /api/tutor/turn offline demo).',
          });
          return;
        }

        try {
          const ai = new GoogleGenAI({
            apiKey: cfg.geminiApiKey,
            httpOptions: { apiVersion: cfg.liveApiVersion },
          });

          liveSession = await ai.live.connect({
            model: cfg.liveModel,
            config: buildLiveConnectConfig({
              voiceName: msg.voiceName,
              initialContext: msg.initialContext,
              resumptionHandle: msg.resumptionHandle,
            }),
            callbacks: {
              onmessage: (serverMsg) => {
                for (const evt of translateLiveServerMessage(serverMsg)) {
                  sendRelayJson(ws, evt);
                }
              },
              onerror: (err) => {
                sendRelayJson(ws, {
                  type: 'error',
                  message: err.message || 'Gemini Live WebSocket error',
                });
              },
              onclose: () => {
                liveSession = null;
              },
            },
          });
        } catch (err) {
          sendRelayJson(ws, {
            type: 'error',
            message: err instanceof Error ? err.message : String(err),
          });
        }
        return;
      }

      if (msg.type === 'stop') {
        cleanup();
        return;
      }

      if (!liveSession) {
        sendRelayJson(ws, { type: 'error', message: 'Live session not started. Send { type: "start" } first.' });
        return;
      }

      try {
        switch (msg.type) {
          case 'audio':
            liveSession.sendRealtimeInput({
              audio: {
                data: msg.dataBase64,
                mimeType: msg.mimeType ?? 'audio/pcm;rate=16000',
              },
            });
            break;
          case 'audio_end':
            liveSession.sendRealtimeInput({ audioStreamEnd: true });
            break;
          case 'context': {
            const turn = buildContextContentTurn(msg.snapshot, {
              trigger: msg.trigger,
              keyframeJpegBase64: msg.keyframeJpegBase64,
              note: msg.note,
            });
            liveSession.sendClientContent({
              turns: [turn],
              turnComplete: msg.turnComplete ?? false,
            });
            break;
          }
          case 'text':
            liveSession.sendClientContent({
              turns: [{ role: 'user', parts: [{ text: msg.text }] }],
              turnComplete: true,
            });
            break;
          case 'tool_response':
            liveSession.sendToolResponse({
              functionResponses: msg.responses.map((r) => ({
                id: r.id,
                name: r.name,
                response: r.response,
              })),
            });
            break;
        }
      } catch (err) {
        sendRelayJson(ws, {
          type: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
      }
    });
  });

  return wss;
}

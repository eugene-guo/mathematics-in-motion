import { GoogleGenAI, Modality, type LiveServerMessage, type Session } from '@google/genai';
import type {
  AppContextSnapshot,
  AppControlAPI,
  ConceptObjectiveId,
  ObjectiveAssessment,
  PedagogicalDecision,
  TutorToolCall,
} from '../../../shared/contracts';

export type LiveTransportMode = 'ephemeral' | 'relay';

export type KeyframeTrigger =
  | 'prediction_submitted'
  | 'stage_transition'
  | 'capture_completed'
  | 'manual_check';

export type LiveConnectionState =
  | 'disconnected'
  | 'connecting'
  | 'connected'
  | 'speaking'
  | 'error';

export interface LiveAudioClientCallbacks {
  onStateChange?: (state: LiveConnectionState) => void;
  onInputTranscript?: (text: string, interim: boolean) => void;
  onOutputTranscript?: (text: string) => void;
  onToolExecuted?: (call: TutorToolCall, result: { ok: boolean; summary: string }) => void;
  onMicLevel?: (rms: number) => void;
  onInterrupted?: () => void;
  onError?: (error: Error) => void;
}

export interface LiveAudioClientOptions {
  apiBaseUrl?: string;
  transport?: LiveTransportMode;
  workletUrl?: string;
  voiceName?: string;
  appControl: AppControlAPI;
  callbacks?: LiveAudioClientCallbacks;
}

export interface TextTurnApiResult {
  provider: string;
  model: string;
  reply: string;
  toolCalls: TutorToolCall[];
  latencyMs: number;
}

export interface AssessmentApiResult {
  provider: string;
  latencyMs: number;
  updatedAssessments: Partial<Record<ConceptObjectiveId, ObjectiveAssessment>>;
  detectedMisconceptions: Array<{
    id: string;
    label: string;
    objectiveId: ConceptObjectiveId;
    probability: number;
  }>;
  decision: PedagogicalDecision;
}

/**
 * Utility: Uint8Array / ArrayBuffer -> base64 string (browser-safe, chunked).
 */
export function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

/**
 * Utility: base64 string -> Int16Array (little-endian PCM16).
 */
export function base64ToInt16Array(base64: string): Int16Array {
  const binary = atob(base64);
  const len = binary.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Int16Array(bytes.buffer, bytes.byteOffset, Math.floor(bytes.byteLength / 2));
}

/**
 * Gapless 24kHz PCM16 Web Audio playback queue with instant barge-in cancellation.
 */
export class Pcm24kPlaybackQueue {
  private readonly sampleRate = 24000;
  private ctx: AudioContext | null = null;
  private nextStartTime = 0;
  private readonly activeSources = new Set<AudioBufferSourceNode>();
  private readonly onSpeakingChange?: (speaking: boolean) => void;

  constructor(onSpeakingChange?: (speaking: boolean) => void) {
    this.onSpeakingChange = onSpeakingChange;
  }

  private ensureContext(): AudioContext {
    if (!this.ctx) {
      this.ctx = new AudioContext({ sampleRate: this.sampleRate });
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    return this.ctx;
  }

  enqueueBase64Pcm(base64: string): void {
    const pcm16 = base64ToInt16Array(base64);
    if (pcm16.length === 0) return;

    const ctx = this.ensureContext();
    const audioBuffer = ctx.createBuffer(1, pcm16.length, this.sampleRate);
    const channelData = audioBuffer.getChannelData(0);
    for (let i = 0; i < pcm16.length; i++) {
      channelData[i] = pcm16[i] / 32768;
    }

    const source = ctx.createBufferSource();
    source.buffer = audioBuffer;
    source.connect(ctx.destination);

    const now = ctx.currentTime;
    if (this.nextStartTime < now + 0.015) {
      this.nextStartTime = now + 0.02;
    }

    const wasSilent = this.activeSources.size === 0;
    this.activeSources.add(source);
    if (wasSilent) {
      this.onSpeakingChange?.(true);
    }

    source.onended = () => {
      this.activeSources.delete(source);
      if (this.activeSources.size === 0) {
        this.onSpeakingChange?.(false);
      }
    };

    source.start(this.nextStartTime);
    this.nextStartTime += audioBuffer.duration;
  }

  /**
   * Immediately halts all playing and queued Gemini audio (barge-in).
   */
  cancelAll(): void {
    for (const source of this.activeSources) {
      try {
        source.onended = null;
        source.stop();
        source.disconnect();
      } catch {
        // source may already have ended
      }
    }
    this.activeSources.clear();
    this.nextStartTime = 0;
    this.onSpeakingChange?.(false);
  }

  async close(): Promise<void> {
    this.cancelAll();
    if (this.ctx) {
      await this.ctx.close();
      this.ctx = null;
    }
  }
}

/**
 * Compact browser-side serialization of AppContextSnapshot matching server format.
 */
function serializeClientContext(snapshot: AppContextSnapshot): string {
  const vs = snapshot.visualState;
  const trial = snapshot.activeTrialSummary;
  const trialLine = trial
    ? `trial(${trial.source}): A=${trial.amplitude.toFixed(2)} B=${trial.angularSpeedRadPerSec.toFixed(2)} T=${trial.periodSec.toFixed(2)}s effB=${trial.effectiveAngularSpeed.toFixed(2)} effT=${trial.effectivePeriodSec.toFixed(2)}s`
    : 'trial: none';

  return [
    `[APP_CONTEXT module=${snapshot.experimentModule} stage=${snapshot.stage} perspective=${vs.perspective} unit=${vs.angleUnit}]`,
    `playback: ${vs.isPlaying ? 'playing' : 'paused'} t=${vs.currentTimeSec.toFixed(2)}s speed=${vs.playbackSpeed}x unspool=${Math.round(vs.unspoolProgress * 100)}%`,
    trialLine,
    snapshot.recentEvents.length > 0 ? `recent: ${snapshot.recentEvents.slice(-4).join(' -> ')}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

/**
 * Unified browser voice, audio, tool-dispatch, and adaptive assessment client
 * for "Mathematics in Motion".
 */
export class GeminiLiveAudioClient {
  private readonly apiBaseUrl: string;
  private readonly transport: LiveTransportMode;
  private readonly workletUrl: string;
  private readonly voiceName: string;
  private readonly appControl: AppControlAPI;
  private readonly callbacks: LiveAudioClientCallbacks;

  private readonly playback: Pcm24kPlaybackQueue;
  private state: LiveConnectionState = 'disconnected';
  private liveSession: Session | null = null;
  private relayWs: WebSocket | null = null;
  private resumptionHandle: string | undefined;

  private micContext: AudioContext | null = null;
  private micStream: MediaStream | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private isMicMuted = false;

  constructor(options: LiveAudioClientOptions) {
    this.apiBaseUrl = (options.apiBaseUrl ?? '').replace(/\/$/, '');
    this.transport = options.transport ?? 'ephemeral';
    this.workletUrl = options.workletUrl ?? '/pcmCaptureWorklet.js';
    this.voiceName = options.voiceName ?? 'Aoede';
    this.appControl = options.appControl;
    this.callbacks = options.callbacks ?? {};

    this.playback = new Pcm24kPlaybackQueue((speaking) => {
      if (this.state === 'connected' || this.state === 'speaking') {
        this.setState(speaking ? 'speaking' : 'connected');
      }
    });
  }

  getConnectionState(): LiveConnectionState {
    return this.state;
  }

  private setState(next: LiveConnectionState): void {
    this.state = next;
    this.callbacks.onStateChange?.(next);
  }

  /**
   * Connect to Gemini Live (`gemini-4-live`) via server-minted ephemeral token
   * (default, zero Cloud Run WS pinning) or `/api/live` WebSocket relay.
   */
  async connect(): Promise<void> {
    if (this.state === 'connecting' || this.state === 'connected' || this.state === 'speaking') {
      return;
    }

    this.setState('connecting');
    try {
      if (this.transport === 'ephemeral') {
        await this.connectEphemeral();
      } else {
        await this.connectRelay();
      }
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      this.setState('error');
      this.callbacks.onError?.(error);
      throw error;
    }
  }

  private async connectEphemeral(): Promise<void> {
    const snapshot = this.appControl.getContextSnapshot();
    const res = await fetch(`${this.apiBaseUrl}/api/live/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        voiceName: this.voiceName,
        initialContext: snapshot,
        resumptionHandle: this.resumptionHandle,
      }),
    });

    if (!res.ok) {
      const payload = (await res.json().catch(() => ({}))) as { error?: string; hint?: string };
      throw new Error(payload.error ?? `Token request failed (${res.status})`);
    }

    const { token, model, apiVersion } = (await res.json()) as {
      token: string;
      model: string;
      apiVersion: string;
    };

    const ai = new GoogleGenAI({
      apiKey: token,
      httpOptions: { apiVersion },
    });

    this.liveSession = await ai.live.connect({
      model,
      config: {
        responseModalities: [Modality.AUDIO],
      },
      callbacks: {
        onopen: () => {
          this.setState('connected');
        },
        onmessage: (msg: LiveServerMessage) => {
          this.handleDirectLiveMessage(msg);
        },
        onerror: (ev: ErrorEvent) => {
          const error = new Error(ev.message || 'Gemini Live connection error');
          this.setState('error');
          this.callbacks.onError?.(error);
        },
        onclose: () => {
          this.liveSession = null;
          this.setState('disconnected');
        },
      },
    });
  }

  private async connectRelay(): Promise<void> {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const base = this.apiBaseUrl
      ? this.apiBaseUrl.replace(/^http/, 'ws')
      : `${protocol}//${window.location.host}`;
    const wsUrl = `${base}/api/live`;

    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      this.relayWs = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: 'start',
            voiceName: this.voiceName,
            initialContext: this.appControl.getContextSnapshot(),
            resumptionHandle: this.resumptionHandle,
          }),
        );
      };

      ws.onmessage = (event) => {
        const msg = JSON.parse(String(event.data)) as Record<string, unknown>;
        switch (msg.type) {
          case 'ready':
            this.setState('connected');
            resolve();
            break;
          case 'audio':
            this.playback.enqueueBase64Pcm(String(msg.dataBase64));
            break;
          case 'interrupted':
            this.interruptPlayback();
            break;
          case 'input_transcript':
            this.callbacks.onInputTranscript?.(String(msg.text), Boolean(msg.interim));
            break;
          case 'output_transcript':
            this.callbacks.onOutputTranscript?.(String(msg.text));
            break;
          case 'tool_call':
            this.handleRelayToolCalls(
              msg.calls as Array<{ id?: string; name: string; args: Record<string, unknown> }>,
            );
            break;
          case 'session_resumption':
            if (typeof msg.handle === 'string' && msg.handle) {
              this.resumptionHandle = msg.handle;
            }
            break;
          case 'error': {
            const err = new Error(String(msg.message ?? 'Relay error'));
            this.callbacks.onError?.(err);
            if (this.state === 'connecting') reject(err);
            break;
          }
        }
      };

      ws.onerror = () => {
        const err = new Error('WebSocket relay connection error');
        this.setState('error');
        reject(err);
      };

      ws.onclose = () => {
        this.relayWs = null;
        this.setState('disconnected');
      };
    });
  }

  private handleDirectLiveMessage(msg: LiveServerMessage): void {
    if (msg.serverContent?.interrupted) {
      this.interruptPlayback();
    }

    const parts = msg.serverContent?.modelTurn?.parts ?? [];
    for (const part of parts) {
      if (part.inlineData?.data && part.inlineData.mimeType?.startsWith('audio/')) {
        this.playback.enqueueBase64Pcm(part.inlineData.data);
      }
    }

    if (msg.serverContent?.interimInputTranscription?.text) {
      this.callbacks.onInputTranscript?.(msg.serverContent.interimInputTranscription.text, true);
    }

    if (msg.serverContent?.inputTranscription?.text) {
      this.callbacks.onInputTranscript?.(msg.serverContent.inputTranscription.text, false);
    }

    if (msg.serverContent?.outputTranscription?.text) {
      this.callbacks.onOutputTranscript?.(msg.serverContent.outputTranscription.text);
    }

    if (msg.sessionResumptionUpdate?.newHandle) {
      this.resumptionHandle = msg.sessionResumptionUpdate.newHandle;
    }

    if (msg.toolCall?.functionCalls && msg.toolCall.functionCalls.length > 0) {
      const functionResponses = msg.toolCall.functionCalls.map((fc) => {
        const call = { name: fc.name ?? '', args: fc.args ?? {} } as TutorToolCall;
        const result = this.appControl.executeToolCall(call);
        this.callbacks.onToolExecuted?.(call, result);
        const updatedSnapshot = this.appControl.getContextSnapshot();

        return {
          id: fc.id,
          name: fc.name ?? '',
          response: {
            ok: result.ok,
            summary: result.summary,
            stage: updatedSnapshot.stage,
            playbackSpeed: updatedSnapshot.visualState.playbackSpeed,
            effectivePeriodSec: updatedSnapshot.activeTrialSummary?.effectivePeriodSec,
            effectiveAngularSpeed: updatedSnapshot.activeTrialSummary?.effectiveAngularSpeed,
          },
        };
      });

      this.liveSession?.sendToolResponse({ functionResponses });
    }
  }

  private handleRelayToolCalls(
    calls: Array<{ id?: string; name: string; args: Record<string, unknown> }>,
  ): void {
    const responses = calls.map((fc) => {
      const call = { name: fc.name, args: fc.args } as TutorToolCall;
      const result = this.appControl.executeToolCall(call);
      this.callbacks.onToolExecuted?.(call, result);
      const updatedSnapshot = this.appControl.getContextSnapshot();

      return {
        id: fc.id,
        name: fc.name,
        response: {
          ok: result.ok,
          summary: result.summary,
          stage: updatedSnapshot.stage,
          playbackSpeed: updatedSnapshot.visualState.playbackSpeed,
          effectivePeriodSec: updatedSnapshot.activeTrialSummary?.effectivePeriodSec,
          effectiveAngularSpeed: updatedSnapshot.activeTrialSummary?.effectiveAngularSpeed,
        },
      };
    });

    this.relayWs?.send(JSON.stringify({ type: 'tool_response', responses }));
  }

  /**
   * Immediately cut Gemini audio playback when the student barges in.
   */
  interruptPlayback(): void {
    this.playback.cancelAll();
    this.callbacks.onInterrupted?.();
  }

  /**
   * Start streaming 16kHz PCM16 microphone audio via AudioWorklet.
   */
  async startMicrophone(): Promise<void> {
    if (this.micStream) return;

    this.micStream = await navigator.mediaDevices.getUserMedia({
      audio: {
        channelCount: 1,
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
      },
    });

    this.micContext = new AudioContext();
    await this.micContext.audioWorklet.addModule(this.workletUrl);

    const source = this.micContext.createMediaStreamSource(this.micStream);
    this.workletNode = new AudioWorkletNode(this.micContext, 'pcm16-capture-processor');

    this.workletNode.port.onmessage = (event: MessageEvent<{ pcm16: ArrayBuffer; rms: number }>) => {
      this.callbacks.onMicLevel?.(event.data.rms);
      if (this.isMicMuted) return;

      const base64 = arrayBufferToBase64(event.data.pcm16);
      if (this.liveSession) {
        this.liveSession.sendRealtimeInput({
          audio: {
            data: base64,
            mimeType: 'audio/pcm;rate=16000',
          },
        });
      } else if (this.relayWs?.readyState === WebSocket.OPEN) {
        this.relayWs.send(
          JSON.stringify({
            type: 'audio',
            dataBase64: base64,
            mimeType: 'audio/pcm;rate=16000',
          }),
        );
      }
    };

    source.connect(this.workletNode);
  }

  setMicMuted(muted: boolean): void {
    this.isMicMuted = muted;
    if (!muted) {
      // Instant barge-in: halt any playing Gemini audio when student starts talking
      this.playback.cancelAll();
    } else {
      if (this.liveSession) {
        this.liveSession.sendRealtimeInput({ audioStreamEnd: true });
      } else if (this.relayWs?.readyState === WebSocket.OPEN) {
        this.relayWs.send(JSON.stringify({ type: 'audio_end' }));
      }
    }
  }

  async stopMicrophone(): Promise<void> {
    if (this.liveSession) {
      this.liveSession.sendRealtimeInput({ audioStreamEnd: true });
    } else if (this.relayWs?.readyState === WebSocket.OPEN) {
      this.relayWs.send(JSON.stringify({ type: 'audio_end' }));
    }

    this.workletNode?.disconnect();
    this.workletNode = null;

    if (this.micContext) {
      await this.micContext.close();
      this.micContext = null;
    }

    if (this.micStream) {
      for (const track of this.micStream.getTracks()) {
        track.stop();
      }
      this.micStream = null;
    }
  }

  /**
   * Inject compact workspace context (plus optional canvas JPEG keyframe ONLY on
   * significant moments like prediction_submitted or stage_transition).
   */
  sendContextUpdate(options?: {
    trigger?: KeyframeTrigger;
    keyframeJpegBase64?: string;
    note?: string;
    turnComplete?: boolean;
  }): void {
    const snapshot = this.appControl.getContextSnapshot();

    if (this.liveSession) {
      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [
        { text: `${options?.note ? `${options.note}\n` : ''}${serializeClientContext(snapshot)}` },
      ];
      if (options?.keyframeJpegBase64 && options.trigger) {
        parts.push({
          inlineData: {
            mimeType: 'image/jpeg',
            data: options.keyframeJpegBase64.replace(/^data:image\/\w+;base64,/, ''),
          },
        });
      }
      this.liveSession.sendClientContent({
        turns: [{ role: 'user', parts }],
        turnComplete: options?.turnComplete ?? false,
      });
    } else if (this.relayWs?.readyState === WebSocket.OPEN) {
      this.relayWs.send(
        JSON.stringify({
          type: 'context',
          snapshot,
          trigger: options?.trigger,
          keyframeJpegBase64: options?.keyframeJpegBase64,
          note: options?.note,
          turnComplete: options?.turnComplete ?? false,
        }),
      );
    }
  }

  /**
   * Send a typed message over the active Live audio session (model replies in voice).
   */
  sendLiveText(text: string): void {
    if (this.liveSession) {
      this.liveSession.sendClientContent({
        turns: [{ role: 'user', parts: [{ text }] }],
        turnComplete: true,
      });
    } else if (this.relayWs?.readyState === WebSocket.OPEN) {
      this.relayWs.send(JSON.stringify({ type: 'text', text }));
    }
  }

  /**
   * Text-mode tutoring via `POST /api/tutor/turn` (works with Gemini 4 Hydrogen
   * or offline demo responder) and automatically executes returned tool calls!
   */
  async sendTextTurn(
    message: string,
    history?: Array<{ role: 'user' | 'model'; text: string }>,
  ): Promise<TextTurnApiResult> {
    const res = await fetch(`${this.apiBaseUrl}/api/tutor/turn`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message,
        context: this.appControl.getContextSnapshot(),
        history,
      }),
    });

    if (!res.ok) {
      throw new Error(`Text tutor turn failed (${res.status})`);
    }

    const data = (await res.json()) as TextTurnApiResult;
    for (const call of data.toolCalls ?? []) {
      const execResult = this.appControl.executeToolCall(call);
      this.callbacks.onToolExecuted?.(call, execResult);
    }
    return data;
  }

  /**
   * Adaptive assessment via `POST /api/assess` (Gemini Decisions API `gemini-decision-1`
   * with automatic fallback).
   */
  async assessUtterance(
    utterance: string,
    recentTurns?: Array<{ role: 'student' | 'tutor'; text: string }>,
  ): Promise<AssessmentApiResult> {
    const res = await fetch(`${this.apiBaseUrl}/api/assess`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        utterance,
        context: this.appControl.getContextSnapshot(),
        recentTurns,
      }),
    });

    if (!res.ok) {
      throw new Error(`Assessment failed (${res.status})`);
    }
    return (await res.json()) as AssessmentApiResult;
  }

  async disconnect(): Promise<void> {
    await this.stopMicrophone();
    await this.playback.close();

    if (this.liveSession) {
      this.liveSession.close();
      this.liveSession = null;
    }
    if (this.relayWs) {
      if (this.relayWs.readyState === WebSocket.OPEN) {
        this.relayWs.send(JSON.stringify({ type: 'stop' }));
      }
      this.relayWs.close();
      this.relayWs = null;
    }
    this.setState('disconnected');
  }
}

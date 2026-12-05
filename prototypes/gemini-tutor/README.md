# Mathematics in Motion — Gemini Live, Voice & Adaptive Assessment Service

Cloud Run–ready backend (`server/`) + browser voice/audio client (`client/`) powering the Socratic AI Math Tutor for **Mathematics in Motion**.

## Architecture & Verified Gemini 4 Stack (`@google/genai@3.7.0`)

- **Gemini Live Voice (`gemini-4-live`, `v1beta`)**:
  - **Primary Transport (Cloud Run optimal)**: `POST /api/live/token` mints a single-use ephemeral token via `ai.authTokens.create` with `liveConnectConstraints` locking `model: 'gemini-4-live'`, `responseModalities: [Modality.AUDIO]`, `sessionResumption: {}`, `contextWindowCompression: { slidingWindow: {} }`, Socratic `systemInstruction`, and all 12 `TutorToolCall` function declarations server-side (omitting `thinkingConfig` for lowest TTFA). The browser connects directly to Gemini Live without exposing `GEMINI_API_KEY` or pinning Cloud Run WebSocket instances.
  - **Optional Fallback Transport**: Bidirectional WebSocket relay at `WS /api/live` via `ws` + `ai.live.connect(...)`.
- **Adaptive Assessment & Pedagogical Decision Engine (`POST /api/assess`)**:
  - Uses **Gemini Decisions API** (`ai.decisions.create`, `models/gemini-decision-1`, `v1beta`) in one ~200ms zero-output-token pass to evaluate all 7 `ConceptObjectiveId` rubrics (`score`), 4 core misconceptions (`noul`), and `PedagogicalDecision` (`choice`: `nextAction` + `recommendedStage`).
  - Automatic fallback to `gemini-4-hydrogen` structured JSON output, and deterministic offline heuristic when `GEMINI_API_KEY` is unset.
- **Text Tutoring + Demo Fallback (`POST /api/tutor/turn`)**:
  - Uses `gemini-4-hydrogen` with full function calling for all 12 tools, plus a deterministic Socratic demo responder when `GEMINI_API_KEY` is unset.
- **Browser Audio & Tool Dispatch (`client/liveAudioClient.ts` + `client/pcmCaptureWorklet.ts`)**:
  - `AudioWorkletProcessor` downsampling mic input to 16kHz Int16 PCM (`audio/pcm;rate=16000`).
  - Gapless 24kHz PCM16 Web Audio playback queue (`Pcm24kPlaybackQueue`) with instant barge-in cancellation on `serverContent.interrupted`.
  - Automatic `toolCall` → `AppControlAPI.executeToolCall(call)` → `sendToolResponse` loop.
  - Compact `AppContextSnapshot` + significant-moment-only canvas JPEG keyframe injection (`prediction_submitted`, `stage_transition`, `capture_completed`, `manual_check`).

## Quick Start

```bash
cd prototypes/gemini-tutor
npm install
npm run build
npm test
npm run dev   # serves API + test harness at http://localhost:8080
```

## Cloud Run Docker Build (from repo root)

```bash
docker build -f prototypes/gemini-tutor/Dockerfile -t math-in-motion-tutor .
docker run -p 8080:8080 -e GEMINI_API_KEY=... math-in-motion-tutor
```

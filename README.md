# Mathematics in Motion

> **Making invisible mathematics visible.**  
> *Experience before explanation. Intuition before formalisation. Discovery before instruction.*

Built for the **JustBuildLah! Gemini 4 Buildathon**, **Mathematics in Motion** is an interactive mathematical discovery studio for a teacher to run with a secondary class (including Singapore Secondary / O-Level Additional Mathematics). Today a teacher runs it with a class. The live voice coach was built to see how far Gemini 4 Live could go. Instead of handing students formulas to memorise or acting like a text chatbot, it connects **physical motion captured on webcam** directly to **progressive visual abstraction**, **3D geometry**, and a **Socratic Gemini 4 voice coach that the teacher runs, which asks rather than tells and can move the wheel and graph itself**.

**The keyless copy.** A version with no Gemini key and no model runs at [eugeneguo.com/builds/mathematics-in-motion](https://eugeneguo.com/builds/mathematics-in-motion/). Its coach plays back answers recorded once from Gemini Live with the same instructions as the full version, and the camera stays in the browser. It is built from this repo with `VITE_COACH_MODE=recorded`; [scripts/coach-recording](./scripts/coach-recording/README.md) explains how the answers were recorded.

---

## Why This Exists (Beyond a Chatbot or Generic Grapher)

Most students learn $h = A\sin(Bt + C) + D$ (or $h = A\sin(Bt) + D$) as static symbols on a worksheet, which leads to persistent misconceptions:
- Assuming a rotating ball or Ferris wheel capsule moves up and down at **constant vertical speed** (predicting a sharp zigzag / triangle wave instead of a smooth curve).
- Confusing **angular speed $B$** with **amplitude $A$** (wheel radius) or **period $T$**.
- Confusing **vertical hub height $D$** with **amplitude $A$**.
- Failing to distinguish **angular displacement $\theta(t)$** from **elapsed time $t$**.

**Mathematics in Motion** bridges physical intuition to formal algebra through **8 structured discovery stages** (`Rotation` core studio, with a **Ferris Wheel / Singapore Flyer** mode in both 2D and 3D) plus pluggable real-world physics modules (`Bounce`, `Sound`, and `Flight` quadratic preview).

---

## Core Discovery Journey (8 Stages)

| Stage | Name | Pedagogical Purpose & Interactive Mechanics |
| :--- | :--- | :--- |
| **1** | **Predict** | Student sketches their predicted height-vs-time $h$ curve before seeing any data; classified live (`Sharp Zigzag`, `Smooth Curved Wave`, `Flat`, `Step`). |
| **2** | **Capture** | Deterministic browser-native CV tracks a physical spinning ball (built for a **bright ball inside dark netting on a lanyard**) via motion-first + lighting-invariant tracking and Pratt algebraic circle fit, or instant demo presets (`standard`, `large_radius`, `shifted_up`, `fast_spin`). |
| **3** | **Project** | Synchronised projection beam collapses 2D circular / Ferris wheel motion onto a 1D vertical number line, isolating height $h$. |
| **4** | **Cluster** | Equal-time ($\Delta t = \text{const}$) strobe snapshots appear equidistant around the circle yet visibly **cluster near peaks/troughs** ($v_h \to 0$) and **spread near the midline** ($|v_h|$ max). |
| **5** | **Construct** | Signature 60 fps **unspooling choreography** glides the vertical strobe dots horizontally onto the time axis $(t_i, h_i)$ at their exact heights, revealing the sine wave alongside the student's Stage 1 prediction. |
| **6** | **Explain** | Interactive **tangent-slope gradient lens** scrubs along $h$ while highlighting strobe spacing and vertical speed $v_h$, proving visually why $v_h = 0 \implies \text{slope} = 0$ at extrema. |
| **7** | **Experiment** | Manipulate spin speed $B$ (`0.5×`, `1×`, `2×`, `3×`) with a **1× Baseline Ghost Overlay**, adjust amplitude/radius $A$ and hub height $D$ in $h = A\sin(Bt + C) + D$, toggle `DEG`/`RAD` angular gauges, and switch between `Geometry` / `Ferris Wheel` and `2d-front`, `2d-edge` (1D slit), and an orbitable Three.js **`3d-helix`** whose side projection is the sine curve. All UI indicators strictly distinguish `Measured`, `Fitted Model`, and `Simulated` data. |
| **8** | **Reflect** | Synthesizes discovery milestones across **7 conceptual objectives** (vertical height projection, dot clustering, sine curve shape, amplitude $A$, hub height $D$, angular speed $B$ vs period $T$, and inverse law $T = 2\pi/|B|$) with Gemini Socratic voice reflection. |

### Extensible Expansion Modules (`client/src/modules/`)

- **Mathematics in Bounce (`BounceModule`)**: Parabolic peak detection on ball-drop trajectories, successive height ratios $r_k = h_k / h_{k-1}$, energy loss $(1 - r)\times 100\%$, and geometric progression / exponential decay $h_n = h_0 \cdot r^n$.
- **Mathematics in Sound (`SoundModule`)**: Real-time microphone YIN autocorrelation pitch detection + Web Audio synthesis, trigger-locked oscilloscope displaying $h = A\sin(2\pi f t)$, and interactive `A4` (440 Hz) vs `A5` (880 Hz) octave comparison showing period $T = 1/f$ halving, mirroring $2\times$ speed $B$ in `Rotation`.
- **Mathematics in Flight (`Flight` preview)**: Expansion preview connecting a thrown ball's parabolic path to quadratic equations $h = ax^2 + bx + c$, vertex, and axis of symmetry.

---

## Google AI & Cloud Run Architecture

```text
┌─────────────────────────────────────────────────────────────────────────┐
│ Browser (React 19 + TypeScript + Canvas + Three.js + AudioWorklet)      │
│  ├─ Deterministic CV & Math Engine (320×240 HSV Tracker + Pratt Fit)    │
│  ├─ AppControlAPI (12 canvas-orchestrating tools + context snapshots)   │
│  └─ Live Voice Client ──(16kHz PCM in / 24kHz PCM out, direct WSS)──┐   │
└───────────────┬─────────────────────────────────────────────────────┼───┘
                │ HTTPS REST (/api/*)                                 │
┌───────────────▼─────────────────────────────────────────────────────┼───┐
│ Cloud Run Service (Node 22 + Express 5 + @google/genai ^3.7.0)      │   │
│  ├─ POST /api/live/token ──► ai.authTokens.create (v1beta)          │   │
│  │    Locks gemini-4-live, Socratic prompt & 12 tools server-side   │   │
│  ├─ POST /api/assess     ──► gemini-decision-1 (Decisions API)      │   │
│  │    Single-pass, 0-output-token scoring across 7 rubrics + miscs  │   │
│  ├─ POST /api/tutor/turn ──► gemini-4-hydrogen (Text + Tool Calling)│   │
│  └─ WS /api/live, /ws/live (Optional WebSocket relay fallback)      │   │
└─────────────────────────────────────────────────────────────────────┼───┘
                                                                      ▼
                     Google Gemini API (generativelanguage.googleapis.com)
```

| Capability | Model / API | Role in App |
| :--- | :--- | :--- |
| **Real-time Voice & Vision Coach (teacher-run)** | `gemini-4-live` (Live API, `v1beta`) | Bidirectional native audio (16 kHz PCM in, 24 kHz PCM out) with instant barge-in, ephemeral tokens (`ai.authTokens.create`), `sessionResumption`, `contextWindowCompression`, and 12 canvas-controlling function calls (`set_stage`, `set_playback_speed`, `animate_graph_construction`, `set_camera_perspective`, etc.). |
| **Adaptive Pedagogical Judge** | `gemini-decision-1` (Decisions API, `v1beta`) | Single-pass prefill evaluation (`ai.decisions.create`, **0 output tokens**) scoring all 7 `ConceptObjectiveId` rubrics (`score`), detecting 4 common misconceptions (`noul`), and routing `nextAction` (`choice`), with automatic fallback to `gemini-4-hydrogen` or offline deterministic heuristics. |
| **Text + Tool Fallback Coach** | `gemini-4-hydrogen` | Low-latency Socratic text turns with full 12-tool execution (`POST /api/tutor/turn`), plus an offline scripted demo responder when `GEMINI_API_KEY` is unset. |

---

## Repository Layout

```text
.
├── shared/contracts.ts       # Shared TypeScript contracts, 12 TutorToolCall schemas & AppControlAPI
├── client/                   # Unified Vite + React 19 + Tailwind v4 + Three.js frontend
│   ├── public/               # Static AudioWorklet processor (pcmCaptureWorklet.js)
│   └── src/
│       ├── ai/               # Browser Live Audio client (16kHz capture, 24kHz gapless playback)
│       ├── engine/           # Deterministic netted-ball tracker, circle/sine fitters, demo trials
│       ├── modules/          # Pluggable Bounce & Sound discovery modules + tests
│       └── components/       # 8-stage 2D canvas, 3D helix, HUD, TutorDock & Module Switcher
├── server/                   # Node 22 + Express 5 backend (@google/genai ^3.7.0)
│   ├── src/                  # Ephemeral token minter, Decisions API assessor, text tutor, WS relay
│   └── scripts/smokeLive.ts  # Live end-to-end verification against Gemini 4 & Decisions API
├── scripts/deploy-cloudrun.sh# One-command Cloud Run source deployment (asia-southeast1)
└── Dockerfile                # Multi-stage non-root Node 22 container (port 8080, /api/health)
```

---

## Quickstart (Local Development)

**Prerequisites:** Node.js `>=22.0.0`, npm, and a Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey) (optional; it runs in full Demo mode without a key).

1. **Configure environment variables**
   ```bash
   cp .env.example .env
   # Edit .env and set GEMINI_API_KEY=...
   ```

2. **Install dependencies & run in dev mode**
   ```bash
   npm run install:all
   npm run dev
   ```
   - Frontend dev server: `http://localhost:5173` (proxies `/api` and `/ws` to `:8080`)
   - Backend API server: `http://localhost:8080`

3. **Production build & start**
   ```bash
   npm run build
   npm start
   ```

4. **Run unit tests & live API smoke checks**
   ```bash
   npm test         # Runs server + client Vitest suites
   npm run smoke:live  # Verifies /api/config, gemini-4-live token, gemini-decision-1, gemini-4-hydrogen
   ```

---

## Deploy to Google Cloud Run

Cloud Run serves `https://*.run.app` with automatic TLS/WSS, which satisfies browser `getUserMedia()` secure-context requirements for webcam and microphone access out of the box.

```bash
export GCP_PROJECT_ID="your-gcp-project-id"
# Uses GEMINI_API_KEY from env or repo root .env
./scripts/deploy-cloudrun.sh
```

Verify deployment:
- `GET https://<your-service>.run.app/api/health`
- `GET https://<your-service>.run.app/api/config`

---

## Privacy & Safety Safeguards

- **Client-Side Computer Vision**: Webcam frames are processed locally at 320×240 in browser memory; video is never uploaded or stored on the server. When the live coach is on, only lightweight single-frame snapshots are sent at intentional pedagogical moments (such as Stage 1 prediction submission).
- **Server-Side Key Isolation**: `GEMINI_API_KEY` stays strictly in `.env` / Cloud Run environment variables and is never bundled into `client/`. Browser Live Audio uses short-lived single-session ephemeral tokens locked to `gemini-4-live`, Socratic system rules, and the 12 declared tools.
- **Strict Input Validation & Security Headers**: Zod request schemas, bounded context serialization, `Permissions-Policy: camera=(self), microphone=(self)`, non-root container (`USER node`), and production-safe error responses.

---

## License

MIT. See [LICENSE](./LICENSE).

# Demo Video Storyboard (3 Minutes) — *Mathematics in Motion*

**Target Runtime:** 3:00 (180 seconds)  
**Audience:** JustBuildLah! Gemini 4 Buildathon Judges & Educators  
**Core Message:** *Making invisible mathematics visible—turning real physical motion into sinusoidal intuition with Gemini 4 Live and the Decisions API.*

---

## Recording Checklist

- Screen resolution: **1440×900** (dark theme, clean browser window, bookmarks hidden).
- Physical prop ready: **Brightly coloured ball inside mesh netting on a lanyard** (plus Demo Trial fallback ready in Stage 2).
- Mic & speakers tested with `GET /api/config` showing `mode: "live"` (`gemini-4-live`, `gemini-decision-1`, `gemini-4-hydrogen`).
- Pre-check Stage 1 prediction sketch (sharp zigzag) so the Stage 5 contrast lands dramatically.

---

## Beat-by-Beat Script & Visual Cue Sheet

### Beat 1 — Hook & Result First (`0:00 – 0:12`)
- **On Screen:** Stage 5 (`Construct`) / Stage 7 (`Experiment`) already alive in **Ferris Wheel Mode** on warm Risograph archival paper, with the vermilion capsule projecting its height beam onto the emerald sine wave $h = A\sin(Bt) + D$ and a glimpse of the sunlit 3D Ferris Wheel helix.
- **Voiceover:**  
  *"For secondary students learning trigonometry, $h = A\sin(Bt + C) + D$ looks like arbitrary algebra. **Mathematics in Motion** lets Singapore Sec & A-Math students spin a real ball in front of their webcam, watch circular and Ferris wheel motion unspool into a sine wave, and discover the math alongside a live Gemini 4 voice tutor."*

---

### Beat 2 — Prediction Before Formula (`0:12 – 0:32`)
- **On Screen:** Click **Stage 1 (`Predict`)**. Draw a sharp zigzag / triangle wave across the prediction canvas. Click **Submit Prediction** (triggers a single-frame snapshot to the tutor context).
- **Voiceover:**  
  *"We follow one pedagogical rule: experience before explanation. Before seeing any equation, the student predicts what height-over-time looks like—most draw a straight-line zigzag, assuming vertical speed stays constant."*

---

### Beat 3 — Real-World Netted-Ball CV & Strobe Clustering (`0:32 – 1:05`)
- **On Screen:**
  1. Switch to **Stage 2 (`Capture`)**: Click the netted ball in the live webcam feed (or trigger `standard` demo preset) → show instant tracking reticle, <1 ms frame latency, and **Record 4s Spin** running Pratt circle fit + sine fit (`Measured` badge).
  2. Click **Stage 3 (`Project`)** → golden horizontal projection beam isolates vertical height on the number line.
  3. Click **Stage 4 (`Cluster`)** → equal-time ($\Delta t = \text{const}$) strobe dots appear equidistant around the circle, yet bunch tightly at the top and bottom while spreading out across the middle.
- **Voiceover:**  
  *"Our browser-native tracker handles real classroom hardware—even a ball inside dark netting on a lanyard—fitting the circle in milliseconds. Projecting onto one vertical line reveals the key clue: snapshots taken at equal time intervals are evenly spaced around the circle, yet **cluster at the top and bottom** and **spread out in the middle**."*

---

### Beat 4 — Signature Unspooling & Slope Proof (`1:05 – 1:35`)
- **On Screen:**
  1. Click **Stage 5 (`Construct`)** and hit **Play Unspool**: vertical strobe dots glide horizontally onto the time axis $(t_i, h_i)$ and trace the smooth emerald sine curve right over the student's vermilion zigzag prediction.
  2. Click **Stage 6 (`Explain`)**: Scrub the gradient lens to the peak ($v_h = 0$, flat tangent) and then to the midline (max $|v_h|$, steepest tangent).
- **Voiceover:**  
  *"Unspooling those exact dots onto time proves why the student's straight-line zigzag fails—the curve flattens at the top because vertical speed drops to zero, and steepens through the middle where vertical speed peaks."*

---

### Beat 5 — Gemini 4 Live Voice + Visual Orchestration + Decisions API (`1:35 – 2:20`)
- **On Screen:** Open the **Gemini Tutor Dock** and click **Talk to Gemini** (ephemeral token via `POST /api/live/token` → `gemini-4-live`).
- **Live Interaction:**
  - **Student speaks:** *"Wait—if I spin the ball twice as fast, does the wave get taller?"*
  - **Gemini 4 Live** responds concisely in natural voice *and* calls `set_stage('experiment')` + `set_playback_speed(2, showBaselineGhost: true)` (toast: *"Gemini set speed → 2× & overlaid 1× ghost"*), showing two emerald cycles packed inside the violet `1×` ghost period while amplitude $A$ stays identical.
  - **Student interrupts (barge-in):** *"Oh! The height didn't change—only the time for one cycle halved! Can you show this in 3D?"*
  - **Gemini 4 Live** stops speaking immediately on barge-in, calls `set_camera_perspective('3d-helix')`, and rotates into the interactive Three.js 3D helix whose side wall projects the sine wave.
  - Meanwhile, **Stage 8 (`Reflect`)** mastery pills update live via **`POST /api/assess` (`gemini-decision-1` Decisions API)** in a single ~390 ms, zero-output-token pass across all 7 conceptual objectives.
- **Voiceover (brief):**  
  *"Gemini 4 Live doesn't lecture—it drives the canvas through 12 live tool calls over single-use ephemeral tokens, while `gemini-decision-1` evaluates student understanding across 7 conceptual objectives with zero output tokens."*

---

### Beat 6 — Extensible Platform: Bounce & Sound (`2:20 – 2:48`)
- **On Screen:**
  1. Top-left Module Switcher → click **Bounce** (`BounceModule`): show ball-drop peaks fitting geometric decay $h_n = h_0 \cdot r^n$ and constant ratio bars.
  2. Click **Sound** (`SoundModule`): click `A4 (440 Hz)` vs `A5 (880 Hz)` on the oscilloscope—visibly halving the wave period $T = 1/f$, mirroring doubling $B$ in Rotation.
- **Voiceover:**  
  *"Because motion-to-math is a unified architecture, the same studio extends straight into **Mathematics in Bounce** for geometric progressions and **Mathematics in Sound**, where doubling frequency from A4 to A5 halves the oscilloscope period just like doubling spin speed."*

---

### Beat 7 — Architecture & Closing (`2:48 – 3:00`)
- **On Screen:** Quick glance at live Cloud Run URL (`https://*.run.app`) + Stage 7 3D helix spinning cleanly.
- **Voiceover:**  
  *"Deployed on Google Cloud Run with client-side computer vision, `gemini-4-live` ephemeral tokens, `gemini-decision-1` adaptive assessment, and `gemini-4-hydrogen` fallback. **Mathematics in Motion**—making invisible mathematics visible."*

---

## Optional AI-Generated B-Roll (`gemini-omni-1.2-flash`)

> Note: Veo 3.1 Preview in the Gemini API was retired on October 22, 2026; use **Gemini Omni 1.2 Flash** (`gemini-omni-1.2-flash`) via `ai.interactions.create` if you want a 5–8 second cinematic intro/outro transition clip.

### Intro Hook Clip Prompt (5s, 16:9)
```javascript
import { GoogleGenAI } from '@google/genai';

const ai = new GoogleGenAI();
const interaction = await ai.interactions.create({
  model: 'gemini-omni-1.2-flash',
  input:
    'Cinematic dark-studio macro shot of a glowing cyan tethered ball orbiting smoothly in a vertical circle; as it rotates, luminous golden horizontal light beams trace its vertical height onto a floating emerald sine wave in mid-air, crisp 3Blue1Brown-inspired mathematical aesthetic, subtle ambient synth pulse, smooth camera orbit, 16:9.',
});
```

### Outro Transition Clip Prompt (5s, 16:9)
```javascript
const outro = await ai.interactions.create({
  model: 'gemini-omni-1.2-flash',
  input:
    'Seamless dark obsidian studio animation: a glowing 3D cyan helix unspools into three parallel ribbons—a rotating sine wave, a bouncing ball trajectory, and a vibrating acoustic waveform—resolving cleanly into minimalist dark slate negative space for title text overlay, calm futuristic chime, 16:9.',
});
```

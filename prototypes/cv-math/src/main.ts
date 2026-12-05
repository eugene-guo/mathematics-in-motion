import type { CapturedTrial, RawTrackingPoint } from '../../../shared/contracts';
import {
  BallTracker,
  COLOR_PRESETS,
  analyzeStrobeClustering,
  buildCapturedTrialFromPoints,
  createDemoTrial,
  createSimulatedModel,
  evaluateSineModel,
  type ColorPresetId,
  type DemoTrialPresetId,
} from './index';

const PROC_W = 320;
const PROC_H = 240;

const trackingCanvas = document.getElementById('tracking-canvas') as HTMLCanvasElement;
const trackingCtx = trackingCanvas.getContext('2d')!;
const graphCanvas = document.getElementById('graph-canvas') as HTMLCanvasElement;
const graphCtx = graphCanvas.getContext('2d')!;
const videoEl = document.getElementById('webcam-video') as HTMLVideoElement;

// Offscreen 320x240 buffer for fast ImageData extraction
const procCanvas = document.createElement('canvas');
procCanvas.width = PROC_W;
procCanvas.height = PROC_H;
const procCtx = procCanvas.getContext('2d', { willReadFrequently: true })!;

const statusPill = document.getElementById('status-pill')!;
const activeSwatch = document.getElementById('active-swatch')!;
const activeTargetInfo = document.getElementById('active-target-info')!;
const metricLatency = document.getElementById('metric-latency')!;
const metricConf = document.getElementById('metric-conf')!;
const metricRoi = document.getElementById('metric-roi')!;
const equationBox = document.getElementById('equation-box')!;
const metricCircle = document.getElementById('metric-circle')!;
const metricQuality = document.getElementById('metric-quality')!;
const metricSine = document.getElementById('metric-sine')!;
const metricR2 = document.getElementById('metric-r2')!;
const metricStrobeCounts = document.getElementById('metric-strobe-counts')!;
const metricStrobeSteps = document.getElementById('metric-strobe-steps')!;

const btnModeSynthetic = document.getElementById('btn-mode-synthetic')!;
const btnModeWebcam = document.getElementById('btn-mode-webcam')!;
const btnNetting = document.getElementById('btn-netting')!;
const btnOcclude = document.getElementById('btn-occlude')!;
const btnCapture = document.getElementById('btn-capture')!;
const btnClear = document.getElementById('btn-clear')!;

const sliderAmp = document.getElementById('slider-amp') as HTMLInputElement;
const sliderShift = document.getElementById('slider-shift') as HTMLInputElement;
const valAmpScale = document.getElementById('val-amp-scale')!;
const valShiftC = document.getElementById('val-shift-c')!;

const tracker = new BallTracker({
  gridWidth: PROC_W,
  gridHeight: PROC_H,
  target: COLOR_PRESETS['neon-green'],
});

let feedMode: 'synthetic' | 'webcam' = 'synthetic';
let webcamStream: MediaStream | null = null;
let occludeSynthetic = false;
let nettingOverlay = true;

let isCapturing = false;
let captureStartSec = 0;
let capturedRaw: RawTrackingPoint[] = [];
const liveTrail: Array<{ nx: number; ny: number }> = [];

// Active reconstructed trial (starts with reproducible 'standard' demo trial)
let activeTrial: CapturedTrial = createDemoTrial('standard');

// Simulation overrides
let simSpeed = 1;
let simAmpScale = 1.0;
let simShiftOffset = 0;

let emaLatencyMs = 0;
let lastFrameData: ImageData | null = null;

function updateTargetUI(): void {
  const t = tracker.getColorTarget();
  activeSwatch.style.background = t.swatchHex;
  activeTargetInfo.textContent = `${t.name} | H ${t.hueDeg.toFixed(0)}° ±${t.hueToleranceDeg.toFixed(0)}°`;
}

function renderSyntheticLiveFrame(nowSec: number): void {
  // Subtle dark lab backdrop
  const grad = procCtx.createLinearGradient(0, 0, 0, PROC_H);
  grad.addColorStop(0, '#12182b');
  grad.addColorStop(1, '#1b243d');
  procCtx.fillStyle = grad;
  procCtx.fillRect(0, 0, PROC_W, PROC_H);

  // Faint circular string guide
  const cx = PROC_W * 0.45;
  const cy = PROC_H * 0.5;
  const radius = 74;

  procCtx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
  procCtx.lineWidth = 1;
  procCtx.beginPath();
  procCtx.arc(cx, cy, radius, 0, Math.PI * 2);
  procCtx.stroke();

  if (occludeSynthetic) return;

  // Hand-spin slight micro-jitter
  const omega = Math.PI * 1.15;
  const theta = omega * nowSec + 0.03 * Math.sin(0.9 * nowSec);
  const rJitter = radius * (1 + 0.012 * Math.sin(1.4 * nowSec));
  const bx = cx + rJitter * Math.cos(theta);
  const by = cy - rJitter * Math.sin(theta);

  // String
  procCtx.strokeStyle = 'rgba(226, 232, 240, 0.35)';
  procCtx.beginPath();
  procCtx.moveTo(cx, cy);
  procCtx.lineTo(bx, by);
  procCtx.stroke();

  // Ball painted in the currently selected preset color (or neon green if custom)
  const colorHex = tracker.getColorTarget().swatchHex;
  const ballR = 13;
  procCtx.fillStyle = colorHex;
  procCtx.beginPath();
  procCtx.arc(bx, by, ballR, 0, Math.PI * 2);
  procCtx.fill();

  // Optional dark cross-hatched netting mesh simulating real netted lanyard prop
  if (nettingOverlay) {
    procCtx.save();
    procCtx.beginPath();
    procCtx.arc(bx, by, ballR, 0, Math.PI * 2);
    procCtx.clip();
    procCtx.strokeStyle = '#181a20';
    procCtx.lineWidth = 1.6;
    for (let d = -ballR * 2; d <= ballR * 2; d += 6) {
      procCtx.beginPath();
      procCtx.moveTo(bx + d - ballR, by - ballR);
      procCtx.lineTo(bx + d + ballR, by + ballR);
      procCtx.stroke();

      procCtx.beginPath();
      procCtx.moveTo(bx + d + ballR, by - ballR);
      procCtx.lineTo(bx + d - ballR, by + ballR);
      procCtx.stroke();
    }
    procCtx.restore();
  }
}

async function enableWebcam(): Promise<void> {
  if (webcamStream) return;
  try {
    webcamStream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 60 } },
      audio: false,
    });
    videoEl.srcObject = webcamStream;
    await videoEl.play();
    feedMode = 'webcam';
    btnModeWebcam.classList.add('active');
    btnModeSynthetic.classList.remove('active');
    tracker.reset();
    liveTrail.length = 0;
  } catch (err) {
    alert(`Webcam unavailable (${String(err)}). Staying in Synthetic Live Ball mode.`);
  }
}

function enableSynthetic(): void {
  if (webcamStream) {
    webcamStream.getTracks().forEach((tr) => tr.stop());
    webcamStream = null;
  }
  feedMode = 'synthetic';
  btnModeSynthetic.classList.add('active');
  btnModeWebcam.classList.remove('active');
  tracker.reset();
  liveTrail.length = 0;
}

function drawTrialGraph(): void {
  const W = graphCanvas.width;
  const H = graphCanvas.height;
  graphCtx.clearRect(0, 0, W, H);

  // Background
  graphCtx.fillStyle = '#060a16';
  graphCtx.fillRect(0, 0, W, H);

  const padL = 52;
  const padR = 20;
  const padT = 22;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const baseModel = activeTrial.fittedModel;
  const hasSimOverride = simSpeed !== 1 || simAmpScale !== 1 || simShiftOffset !== 0;
  const simModel = createSimulatedModel(baseModel, {
    playbackSpeed: simSpeed,
    amplitudeScale: simAmpScale,
    verticalShiftOffset: simShiftOffset,
  });

  const duration = Math.max(1, activeTrial.durationSec);
  const maxAbsY = Math.max(
    18,
    Math.abs(baseModel.verticalShift) + baseModel.amplitude * 1.25,
    Math.abs(simModel.verticalShift) + simModel.amplitude * 1.25,
  );
  const yMin = -maxAbsY;
  const yMax = maxAbsY;

  const toX = (t: number) => padL + (t / duration) * plotW;
  const toY = (y: number) => padT + (1 - (y - yMin) / (yMax - yMin)) * plotH;

  // Grid & axes
  graphCtx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  graphCtx.lineWidth = 1;
  for (let s = 0; s <= Math.ceil(duration); s++) {
    const x = toX(s);
    graphCtx.beginPath();
    graphCtx.moveTo(x, padT);
    graphCtx.lineTo(x, H - padB);
    graphCtx.stroke();
    graphCtx.fillStyle = '#94a3b8';
    graphCtx.font = '11px ui-monospace, monospace';
    graphCtx.fillText(`${s}s`, x - 6, H - 12);
  }

  // Zero line & midline C
  const zeroY = toY(0);
  graphCtx.strokeStyle = 'rgba(148, 163, 184, 0.35)';
  graphCtx.beginPath();
  graphCtx.moveTo(padL, zeroY);
  graphCtx.lineTo(W - padR, zeroY);
  graphCtx.stroke();

  const midlineY = toY(baseModel.verticalShift);
  graphCtx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
  graphCtx.setLineDash([4, 4]);
  graphCtx.beginPath();
  graphCtx.moveTo(padL, midlineY);
  graphCtx.lineTo(W - padR, midlineY);
  graphCtx.stroke();
  graphCtx.setLineDash([]);

  // Y labels
  graphCtx.fillStyle = '#94a3b8';
  graphCtx.fillText(`${yMax.toFixed(0)}`, 10, padT + 6);
  graphCtx.fillText('0', 22, zeroY + 4);
  graphCtx.fillText(`${yMin.toFixed(0)}`, 10, H - padB);

  // 1. Measured samples (faint dots)
  graphCtx.fillStyle = 'rgba(163, 230, 53, 0.45)';
  for (const s of activeTrial.samples) {
    graphCtx.beginPath();
    graphCtx.arc(toX(s.t), toY(s.y), 2.1, 0, Math.PI * 2);
    graphCtx.fill();
  }

  // 2. Fitted sine model (solid sky-blue curve)
  graphCtx.strokeStyle = '#38bdf8';
  graphCtx.lineWidth = 2.2;
  graphCtx.beginPath();
  for (let i = 0; i <= 240; i++) {
    const t = (i / 240) * duration;
    const { y } = evaluateSineModel(baseModel, t);
    const px = toX(t);
    const py = toY(y);
    if (i === 0) graphCtx.moveTo(px, py);
    else graphCtx.lineTo(px, py);
  }
  graphCtx.stroke();

  // 3. Equal-time strobe dots highlighted in bright orange
  graphCtx.fillStyle = '#fb923c';
  for (const s of activeTrial.samples) {
    if (!s.isStrobe) continue;
    graphCtx.beginPath();
    graphCtx.arc(toX(s.t), toY(s.y), 4.0, 0, Math.PI * 2);
    graphCtx.fill();
  }

  // 4. Simulated override waveform (dashed pink curve)
  if (hasSimOverride) {
    graphCtx.strokeStyle = '#f472b6';
    graphCtx.lineWidth = 2.2;
    graphCtx.setLineDash([7, 5]);
    graphCtx.beginPath();
    for (let i = 0; i <= 240; i++) {
      const t = (i / 240) * duration;
      const { y } = evaluateSineModel(simModel, t);
      const px = toX(t);
      const py = toY(y);
      if (i === 0) graphCtx.moveTo(px, py);
      else graphCtx.lineTo(px, py);
    }
    graphCtx.stroke();
    graphCtx.setLineDash([]);
  }

  // Legend
  graphCtx.font = '11px ui-monospace, monospace';
  graphCtx.fillStyle = '#a3e635';
  graphCtx.fillText('● Measured', padL + 8, padT + 12);
  graphCtx.fillStyle = '#fb923c';
  graphCtx.fillText('● Strobe Δt', padL + 95, padT + 12);
  graphCtx.fillStyle = '#38bdf8';
  graphCtx.fillText('— Fitted', padL + 190, padT + 12);
  if (hasSimOverride) {
    graphCtx.fillStyle = '#f472b6';
    graphCtx.fillText('--- Simulated', padL + 265, padT + 12);
  }

  // Update text metrics
  const phiSign = baseModel.phase >= 0 ? '+' : '−';
  const cSign = baseModel.verticalShift >= 0 ? '+' : '−';
  let eqText = `[fitted] y(t) = ${baseModel.amplitude.toFixed(2)} sin(${baseModel.angularSpeed.toFixed(2)}t ${phiSign} ${Math.abs(baseModel.phase).toFixed(2)}) ${cSign} ${Math.abs(baseModel.verticalShift).toFixed(2)} ${activeTrial.unitLabel}  |  T = ${baseModel.period.toFixed(2)}s`;
  if (hasSimOverride) {
    eqText += `   →   [simulated ${simSpeed}×] A'=${simModel.amplitude.toFixed(2)}, B'=${simModel.angularSpeed.toFixed(2)}, T'=${simModel.period.toFixed(2)}s, C'=${simModel.verticalShift.toFixed(2)}`;
  }
  equationBox.textContent = eqText;

  const cf = activeTrial.circleFit;
  metricCircle.textContent = `cx=${cf.cx.toFixed(3)}, cy=${cf.cy.toFixed(3)}, R=${cf.radius.toFixed(3)}`;
  metricQuality.textContent = `Quality: ${(cf.quality * 100).toFixed(1)}% (RMS ${cf.rmsResidual.toFixed(4)})`;

  metricSine.textContent = `A=${baseModel.amplitude.toFixed(2)}, B=${baseModel.angularSpeed.toFixed(2)} rad/s, T=${baseModel.period.toFixed(2)}s`;
  metricR2.textContent = `R² = ${(baseModel.rSquared ?? 0).toFixed(4)} (${activeTrial.source} → ${baseModel.source})`;

  const strobe = analyzeStrobeClustering(activeTrial.samples, baseModel);
  metricStrobeCounts.textContent = `Extrema: ${strobe.extremaCount} (${(strobe.extremaDensityFraction * 100).toFixed(0)}%) | Mid: ${strobe.midpointCount} (${(strobe.midpointDensityFraction * 100).toFixed(0)}%)`;
  metricStrobeSteps.textContent = `Mean |Δy|: extrema ${strobe.meanExtremaStepY.toFixed(2)} vs mid ${strobe.meanMidpointStepY.toFixed(2)} ${activeTrial.unitLabel}`;
}

function tick(nowMs: number): void {
  const nowSec = nowMs / 1000;

  if (feedMode === 'webcam' && videoEl.readyState >= 2) {
    procCtx.drawImage(videoEl, 0, 0, PROC_W, PROC_H);
  } else {
    renderSyntheticLiveFrame(nowSec);
  }

  const frame = procCtx.getImageData(0, 0, PROC_W, PROC_H);
  lastFrameData = frame;
  const result = tracker.processFrame(frame, nowSec);

  emaLatencyMs = emaLatencyMs === 0 ? result.processingTimeMs : emaLatencyMs * 0.85 + result.processingTimeMs * 0.15;

  // Draw frame to display canvas
  const W = trackingCanvas.width;
  const H = trackingCanvas.height;
  trackingCtx.drawImage(procCanvas, 0, 0, W, H);

  if (result.detected) {
    liveTrail.push({ nx: result.point.nx, ny: result.point.ny });
    if (liveTrail.length > 180) liveTrail.shift();
  }

  // Capture recording window (4 seconds)
  if (isCapturing) {
    const relT = nowSec - captureStartSec;
    capturedRaw.push({ ...result.point, t: relT });
    btnCapture.textContent = `Capturing... ${Math.max(0, 4.0 - relT).toFixed(1)}s`;
    if (relT >= 4.0) {
      isCapturing = false;
      btnCapture.textContent = 'Start Capture (4s)';
      if (capturedRaw.filter((p) => p.confidence >= 0.35).length >= 20) {
        activeTrial = buildCapturedTrialFromPoints(capturedRaw, {
          id: `live-${Date.now()}`,
          label: feedMode === 'webcam' ? 'Webcam Capture' : 'Live Tracked Synthetic Capture',
          source: 'measured',
          aspectRatio: PROC_W / PROC_H,
          targetRadiusUnits: 10,
          strobeIntervalSec: 1 / 12,
        });
        drawTrialGraph();
      }
    }
  }

  // Draw motion trail
  if (liveTrail.length > 1) {
    trackingCtx.strokeStyle = 'rgba(163, 230, 53, 0.7)';
    trackingCtx.lineWidth = 2;
    trackingCtx.beginPath();
    liveTrail.forEach((pt, idx) => {
      const px = pt.nx * W;
      const py = pt.ny * H;
      if (idx === 0) trackingCtx.moveTo(px, py);
      else trackingCtx.lineTo(px, py);
    });
    trackingCtx.stroke();
  }

  // Draw ROI box
  if (result.roiBox) {
    trackingCtx.strokeStyle = result.usedRoi ? 'rgba(56, 189, 248, 0.85)' : 'rgba(251, 146, 60, 0.65)';
    trackingCtx.setLineDash([6, 4]);
    trackingCtx.lineWidth = 1.5;
    trackingCtx.strokeRect(
      result.roiBox.x * W,
      result.roiBox.y * H,
      result.roiBox.width * W,
      result.roiBox.height * H,
    );
    trackingCtx.setLineDash([]);
  }

  // Draw centroid crosshair & vertical projection guide onto right-hand number line
  if (result.state !== 'lost') {
    const cx = result.point.nx * W;
    const cy = result.point.ny * H;
    const radPx = result.point.radiusNorm * Math.min(W, H);

    // Vertical projection axis on right edge
    const axisX = W - 36;
    trackingCtx.strokeStyle = 'rgba(148, 163, 184, 0.45)';
    trackingCtx.lineWidth = 2;
    trackingCtx.beginPath();
    trackingCtx.moveTo(axisX, 24);
    trackingCtx.lineTo(axisX, H - 24);
    trackingCtx.stroke();

    // Horizontal projection ray
    trackingCtx.strokeStyle = 'rgba(251, 146, 60, 0.75)';
    trackingCtx.setLineDash([4, 4]);
    trackingCtx.beginPath();
    trackingCtx.moveTo(cx, cy);
    trackingCtx.lineTo(axisX, cy);
    trackingCtx.stroke();
    trackingCtx.setLineDash([]);

    // Projected height dot y(t)
    trackingCtx.fillStyle = '#fb923c';
    trackingCtx.beginPath();
    trackingCtx.arc(axisX, cy, 6, 0, Math.PI * 2);
    trackingCtx.fill();

    // Detected ball ring + crosshair
    trackingCtx.strokeStyle = result.detected ? '#38bdf8' : '#fb923c';
    trackingCtx.lineWidth = 2;
    trackingCtx.beginPath();
    trackingCtx.arc(cx, cy, Math.max(8, radPx), 0, Math.PI * 2);
    trackingCtx.stroke();

    trackingCtx.beginPath();
    trackingCtx.moveTo(cx - 8, cy);
    trackingCtx.lineTo(cx + 8, cy);
    trackingCtx.moveTo(cx, cy - 8);
    trackingCtx.lineTo(cx, cy + 8);
    trackingCtx.stroke();
  }

  // Update telemetry strip
  statusPill.textContent = result.state.toUpperCase();
  statusPill.className = `pill ${result.state === 'locked' ? '' : result.state}`;
  metricLatency.textContent = emaLatencyMs.toFixed(2);
  metricConf.textContent = `${Math.round(result.point.confidence * 100)}%`;
  metricRoi.textContent = result.usedRoi ? 'Gated ROI' : 'Full Frame';

  requestAnimationFrame(tick);
}

// Event bindings
trackingCanvas.addEventListener('click', (evt) => {
  if (!lastFrameData) return;
  const rect = trackingCanvas.getBoundingClientRect();
  const nx = (evt.clientX - rect.left) / rect.width;
  const ny = (evt.clientY - rect.top) / rect.height;
  tracker.calibrateAt(lastFrameData, nx, ny);
  document.querySelectorAll('[data-preset]').forEach((el) => el.classList.remove('active'));
  updateTargetUI();
});

document.querySelectorAll<HTMLButtonElement>('[data-preset]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const preset = btn.dataset.preset as ColorPresetId;
    tracker.setPreset(preset);
    tracker.reset();
    document.querySelectorAll('[data-preset]').forEach((el) => el.classList.remove('active'));
    btn.classList.add('active');
    updateTargetUI();
  });
});

document.querySelectorAll<HTMLButtonElement>('[data-demo]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const presetId = btn.dataset.demo as DemoTrialPresetId;
    activeTrial = createDemoTrial(presetId);
    document.querySelectorAll('[data-demo]').forEach((el) => el.classList.remove('active'));
    btn.classList.add('active');
    drawTrialGraph();
  });
});

document.querySelectorAll<HTMLButtonElement>('[data-speed]').forEach((btn) => {
  btn.addEventListener('click', () => {
    simSpeed = Number(btn.dataset.speed);
    document.querySelectorAll('[data-speed]').forEach((el) => el.classList.remove('active'));
    btn.classList.add('active');
    drawTrialGraph();
  });
});

sliderAmp.addEventListener('input', () => {
  simAmpScale = Number(sliderAmp.value);
  valAmpScale.textContent = `${simAmpScale.toFixed(1)}×`;
  drawTrialGraph();
});

sliderShift.addEventListener('input', () => {
  simShiftOffset = Number(sliderShift.value);
  valShiftC.textContent = `${simShiftOffset >= 0 ? '+' : ''}${simShiftOffset.toFixed(1)} cm`;
  drawTrialGraph();
});

btnModeSynthetic.addEventListener('click', enableSynthetic);
btnModeWebcam.addEventListener('click', () => void enableWebcam());

btnNetting.addEventListener('click', () => {
  nettingOverlay = !nettingOverlay;
  btnNetting.textContent = `Netting Mesh: ${nettingOverlay ? 'ON' : 'OFF'}`;
  btnNetting.classList.toggle('active', nettingOverlay);
});

btnOcclude.addEventListener('pointerdown', () => {
  occludeSynthetic = true;
});
window.addEventListener('pointerup', () => {
  occludeSynthetic = false;
});

btnCapture.addEventListener('click', () => {
  if (isCapturing) return;
  capturedRaw = [];
  captureStartSec = performance.now() / 1000;
  isCapturing = true;
});

btnClear.addEventListener('click', () => {
  liveTrail.length = 0;
  tracker.reset();
});

// Initialize
updateTargetUI();
document.querySelector('[data-demo="standard"]')?.classList.add('active');
drawTrialGraph();
requestAnimationFrame(tick);

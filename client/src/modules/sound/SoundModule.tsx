import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  A4_FREQ_HZ,
  PIANO_OCTAVE_KEYS,
  WebAudioTonePlayer,
  detectPitchAutocorrelation,
  findRisingZeroCrossing,
  frequencyToMusicalNote,
  generateToneSamples,
  type MusicalNoteInfo,
} from './soundEngine';

export interface SoundModuleProps {
  /** Optional callback whenever the active frequency or input mode changes */
  onSummaryChange?: (summary: {
    mode: 'synth' | 'mic';
    frequencyHz: number;
    periodMs: number;
    noteName: string;
  }) => void;
}

const SCOPE_WINDOW_MS = 10.0; // Fixed 10ms window so doubling f visibly halves period T

export const SoundModule: React.FC<SoundModuleProps> = ({ onSummaryChange }) => {
  const [selectedFreqHz, setSelectedFreqHz] = useState<number>(A4_FREQ_HZ);
  const [ghostFreqHz, setGhostFreqHz] = useState<number | null>(A4_FREQ_HZ);
  const [isAudioOn, setIsAudioOn] = useState<boolean>(false);
  const [isMicActive, setIsMicActive] = useState<boolean>(false);
  const [micError, setMicError] = useState<string | null>(null);
  const [micNote, setMicNote] = useState<MusicalNoteInfo | null>(null);
  const [micConfidence, setMicConfidence] = useState<number>(0);
  const [revealFormula, setRevealFormula] = useState<boolean>(false);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const tonePlayerRef = useRef<WebAudioTonePlayer | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const micBufferRef = useRef<Float32Array<ArrayBuffer> | null>(null);

  const activeNote = useMemo<MusicalNoteInfo>(() => {
    if (isMicActive && micNote) return micNote;
    return frequencyToMusicalNote(selectedFreqHz);
  }, [isMicActive, micNote, selectedFreqHz]);

  useEffect(() => {
    onSummaryChange?.({
      mode: isMicActive ? 'mic' : 'synth',
      frequencyHz: activeNote.frequencyHz,
      periodMs: activeNote.periodMs,
      noteName: activeNote.noteName,
    });
  }, [activeNote, isMicActive, onSummaryChange]);

  // Clean up Web Audio & Mic resources on unmount
  useEffect(() => {
    return () => {
      tonePlayerRef.current?.dispose();
      micStreamRef.current?.getTracks().forEach((tr) => tr.stop());
      void micCtxRef.current?.close();
    };
  }, []);

  const stopMic = useCallback(() => {
    micStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    micStreamRef.current = null;
    void micCtxRef.current?.close();
    micCtxRef.current = null;
    analyserRef.current = null;
    micBufferRef.current = null;
    setIsMicActive(false);
    setMicNote(null);
    setMicConfidence(0);
  }, []);

  const toggleMic = useCallback(async () => {
    if (isMicActive) {
      stopMic();
      return;
    }

    setMicError(null);
    // Stop synthesizer tone so mic doesn't just hear our own oscillator
    tonePlayerRef.current?.stopTone();
    setIsAudioOn(false);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setMicError('Microphone API unavailable in this browser. Using synthetic tone mode.');
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
        video: false,
      });
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const source = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      source.connect(analyser);

      micStreamRef.current = stream;
      micCtxRef.current = ctx;
      analyserRef.current = analyser;
      micBufferRef.current = new Float32Array(new ArrayBuffer(analyser.fftSize * 4));
      setIsMicActive(true);
    } catch {
      setMicError('Microphone permission declined or unavailable — staying in synthetic tone mode.');
    }
  }, [isMicActive, stopMic]);

  const selectFrequency = useCallback(
    (freqHz: number, playIfEnabled = true) => {
      if (isMicActive) stopMic();
      setSelectedFreqHz(freqHz);
      if (playIfEnabled && isAudioOn) {
        if (!tonePlayerRef.current) tonePlayerRef.current = new WebAudioTonePlayer();
        tonePlayerRef.current.startTone(freqHz);
      }
    },
    [isAudioOn, isMicActive, stopMic],
  );

  const toggleAudio = useCallback(() => {
    if (isMicActive) stopMic();
    if (!tonePlayerRef.current) {
      tonePlayerRef.current = new WebAudioTonePlayer();
    }
    if (isAudioOn) {
      tonePlayerRef.current.stopTone();
      setIsAudioOn(false);
    } else {
      tonePlayerRef.current.startTone(selectedFreqHz);
      setIsAudioOn(true);
    }
  }, [isAudioOn, isMicActive, selectedFreqHz, stopMic]);

  const compareOctaveA4A5 = useCallback(() => {
    if (isMicActive) stopMic();
    setGhostFreqHz(A4_FREQ_HZ);
    const nextFreq = Math.abs(selectedFreqHz - 880) < 1 ? 440 : 880;
    selectFrequency(nextFreq, true);
  }, [isMicActive, selectFrequency, selectedFreqHz, stopMic]);

  // 60fps Oscilloscope & Live Pitch Loop
  useEffect(() => {
    let rafId = 0;
    let lastPitchUpdateMs = 0;

    const renderFrame = (nowMs: number) => {
      const canvas = canvasRef.current;
      if (canvas) {
        const ctx = canvas.getContext('2d');
        if (ctx) {
          const dpr = Math.min(window.devicePixelRatio || 1, 2);
          const rect = canvas.getBoundingClientRect();
          const cssW = Math.max(320, Math.round(rect.width || 680));
          const cssH = Math.max(220, Math.round(rect.height || 280));

          if (
            canvas.width !== Math.round(cssW * dpr) ||
            canvas.height !== Math.round(cssH * dpr)
          ) {
            canvas.width = Math.round(cssW * dpr);
            canvas.height = Math.round(cssH * dpr);
          }

          ctx.save();
          ctx.scale(dpr, dpr);

          // Obsidian background
          const bg = ctx.createLinearGradient(0, 0, 0, cssH);
          bg.addColorStop(0, '#F7F3EA');
          bg.addColorStop(1, '#F7F3EA');
          ctx.fillStyle = bg;
          ctx.fillRect(0, 0, cssW, cssH);

          const padL = 44;
          const padR = 22;
          const padT = 32;
          const padB = 34;
          const plotW = cssW - padL - padR;
          const plotH = cssH - padT - padB;
          const midY = padT + plotH * 0.5;
          const ampPx = plotH * 0.36;

          const toX = (ms: number) => padL + (ms / SCOPE_WINDOW_MS) * plotW;

          // Time grid (every 1 ms)
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          for (let ms = 0; ms <= SCOPE_WINDOW_MS; ms += 1) {
            const x = toX(ms);
            ctx.strokeStyle =
              ms % 2 === 0 ? 'rgba(24, 22, 19, 0.10)' : 'rgba(24, 22, 19, 0.06)';
            ctx.lineWidth = 1;
            ctx.beginPath();
            ctx.moveTo(x, padT);
            ctx.lineTo(x, cssH - padB);
            ctx.stroke();

            if (ms % 2 === 0) {
              ctx.fillStyle = '#64748b';
              ctx.fillText(`${ms}ms`, x - 10, cssH - 12);
            }
          }

          // Center midline
          ctx.strokeStyle = 'rgba(24, 22, 19, 0.28)';
          ctx.beginPath();
          ctx.moveTo(padL, midY);
          ctx.lineTo(cssW - padR, midY);
          ctx.stroke();

          // Optional A4 440 Hz baseline ghost wave
          if (ghostFreqHz !== null) {
            ctx.strokeStyle = 'rgba(167, 139, 250, 0.55)';
            ctx.lineWidth = 1.6;
            ctx.setLineDash([6, 4]);
            ctx.beginPath();
            const steps = 260;
            for (let i = 0; i <= steps; i++) {
              const tMs = (i / steps) * SCOPE_WINDOW_MS;
              const yVal = Math.sin(Math.PI * 2 * ghostFreqHz * (tMs / 1000));
              const px = toX(tMs);
              const py = midY - yVal * ampPx;
              if (i === 0) ctx.moveTo(px, py);
              else ctx.lineTo(px, py);
            }
            ctx.stroke();
            ctx.setLineDash([]);
          }

          // Sample either live mic AnalyserNode or smooth synthetic wave
          let drawSamples: Float32Array;
          let sampleRate = 44100;
          let measuredFreq: number | null = selectedFreqHz;

          if (isMicActive && analyserRef.current && micBufferRef.current && micCtxRef.current) {
            analyserRef.current.getFloatTimeDomainData(micBufferRef.current);
            drawSamples = micBufferRef.current;
            sampleRate = micCtxRef.current.sampleRate;

            if (nowMs - lastPitchUpdateMs > 90) {
              lastPitchUpdateMs = nowMs;
              const pitch = detectPitchAutocorrelation(drawSamples, sampleRate);
              setMicConfidence(pitch.confidence);
              if (pitch.note && pitch.confidence > 0.65) {
                setMicNote(pitch.note);
              }
            }
            measuredFreq = micNote?.frequencyHz ?? null;
          } else {
            const animPhase = isAudioOn ? (nowMs / 1000) * 6 : 0;
            drawSamples = generateToneSamples({
              frequencyHz: selectedFreqHz,
              sampleRate,
              length: 2048,
              amplitude: 0.92,
              phaseRad: animPhase,
            });
          }

          // Trigger-lock at first rising zero-crossing
          const zcIdx = findRisingZeroCrossing(drawSamples, Math.floor(drawSamples.length * 0.5));
          const samplesInWindow = Math.min(
            drawSamples.length - zcIdx - 1,
            Math.floor((SCOPE_WINDOW_MS / 1000) * sampleRate),
          );

          // Main glowing waveform trace
          ctx.save();
          ctx.strokeStyle = isMicActive ? '#0D8A65' : '#1C4ED8';
          ctx.shadowColor = isMicActive ? 'rgba(52, 211, 153, 0.5)' : 'rgba(34, 211, 238, 0.55)';
          ctx.shadowBlur = 10;
          ctx.lineWidth = 2.3;
          ctx.beginPath();

          for (let i = 0; i <= samplesInWindow; i++) {
            const tMs = (i / sampleRate) * 1000;
            const px = toX(tMs);
            const sample = Math.max(-1.15, Math.min(1.15, drawSamples[zcIdx + i] * (isMicActive ? 2.4 : 1.0)));
            const py = midY - sample * ampPx;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.stroke();
          ctx.restore();

          // Draw amber 1-period bracket T = 1/f ms
          const displayFreq = measuredFreq ?? selectedFreqHz;
          const periodMs = 1000 / Math.max(20, displayFreq);
          if (periodMs <= SCOPE_WINDOW_MS) {
            const x0 = toX(0);
            const x1 = toX(periodMs);
            const bracketY = padT + 10;

            ctx.strokeStyle = '#D98A00';
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(x0, bracketY - 4);
            ctx.lineTo(x0, bracketY + 4);
            ctx.moveTo(x0, bracketY);
            ctx.lineTo(x1, bracketY);
            ctx.moveTo(x1, bracketY - 4);
            ctx.lineTo(x1, bracketY + 4);
            ctx.stroke();

            ctx.fillStyle = '#fde68a';
            ctx.font = '11px ui-monospace, SFMono-Regular, Menlo, monospace';
            ctx.fillText(`T = ${periodMs.toFixed(2)} ms`, x1 + 8, bracketY + 4);
          }

          // Top-right legend
          ctx.font = '10px ui-monospace, SFMono-Regular, Menlo, monospace';
          if (ghostFreqHz !== null) {
            ctx.fillStyle = '#c4b5fd';
            ctx.fillText(`--- Ghost ${ghostFreqHz.toFixed(0)} Hz (T=${(1000 / ghostFreqHz).toFixed(2)}ms)`, cssW - 220, padT - 12);
          }

          ctx.restore();
        }
      }

      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => cancelAnimationFrame(rafId);
  }, [ghostFreqHz, isAudioOn, isMicActive, micNote?.frequencyHz, selectedFreqHz]);

  const isDoubleOctaveActive = Math.abs(selectedFreqHz - 880) < 1 && !isMicActive;
  const whiteKeys = PIANO_OCTAVE_KEYS.filter((k) => !k.isSharp);
  const blackKeys = PIANO_OCTAVE_KEYS.filter((k) => k.isSharp);

  return (
    <div className="flex flex-col gap-4 text-[#181613]">
      {/* Live-Microphone-First Editorial Header Bar */}
      <div className="px-6 py-4 border-b border-[#181613]/15 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-3">
            <h2 className="font-serif-editorial text-[28px] leading-none text-[#181613]">
              Mathematics in <em className="italic text-[#1C4ED8]">Sound</em>
            </h2>
            <span
              className={`font-mono text-[12px] font-bold ${
                isMicActive ? 'text-[#0D8A65]' : 'text-[#7C3AED]'
              }`}
            >
              ● {isMicActive ? 'LIVE MIC · MEASURED' : 'READY FOR LIVE MIC'}
            </span>
          </div>
          <p className="text-[14px] font-medium text-[#2D2924] mt-1">
            Whistle, hum, or sing into your microphone to see live acoustic waves h = A sin(2πft) &amp; period T = 1/f
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => void toggleMic()}
            className={`px-5 py-2 rounded-full text-[14.5px] font-bold transition cursor-pointer ${
              isMicActive
                ? 'bg-[#E63B2E] text-[#F7F3EA] shadow-[0_0_0_4px_rgba(230,59,46,0.2)]'
                : 'bg-[#181613] hover:bg-[#E63B2E] text-[#F7F3EA]'
            }`}
          >
            {isMicActive ? '● Stop Live Mic' : 'Start Live Mic — Whistle, Hum, or Sing'}
          </button>

          <span className="h-5 w-px bg-[#181613]/20 hidden sm:inline-block" />

          <button
            type="button"
            onClick={compareOctaveA4A5}
            className={`text-[14px] font-bold pb-0.5 transition cursor-pointer ${
              isDoubleOctaveActive
                ? 'text-[#D98A00] border-b-2 border-[#D98A00]'
                : 'text-[#1C4ED8] hover:text-[#181613]'
            }`}
          >
            {isDoubleOctaveActive ? 'A5 880 Hz (2× A4)' : 'Compare A4 ↔ A5 (2× f)'}
          </button>

          <button
            type="button"
            onClick={toggleAudio}
            className={`text-[14px] font-bold pb-0.5 transition cursor-pointer ${
              isAudioOn
                ? 'text-[#0D8A65] border-b-2 border-[#0D8A65]'
                : 'text-[#2D2924] hover:text-[#181613]'
            }`}
          >
            {isAudioOn ? 'Tone: ON' : 'Play Tone'}
          </button>
        </div>
      </div>

      {micError && (
        <div className="px-3.5 py-2 rounded-xl bg-amber-500/10 border border-amber-400/35 text-[13.5px] text-[#8A4E00] font-bold">
          {micError}
        </div>
      )}

      {/* Main 2-column Stage */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* Left: Oscilloscope */}
        <div className="lg:col-span-7 studio-glass rounded-2xl p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[13.5px] font-mono uppercase tracking-wider text-[#2D2924]">
              Trigger-Locked Oscilloscope (10 ms Window)
            </span>
            <label className="flex items-center gap-2 text-[13.5px] text-[#181613]/85 cursor-pointer">
              <input
                type="checkbox"
                checked={ghostFreqHz !== null}
                onChange={(e) => setGhostFreqHz(e.target.checked ? A4_FREQ_HZ : null)}
                className="accent-violet-400"
              />
              <span>Overlay A4 (440 Hz) Ghost</span>
            </label>
          </div>

          <div className="rounded-xl overflow-hidden border border-[#181613]/12 bg-[#F7F3EA]">
            <canvas ref={canvasRef} className="w-full h-[270px] block" />
          </div>

          {/* Equation linking Sound back to Rotation */}
          <div className="studio-glass-subtle rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 font-mono text-[13.5px]">
            <span className="text-[#1C4ED8]">
              h = A sin(2π · <strong className="text-[#D98A00]">{activeNote.frequencyHz.toFixed(1)}</strong> · t)
            </span>
            <span className="text-[#2D2924]">
              B = 2πf = <strong className="text-[#0D8A65]">{activeNote.angularSpeedRadPerSec.toFixed(0)} rad/s</strong>
            </span>
          </div>

          {/* Interactive Piano Keyboard (C4 -> C5) + A5 Octave Jump */}
          <div className="studio-glass-subtle rounded-xl p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between text-[13.5px]">
              <span className="text-[#181613]/85 font-medium">
                Interactive Octave Explorer (C4 → C5 + A5)
              </span>
              <span className="font-mono text-[11px] text-[#2D2924]">
                Ratio vs A4: {(activeNote.frequencyHz / A4_FREQ_HZ).toFixed(3)}×
              </span>
            </div>

            <div className="relative flex gap-1 select-none">
              {whiteKeys.map((key) => {
                const isSelected = !isMicActive && Math.abs(selectedFreqHz - key.frequencyHz) < 0.8;
                return (
                  <button
                    key={key.id}
                    type="button"
                    onClick={() => selectFrequency(key.frequencyHz, true)}
                    className={`flex-1 h-20 rounded-b-lg border flex flex-col items-center justify-end pb-1.5 transition ${
                      isSelected
                        ? 'bg-cyan-400/25 border-cyan-300 text-[#1C4ED8] font-bold shadow-[0_0_12px_rgba(34,211,238,0.35)]'
                        : 'bg-[#FBF9F4] border-[#181613]/15 text-[#181613]/85 hover:bg-[#EFEAE0]'
                    }`}
                  >
                    <span className="text-[11px] font-mono font-semibold">{key.noteName}</span>
                    <span className="text-[9px] font-mono text-[#2D2924]">
                      {key.frequencyHz.toFixed(0)}
                    </span>
                  </button>
                );
              })}

              {/* Dedicated A5 880 Hz octave comparison key */}
              <button
                type="button"
                onClick={() => selectFrequency(880, true)}
                className={`w-16 h-20 rounded-b-lg border flex flex-col items-center justify-end pb-1.5 transition ${
                  isDoubleOctaveActive
                    ? 'bg-amber-400/25 border-amber-300 text-[#8A4E00] font-bold shadow-[0_0_12px_rgba(251,191,36,0.35)]'
                    : 'bg-amber-500/10 border-amber-500/40 text-[#8A4E00] font-bold hover:bg-amber-500/20'
                }`}
              >
                <span className="text-[11px] font-mono font-semibold">A5</span>
                <span className="text-[9px] font-mono text-[#D98A00]/80">880 Hz</span>
              </button>
            </div>

            {/* Sharp / accidental strip */}
            <div className="flex flex-wrap gap-1.5 pt-0.5">
              {blackKeys.map((key) => {
                const isSelected = !isMicActive && Math.abs(selectedFreqHz - key.frequencyHz) < 0.8;
                return (
                  <button
                    key={key.id}
                    type="button"
                    onClick={() => selectFrequency(key.frequencyHz, true)}
                    className={`px-2.5 py-1 rounded-md border text-[10px] font-mono transition ${
                      isSelected
                        ? 'bg-cyan-500/25 border-cyan-300 text-[#1C4ED8] font-bold'
                        : 'bg-[#F7F3EA] border-[#181613]/12 text-[#2D2924] hover:border-slate-600'
                    }`}
                  >
                    {key.noteName} ({key.frequencyHz.toFixed(0)} Hz)
                  </button>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right: Pitch Readout, Period Comparison & Exponential Law */}
        <div className="lg:col-span-5 studio-glass rounded-2xl p-4 flex flex-col justify-between gap-3">
          {/* Primary Note + Frequency + Period Cards */}
          <div className="grid grid-cols-3 gap-2">
            <div className="studio-glass-subtle rounded-xl p-3 text-center">
              <div className="text-[10px] font-mono text-[#2D2924]">NOTE</div>
              <div className="text-2xl font-mono font-bold text-[#1C4ED8] mt-0.5">
                {activeNote.noteName}
              </div>
              <div className="text-[10px] font-mono text-[#2D2924] mt-0.5">
                {activeNote.centsError >= 0 ? '+' : ''}
                {activeNote.centsError.toFixed(0)}¢
              </div>
            </div>

            <div className="studio-glass-subtle rounded-xl p-3 text-center">
              <div className="text-[10px] font-mono text-[#2D2924]">FREQUENCY f</div>
              <div className="text-xl font-mono font-bold text-[#0D8A65] mt-1">
                {activeNote.frequencyHz.toFixed(1)}
              </div>
              <div className="text-[10px] font-mono text-[#2D2924] mt-0.5">Hz (cycles/s)</div>
            </div>

            <div className="studio-glass-subtle rounded-xl p-3 text-center">
              <div className="text-[10px] font-mono text-[#2D2924]">PERIOD T = 1/f</div>
              <div className="text-xl font-mono font-bold text-[#D98A00] mt-1">
                {activeNote.periodMs.toFixed(2)}
              </div>
              <div className="text-[10px] font-mono text-[#2D2924] mt-0.5">ms / cycle</div>
            </div>
          </div>

          {/* Cents Tuning Gauge / Mic Signal Indicator */}
          <div className="studio-glass-subtle rounded-xl p-3">
            <div className="flex items-center justify-between text-[11px] font-mono mb-2">
              <span className="text-[#2D2924]">
                {isMicActive ? 'LIVE HUM / WHISTLE TUNER' : 'PITCH TUNING ACCURACY'}
              </span>
              <span className="text-[#0D8A65]">
                {isMicActive ? `Conf ${Math.round(micConfidence * 100)}%` : 'Exact Equal Temp'}
              </span>
            </div>
            <div className="relative h-3 rounded-full bg-[#FBF9F4] border border-[#181613]/12 overflow-hidden">
              <div className="absolute left-1/2 top-0 bottom-0 w-0.5 bg-emerald-400/80" />
              <div
                className="absolute top-0.5 bottom-0.5 w-2.5 rounded-full bg-cyan-300 shadow-[0_0_8px_rgba(34,211,238,0.8)] transition-all duration-75"
                style={{
                  left: `calc(${Math.max(4, Math.min(96, 50 + activeNote.centsError))}% - 5px)`,
                }}
              />
            </div>
            <div className="flex justify-between text-[10px] font-mono text-[#2D2924] mt-1">
              <span>−50¢ flat</span>
              <span>0¢ in tune</span>
              <span>+50¢ sharp</span>
            </div>
          </div>

          {/* Parallel Discovery Box: Rotation vs Sound */}
          <div className="studio-glass-subtle rounded-xl p-3 space-y-1.5">
            <div className="text-[11px] font-mono uppercase tracking-wider text-[#7C3AED]">
              Same Inverse Law as Rotation!
            </div>
            <div className="grid grid-cols-2 gap-2 text-[13.5px] font-mono pt-1">
              <div className="bg-[#F7F3EA] rounded-lg p-2 border border-[#181613]/12">
                <div className="text-[#2D2924] text-[10px]">A4 Reference</div>
                <div className="text-[#7C3AED] font-semibold">440 Hz</div>
                <div className="text-[#2D2924] text-[10px]">T = 2.27 ms</div>
              </div>
              <div className="bg-[#F7F3EA] rounded-lg p-2 border border-[#181613]/12">
                <div className="text-[#2D2924] text-[10px]">A5 (+1 Octave)</div>
                <div className="text-[#D98A00] font-semibold">880 Hz (2×)</div>
                <div className="text-[#0D8A65] text-[10px]">T = 1.14 ms (½)</div>
              </div>
            </div>
          </div>

          {/* Formula Reveal */}
          <div className="studio-glass-subtle rounded-xl p-3 flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-[13.5px] font-medium text-[#181613]/85">
                {revealFormula ? 'Exponential Octave Law' : 'How do semitones step up?'}
              </span>
              <button
                type="button"
                onClick={() => setRevealFormula((v) => !v)}
                className="px-2.5 py-1 rounded-lg text-[11px] font-mono bg-amber-500/15 border border-amber-400/40 text-[#8A4E00] font-bold hover:bg-amber-500/25"
              >
                {revealFormula ? 'Hide Formula' : 'Reveal fₙ = f₀ · 2^(n/12)'}
              </button>
            </div>
            {revealFormula ? (
              <div className="font-mono text-[13.5px] bg-[#F7F3EA] border border-amber-500/30 rounded-lg px-3 py-2 text-[#8A4E00] font-bold">
                fₙ = 440 · 2^(n/12) Hz &nbsp;|&nbsp; +12 semitones ⇒ 2× f &amp; ½ T
              </div>
            ) : (
              <p className="text-[11px] text-[#2D2924] leading-relaxed">
                Click <span className="font-mono text-[#D98A00]">Compare A4 ↔ A5</span> and count the
                wave cycles inside the 10 ms window. Musical octaves multiply frequency by{' '}
                <span className="font-mono text-[#1C4ED8]">2</span> — never adding a fixed Hz!
              </p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

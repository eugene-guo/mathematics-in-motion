import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Play, Square, X } from 'lucide-react';
import type { AppControlAPI, LearningStage, TutorToolCall } from '../../../shared/contracts';
import { formatToolActionSummary } from '../ai/toolSummary';
import { ASSET_BASE } from '../copyMode';

/**
 * The coach panel for the keyless copy. Each stage's three questions play an
 * answer recorded once from Gemini Live (same instructions, tools and voice as
 * the full version): the audio, its words as they are spoken, and the screen
 * actions Gemini took, fired at the moment it took them. No model is called.
 */

export interface RecordedMoment {
  id: string;
  stage: LearningStage;
  prompt: string;
  /** Path under ASSET_BASE, e.g. 'coach/cluster-1.m4a'. */
  audio: string;
  durationSec: number;
  /** Text Gemini spoke, keyed to the audio clock in seconds. */
  transcript: Array<{ t: number; text: string }>;
  /** Screen actions Gemini took, keyed to the audio clock in seconds. */
  tools: Array<{ t: number; call: TutorToolCall }>;
}

export interface RecordedMomentsFile {
  recordedOn: string;
  model: string;
  voice: string;
  moments: RecordedMoment[];
}

interface RecordedCoachDockProps {
  open: boolean;
  currentStage: LearningStage;
  activeModule: string;
  onToggleOpen: () => void;
  api: AppControlAPI;
  onToolToast: (summary: string) => void;
}

const STAGE_NAMES: Record<LearningStage, string> = {
  predict: 'Predict',
  capture: 'Capture',
  project: 'Project',
  cluster: 'Cluster',
  construct: 'Construct',
  explain: 'Explain',
  experiment: 'Experiment',
  reflect: 'Reflect',
};

export const RecordedCoachDock: React.FC<RecordedCoachDockProps> = ({
  open,
  currentStage,
  activeModule,
  onToggleOpen,
  api,
  onToolToast,
}) => {
  const [file, setFile] = useState<RecordedMomentsFile | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [shown, setShown] = useState<RecordedMoment | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [chunksShown, setChunksShown] = useState(0);
  const [toolLines, setToolLines] = useState<string[]>([]);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const firedRef = useRef<Set<number>>(new Set());
  const chunksShownRef = useRef(0);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch(`${ASSET_BASE}coach/moments.json`)
      .then((r) => (r.ok ? (r.json() as Promise<RecordedMomentsFile>) : Promise.reject(new Error(String(r.status)))))
      .then((data) => {
        if (!cancelled) setFile(data);
      })
      .catch(() => {
        if (!cancelled) setLoadFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const stopLoop = () => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
  };

  const fireTool = useCallback(
    (call: TutorToolCall) => {
      api.executeToolCall(call);
      const summary = formatToolActionSummary(call);
      onToolToast(summary);
      setToolLines((prev) => [...prev, summary]);
    },
    [api, onToolToast],
  );

  const stop = useCallback(() => {
    stopLoop();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setPlayingId(null);
  }, []);

  useEffect(() => stop, [stop]);

  // Leaving the Ferris wheel for Bounce, Sound or Flight ends any answer in progress.
  useEffect(() => {
    if (activeModule !== 'rotation') stop();
  }, [activeModule, stop]);

  const play = useCallback(
    (moment: RecordedMoment) => {
      stop();
      const audio = new Audio(`${ASSET_BASE}${moment.audio}`);
      audioRef.current = audio;
      firedRef.current = new Set();
      chunksShownRef.current = 0;
      setShown(moment);
      setPlayingId(moment.id);
      setChunksShown(0);
      setToolLines([]);
      setAudioBlocked(false);

      const sync = (t: number) => {
        let n = 0;
        while (n < moment.transcript.length && moment.transcript[n].t <= t) n++;
        if (n !== chunksShownRef.current) {
          chunksShownRef.current = n;
          setChunksShown(n);
        }
        moment.tools.forEach((tool, i) => {
          if (tool.t <= t && !firedRef.current.has(i)) {
            firedRef.current.add(i);
            fireTool(tool.call);
          }
        });
      };

      const tick = () => {
        if (audioRef.current !== audio) return;
        sync(audio.currentTime);
        if (!audio.paused && !audio.ended) rafRef.current = requestAnimationFrame(tick);
      };

      audio.addEventListener('playing', () => {
        stopLoop();
        rafRef.current = requestAnimationFrame(tick);
      });
      audio.addEventListener('ended', () => {
        if (audioRef.current !== audio) return;
        sync(Number.POSITIVE_INFINITY);
        stopLoop();
        audioRef.current = null;
        setPlayingId(null);
      });

      // Called inside the click, so browsers treat it as the user's own play.
      audio.play().catch(() => {
        if (audioRef.current !== audio) return;
        // Sound blocked or missing: still show the words and the screen actions.
        setAudioBlocked(true);
        sync(Number.POSITIVE_INFINITY);
        audioRef.current = null;
        setPlayingId(null);
      });
    },
    [fireTool, stop],
  );

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [chunksShown, toolLines, shown]);

  if (!open) return null;

  const onWheel = activeModule === 'rotation';
  const stageMoments = (file?.moments ?? []).filter((m) => m.stage === currentStage);
  const spoken = shown
    ? shown.transcript
        .slice(0, chunksShown)
        .map((c) => c.text)
        .join('')
        .trim()
    : '';

  return (
    <aside className="w-[348px] xl:w-[368px] shrink-0 h-full bg-[#F3EEE3] border-l border-[#181613]/12 flex flex-col z-20">
      <div className="px-5 py-3.5 border-b border-[#181613]/12 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="relative w-8 h-8 flex items-center justify-center">
            {playingId && <span className="absolute inset-0 rounded-full bg-[#0D8A65]/25 animate-ping" />}
            <span
              className={`w-6 h-6 rounded-full transition-transform duration-150 ${
                playingId ? 'bg-[#0D8A65] scale-105' : 'bg-[#181613]'
              }`}
            />
          </div>
          <div className="leading-tight">
            <div className="font-serif-editorial text-[24px] text-[#181613] leading-none">
              Gemini <em className="italic text-[#E63B2E]">Coach</em>
            </div>
            <div className="mt-1 font-mono text-[11.5px] font-bold text-[#D98A00]">● RECORDED</div>
          </div>
        </div>
        <button
          onClick={onToggleOpen}
          className="p-1 text-[#2D2924] hover:text-[#181613] transition cursor-pointer"
          title="Close the coach panel"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="px-5 py-2.5 bg-[#EBE5D8]/75 border-b border-[#181613]/10 text-[13.5px] font-medium text-[#2D2924] leading-snug">
        In the full version the coach listens and answers live. Here you hear how it answered
        these questions, and it moves the screen the way it did.
      </div>

      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-3">
        {shown ? (
          <>
            <div className="flex flex-col gap-1">
              <div className="font-mono text-[11px] font-bold uppercase tracking-[0.1em] text-[#1C4ED8]">
                Asked at {STAGE_NAMES[shown.stage]}
              </div>
              <p className="text-[15px] leading-[1.45] font-semibold text-[#181613] m-0">{shown.prompt}</p>
            </div>
            <div className="flex flex-col gap-1">
              <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-[0.1em]">
                <span className="text-[#E63B2E]">Gemini</span>
                <span className="text-[#2D2924]">{playingId ? 'speaking' : 'recorded answer'}</span>
              </div>
              <p className="text-[15.5px] leading-[1.52] font-medium text-[#181613] m-0 min-h-[1.5em]">
                {spoken || (playingId ? '…' : '')}
              </p>
            </div>
            {toolLines.map((line, i) => (
              <div
                key={`${i}-${line}`}
                className="border-l-2 border-[#0D8A65] pl-3 py-0.5 font-mono text-[12px] font-bold text-[#0D8A65]"
              >
                {line}
              </div>
            ))}
            {audioBlocked && (
              <p className="text-[13px] text-[#2D2924] m-0">
                The sound did not start in this browser, so the words are shown in full.
              </p>
            )}
          </>
        ) : (
          <p className="text-[15px] leading-[1.52] text-[#2D2924] m-0">
            Pick a question below. You will hear Gemini&rsquo;s recorded answer, see its words as it
            speaks, and watch it drive the wheel and the graph.
          </p>
        )}
      </div>

      <div className="px-5 py-3 border-t border-[#181613]/12 flex flex-col gap-2">
        {!onWheel ? (
          <p className="text-[13.5px] leading-snug text-[#2D2924] m-0">
            The coach was recorded on the eight Ferris wheel stages. Go back to Rotation to hear it.
          </p>
        ) : loadFailed ? (
          <p className="text-[13.5px] leading-snug text-[#2D2924] m-0">
            The recorded answers could not be loaded. Refresh the page to try again.
          </p>
        ) : !file ? (
          <p className="text-[13.5px] leading-snug text-[#2D2924] m-0">Loading the recorded answers…</p>
        ) : (
          stageMoments.map((m) => {
            const isPlaying = playingId === m.id;
            return (
              <button
                key={m.id}
                onClick={() => (isPlaying ? stop() : play(m))}
                className={`text-left text-[14px] font-semibold transition flex items-center justify-between gap-3 cursor-pointer ${
                  isPlaying ? 'text-[#0D8A65]' : 'text-[#181613] hover:text-[#E63B2E]'
                }`}
                title={isPlaying ? 'Stop' : 'Play the recorded answer'}
              >
                <span className="leading-snug">{m.prompt}</span>
                <span className="shrink-0 flex items-center gap-1.5 font-mono text-[12px] font-bold text-[#E63B2E]">
                  {isPlaying ? <Square className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  {Math.round(m.durationSec)} s
                </span>
              </button>
            );
          })
        )}
      </div>

      <div className="px-5 py-3 border-t border-[#181613]/12 text-[12px] leading-snug text-[#2D2924]">
        {file
          ? `Recorded from Gemini Live (${file.model}) on ${file.recordedOn}, with the same instructions as the full version. Nothing on this page calls a model.`
          : 'Recorded from Gemini Live, with the same instructions as the full version. Nothing on this page calls a model.'}
      </div>
    </aside>
  );
};

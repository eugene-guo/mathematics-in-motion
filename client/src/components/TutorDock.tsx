import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, X, Radio } from 'lucide-react';
import type {
  AppControlAPI,
  ConceptObjectiveId,
  LearningStage,
  ObjectiveAssessment,
  TutorToolCall,
} from '../../../shared/contracts';
import {
  GeminiLiveAudioClient,
  type LiveConnectionState,
} from '../ai/liveAudioClient';

interface TutorMessage {
  id: string;
  role: 'student' | 'tutor' | 'tool';
  text: string;
  provider?: string;
}

interface TutorDockProps {
  open: boolean;
  currentStage: LearningStage;
  onToggleOpen: () => void;
  api: AppControlAPI;
  liveClientRef: React.MutableRefObject<GeminiLiveAudioClient | null>;
  masteredCount: number;
  totalObjectives: number;
  pendingPrompt?: string | null;
  onConsumePendingPrompt?: () => void;
  onMergeAssessments: (
    updates: Partial<Record<ConceptObjectiveId, ObjectiveAssessment>>
  ) => void;
  onToolToast: (summary: string) => void;
}

const STAGE_STARTERS: Record<
  LearningStage,
  { cue: string; prompts: string[] }
> = {
  predict: {
    cue: 'Talk out your intuition before or while sketching — why do you think height h takes that shape?',
    prompts: [
      'I think height h rises in a sharp zigzag',
      'I think it curves smoothly at the top',
      'What happens to vertical speed at the peak?',
    ],
  },
  capture: {
    cue: 'Spin your ball or watch the wheel — notice how steady the rotation speed stays around the circle.',
    prompts: [
      'How does the tracker fit a circle?',
      'What stays constant while spinning?',
      'Switch to the Large A demo spin',
    ],
  },
  project: {
    cue: 'Follow the red projection beam from the capsule to the vertical height line.',
    prompts: [
      'Why does circular motion become 1D up-and-down?',
      'Where is the capsule moving fastest vertically?',
      'Show me the 2D Edge view',
    ],
  },
  cluster: {
    cue: 'Look at the equal-time strobe dots on the wheel vs on the vertical line — what pattern jumps out?',
    prompts: [
      'Why do dots cluster at the top?',
      'Why are dots spread out in the middle?',
      'Highlight extrema clustering',
    ],
  },
  construct: {
    cue: 'Compare your Stage 1 sketch against the smooth wave formed by the dots — where did intuition differ?',
    prompts: [
      'Why is the real graph curved instead of zigzag?',
      'Replay the graph-building animation',
      'Why do dots cluster at the top?',
    ],
  },
  explain: {
    cue: 'Scrub the slope lens along the wave — link vertical speed v_h to steepness dh/dt.',
    prompts: [
      'Why is the slope zero at the peak?',
      'Where is the wave steepest?',
      'How does dot spacing prove the slope?',
    ],
  },
  experiment: {
    cue: 'Ask me to double spin speed B, lift hub height D, or switch to the 3D Ferris Wheel Helix!',
    prompts: [
      'Why does the period halve when B doubles?',
      'Show me in 3D!',
      'What does changing hub height D do?',
    ],
  },
  reflect: {
    cue: 'Hold Spacebar and explain h = A sin(Bt + C) + D in your own words!',
    prompts: [
      'Explain why T = 2π / |B|',
      'How do A, B, and D map to the Ferris wheel?',
      'Check my conceptual mastery',
    ],
  },
};

const DEMO_TOOL_SHORTCUTS: Array<{ label: string; call: TutorToolCall }> = [
  {
    label: '2× + 1× Ghost',
    call: { name: 'set_playback_speed', args: { speed: 2, showBaselineGhost: true } },
  },
  {
    label: 'Build the Graph',
    call: { name: 'animate_graph_construction', args: { targetProgress: 1, durationMs: 2000 } },
  },
  {
    label: 'Highlight Extrema',
    call: {
      name: 'highlight_feature',
      args: { kind: 'extrema-clustering', annotation: 'Equal Δt dots crowd where vertical speed v_h ≈ 0' },
    },
  },
  {
    label: '3D Helix',
    call: { name: 'set_camera_perspective', args: { perspective: '3d-helix' } },
  },
];

function formatToolActionSummary(call: TutorToolCall): string {
  switch (call.name) {
    case 'set_playback_speed':
      return `Gemini set speed → ${call.args.speed}×${call.args.showBaselineGhost ? ' & overlaid 1× ghost' : ''}`;
    case 'animate_graph_construction':
      return `Gemini slid strobe dots → ${Math.round(call.args.targetProgress * 100)}%`;
    case 'highlight_feature':
      return `Gemini highlighted ${call.args.kind.replace(/-/g, ' ')}`;
    case 'set_camera_perspective':
      return `Gemini switched view → ${call.args.perspective}`;
    case 'set_stage':
      return `Gemini moved to Stage: ${call.args.stage}`;
    case 'set_math_parameters':
      return `Gemini adjusted A / D parameters`;
    default:
      return `Gemini ran ${call.name}`;
  }
}

export const TutorDock: React.FC<TutorDockProps> = ({
  open,
  currentStage,
  onToggleOpen,
  api,
  liveClientRef,
  masteredCount,
  totalObjectives,
  pendingPrompt,
  onConsumePendingPrompt,
  onMergeAssessments,
  onToolToast,
}) => {
  const [serverMode, setServerMode] = useState<'live' | 'demo' | 'offline'>('demo');
  const [liveState, setLiveState] = useState<LiveConnectionState>('disconnected');
  const [isHoldingTalk, setIsHoldingTalk] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [showDemoTools, setShowDemoTools] = useState(false);
  const [messages, setMessages] = useState<TutorMessage[]>([
    {
      id: 'welcome',
      role: 'tutor',
      text: 'Hold Spacebar anytime to talk out your thinking — I’ll listen, reply by voice, and drive the Ferris wheel or graph with you.',
      provider: 'Socratic Guide',
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);
  const handsFreeRef = useRef(false);
  handsFreeRef.current = handsFree;
  const liveStateRef = useRef<LiveConnectionState>('disconnected');
  liveStateRef.current = liveState;
  const connectingRef = useRef(false);

  useEffect(() => {
    let mounted = true;
    fetch('/api/config')
      .then((r) => (r.ok ? r.json() : null))
      .then((cfg: { hasApiKey?: boolean; mode?: 'live' | 'demo' } | null) => {
        if (!mounted) return;
        if (cfg?.mode === 'live') setServerMode('live');
        else if (cfg?.mode === 'demo') setServerMode('demo');
        else setServerMode('offline');
      })
      .catch(() => {
        if (mounted) setServerMode('offline');
      });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    const client = new GeminiLiveAudioClient({
      apiBaseUrl: '',
      transport: 'ephemeral',
      workletUrl: '/pcmCaptureWorklet.js',
      appControl: api,
      callbacks: {
        onStateChange: (s) => setLiveState(s),
        onMicLevel: (rms) => setMicLevel(rms),
        onInputTranscript: (text, interim) => {
          if (!interim && text.trim()) {
            setMessages((prev) => [
              ...prev,
              { id: `u-${Date.now()}`, role: 'student', text: text.trim() },
            ]);
            void client
              .assessUtterance(text.trim())
              .then((res) => {
                if (res.updatedAssessments) onMergeAssessments(res.updatedAssessments);
              })
              .catch(() => {});
          }
        },
        onOutputTranscript: (text) => {
          if (!text.trim()) return;
          setMessages((prev) => [
            ...prev,
            { id: `t-${Date.now()}`, role: 'tutor', text: text.trim(), provider: 'gemini-4-live' },
          ]);
        },
        onToolExecuted: (call) => {
          const summary = formatToolActionSummary(call);
          onToolToast(summary);
          setMessages((prev) => [
            ...prev,
            { id: `tool-${Date.now()}`, role: 'tool', text: summary },
          ]);
        },
        onError: (err) => {
          setMessages((prev) => [
            ...prev,
            {
              id: `err-${Date.now()}`,
              role: 'tutor',
              text: `Voice note: ${err.message}. You can also use text prompts below.`,
            },
          ]);
        },
      },
    });
    liveClientRef.current = client;
    return () => {
      void client.disconnect();
      liveClientRef.current = null;
    };
  }, [api, liveClientRef, onMergeAssessments, onToolToast]);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, open]);

  const ensureVoiceConnected = useCallback(async () => {
    const client = liveClientRef.current;
    if (!client) return false;
    if (liveStateRef.current === 'connected' || liveStateRef.current === 'speaking') {
      return true;
    }
    if (connectingRef.current) return false;
    connectingRef.current = true;
    try {
      await client.connect();
      await client.startMicrophone();
      client.sendContextUpdate({ note: 'Student activated Gemini Voice session.' });
      return true;
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `v-err-${Date.now()}`,
          role: 'tutor',
          text: `Voice connection note (${err instanceof Error ? err.message : 'offline'}). Tap any prompt below to chat!`,
        },
      ]);
      return false;
    } finally {
      connectingRef.current = false;
    }
  }, [liveClientRef]);

  const startPushToTalk = useCallback(async () => {
    setIsHoldingTalk(true);
    const ok = await ensureVoiceConnected();
    if (ok) {
      liveClientRef.current?.setMicMuted(false);
    }
  }, [ensureVoiceConnected, liveClientRef]);

  const stopPushToTalk = useCallback(() => {
    setIsHoldingTalk(false);
    if (!handsFreeRef.current) {
      liveClientRef.current?.setMicMuted(true);
    }
  }, [liveClientRef]);

  const handleToggleHandsFree = useCallback(async () => {
    const client = liveClientRef.current;
    if (!client) return;
    if (handsFree) {
      setHandsFree(false);
      client.setMicMuted(true);
    } else {
      setHandsFree(true);
      const ok = await ensureVoiceConnected();
      if (ok) {
        client.setMicMuted(false);
      } else {
        setHandsFree(false);
      }
    }
  }, [ensureVoiceConnected, handsFree, liveClientRef]);

  // Global Hold-Spacebar-to-Talk across ALL 8 stages!
  useEffect(() => {
    const isEditable = (target: EventTarget | null) => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || target.isContentEditable;
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || isEditable(e.target)) return;
      e.preventDefault();
      void startPushToTalk();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || isEditable(e.target)) return;
      e.preventDefault();
      stopPushToTalk();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [startPushToTalk, stopPushToTalk]);

  const handleSendText = async (overrideText?: string) => {
    const text = (overrideText ?? inputText).trim();
    if (!text || isSending) return;
    setInputText('');
    setIsSending(true);
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'student', text }]);

    const client = liveClientRef.current;

    if (client && (liveState === 'connected' || liveState === 'speaking')) {
      client.sendLiveText(text);
      setIsSending(false);
      return;
    }

    try {
      if (!client) throw new Error('Client unavailable');
      const history = messages
        .filter((m) => m.role === 'student' || m.role === 'tutor')
        .slice(-6)
        .map((m) => ({
          role: m.role === 'student' ? ('user' as const) : ('model' as const),
          text: m.text,
        }));

      const turn = await client.sendTextTurn(text, history);
      setMessages((prev) => [
        ...prev,
        {
          id: `t-${Date.now()}`,
          role: 'tutor',
          text: turn.reply,
          provider: turn.model || turn.provider,
        },
      ]);

      void client
        .assessUtterance(text)
        .then((res) => {
          if (res.updatedAssessments) onMergeAssessments(res.updatedAssessments);
        })
        .catch(() => {});
    } catch {
      const lower = text.toLowerCase();
      let reply =
        'Great instinct — test it on the Ferris wheel! Notice how the capsule’s vertical speed v_h changes near the top vs the middle.';
      let localCall: TutorToolCall | null = null;

      if (lower.includes('cluster') || lower.includes('top') || lower.includes('dot')) {
        reply =
          'Near the top of the Ferris wheel, the capsule glides mostly sideways—so its height h barely changes during each equal time step Δt. What does that tell you about its vertical speed v_h?';
        localCall = {
          name: 'highlight_feature',
          args: {
            kind: 'extrema-clustering',
            annotation: 'Near peaks, motion is mostly horizontal → tiny Δh per Δt',
          },
        };
      } else if (lower.includes('period') || lower.includes('halve') || lower.includes('double') || lower.includes('b')) {
        reply =
          'Let’s test it live: I’ve set spin speed B to 2× with the 1× baseline ghost overlaid. Count how many emerald cycles fit inside one dashed 1× period T₀—and notice whether radius A or hub height D changed.';
        localCall = {
          name: 'set_playback_speed',
          args: { speed: 2, showBaselineGhost: true },
        };
      } else if (lower.includes('3d') || lower.includes('helix')) {
        reply =
          'Switching to the 3D Ferris Wheel Helix. Orbit from Front (Wheel) to Side (Sine Wall) to see how a sine wave is literally circular motion extruded through time.';
        localCall = { name: 'set_camera_perspective', args: { perspective: '3d-helix' } };
      } else if (lower.includes('unspool') || lower.includes('replay')) {
        reply = 'Replaying the unspooling choreography — watch each strobe dot keep its exact height h!';
        localCall = { name: 'animate_graph_construction', args: { targetProgress: 1, durationMs: 2000 } };
      }

      if (localCall) {
        api.executeToolCall(localCall);
        const summary = formatToolActionSummary(localCall);
        onToolToast(summary);
        setMessages((prev) => [...prev, { id: `tool-${Date.now()}`, role: 'tool', text: summary }]);
      }
      setMessages((prev) => [
        ...prev,
        { id: `t-${Date.now()}`, role: 'tutor', text: reply, provider: 'Socratic Guide' },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  useEffect(() => {
    if (open && pendingPrompt) {
      const promptToSend = pendingPrompt;
      onConsumePendingPrompt?.();
      void handleSendText(promptToSend);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pendingPrompt]);

  if (!open) return null;

  const isVoiceActive = liveState === 'connected' || liveState === 'speaking';
  const isListeningNow = isHoldingTalk || (handsFree && isVoiceActive);
  const stageStarter = STAGE_STARTERS[currentStage];

  return (
    <aside className="w-[348px] xl:w-[368px] shrink-0 h-full bg-[#F3EEE3] border-l border-[#181613]/12 flex flex-col z-20">
      {/* Editorial Header */}
      <div className="px-5 py-3.5 border-b border-[#181613]/12 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="relative w-8 h-8 flex items-center justify-center">
            {(liveState === 'speaking' || isListeningNow) && (
              <span className="absolute inset-0 rounded-full bg-[#E63B2E]/28 animate-ping" />
            )}
            <span
              className={`w-6 h-6 rounded-full transition-transform duration-150 ${
                isListeningNow
                  ? 'bg-[#E63B2E] scale-110'
                  : liveState === 'speaking'
                    ? 'bg-[#0D8A65] scale-105'
                    : 'bg-[#181613]'
              }`}
              style={
                isListeningNow
                  ? { transform: `scale(${1 + Math.min(0.35, micLevel * 2.5)})` }
                  : undefined
              }
            />
          </div>

          <div className="leading-tight">
            <div className="font-serif-editorial text-[24px] text-[#181613] leading-none">
              Gemini <em className="italic text-[#E63B2E]">Coach</em>
            </div>
            <div className="mt-1 font-mono text-[11.5px] font-bold text-[#2D2924] flex items-center gap-2">
              <span className={serverMode === 'live' ? 'text-[#0D8A65]' : 'text-[#D98A00]'}>
                ● {serverMode === 'live' ? 'LIVE 4' : 'DEMO'}
              </span>
              <span>·</span>
              <span>
                {masteredCount}/{totalObjectives} concepts
              </span>
            </div>
          </div>
        </div>

        <button
          onClick={onToggleOpen}
          className="p-1 text-[#2D2924] hover:text-[#181613] transition cursor-pointer"
          title="Collapse Tutor Rail"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Hold Spacebar to Talk + Hands-Free Control Bar */}
      <div className="px-5 py-3 border-b border-[#181613]/12 flex flex-col gap-2">
        <button
          onPointerDown={() => void startPushToTalk()}
          onPointerUp={stopPushToTalk}
          onPointerLeave={() => {
            if (isHoldingTalk) stopPushToTalk();
          }}
          className={`w-full py-2.5 px-4 rounded-full text-[14.5px] font-bold flex items-center justify-center gap-2 transition select-none cursor-pointer ${
            isListeningNow
              ? 'bg-[#E63B2E] text-[#FBF9F4] shadow-[0_0_0_4px_rgba(230,59,46,0.2)]'
              : 'bg-[#181613] hover:bg-[#E63B2E] text-[#FBF9F4]'
          }`}
        >
          {isListeningNow ? (
            <>
              <Mic className="w-4 h-4 animate-pulse" />
              {handsFree ? 'Listening (Hands-Free)' : 'Listening — Release Spacebar'}
            </>
          ) : (
            <>
              <Mic className="w-4 h-4" />
              Hold [Space] to Talk
            </>
          )}
        </button>

        <div className="flex items-center justify-between text-[12.5px]">
          <button
            onClick={() => void handleToggleHandsFree()}
            className={`font-semibold flex items-center gap-1.5 transition cursor-pointer ${
              handsFree ? 'text-[#0D8A65]' : 'text-[#2D2924] hover:text-[#181613]'
            }`}
          >
            {handsFree ? <Radio className="w-3.5 h-3.5 animate-pulse" /> : <MicOff className="w-3.5 h-3.5" />}
            <span>{handsFree ? 'Hands-Free: ON' : 'Hands-Free: OFF'}</span>
          </button>

          <button
            onClick={() => setShowDemoTools((s) => !s)}
            className={`font-mono text-[12px] font-bold transition cursor-pointer ${
              showDemoTools ? 'text-[#1C4ED8]' : 'text-[#2D2924] hover:text-[#181613]'
            }`}
          >
            Tools
          </button>
        </div>
      </div>

      {/* Optional Tool Shortcuts */}
      {showDemoTools && (
        <div className="px-5 py-2.5 bg-[#EFEAE0]/70 border-b border-[#181613]/12 flex flex-wrap gap-x-3.5 gap-y-1.5">
          {DEMO_TOOL_SHORTCUTS.map((item) => (
            <button
              key={item.label}
              onClick={() => {
                api.executeToolCall(item.call);
                const summary = formatToolActionSummary(item.call);
                onToolToast(summary);
                setMessages((prev) => [
                  ...prev,
                  { id: `demo-${Date.now()}`, role: 'tool', text: summary },
                ]);
              }}
              className="font-mono text-[12px] font-bold text-[#1C4ED8] hover:text-[#E63B2E] underline underline-offset-4 cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* Stage-Aware Cognitive Cue Banner */}
      <div className="px-5 py-2.5 bg-[#EBE5D8]/75 border-b border-[#181613]/10 text-[13.5px] font-medium text-[#2D2924] leading-snug">
        {stageStarter.cue}
      </div>

      {/* Editorial Transcript Stream (15.5px High-Contrast Ink!) */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
        {messages.map((m) =>
          m.role === 'tool' ? (
            <div
              key={m.id}
              className="border-l-2 border-[#0D8A65] pl-3 py-0.5 font-mono text-[12px] font-bold text-[#0D8A65]"
            >
              {m.text}
            </div>
          ) : (
            <div key={m.id} className="flex flex-col gap-1">
              <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-[0.1em]">
                <span className={m.role === 'student' ? 'text-[#1C4ED8]' : 'text-[#E63B2E]'}>
                  {m.role === 'student' ? 'You' : 'Gemini'}
                </span>
                {m.provider && <span className="text-[#2D2924]">{m.provider}</span>}
              </div>
              <p className="text-[15.5px] leading-[1.52] font-medium text-[#181613] m-0">
                {m.text}
              </p>
            </div>
          )
        )}
      </div>

      {/* Stage-Aware Clickable Cognitive Starters */}
      <div className="px-5 py-3 border-t border-[#181613]/12 flex flex-col gap-2">
        {stageStarter.prompts.map((q) => (
          <button
            key={q}
            onClick={() => void handleSendText(q)}
            disabled={isSending}
            className="text-left text-[14px] font-semibold text-[#181613] hover:text-[#E63B2E] transition flex items-center justify-between gap-2 cursor-pointer"
          >
            <span className="leading-snug">{q}</span>
            <span className="font-mono text-[13px] font-bold text-[#E63B2E] shrink-0">→</span>
          </button>
        ))}
      </div>

      {/* Hairline Underlined Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSendText();
        }}
        className="px-5 py-3 border-t border-[#181613]/12 flex items-center gap-2"
      >
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="Or type your reasoning here..."
          className="flex-1 bg-transparent text-[14.5px] font-medium text-[#181613] placeholder:text-[#2D2924]/70 outline-none"
        />
        <button
          type="submit"
          disabled={!inputText.trim() || isSending}
          className="p-1.5 text-[#181613] hover:text-[#E63B2E] disabled:opacity-30 transition cursor-pointer"
          title="Send message"
        >
          <Send className="w-4 h-4" />
        </button>
      </form>
    </aside>
  );
};

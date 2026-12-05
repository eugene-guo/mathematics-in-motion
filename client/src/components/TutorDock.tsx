import React, { useEffect, useRef, useState } from 'react';
import {
  Mic,
  MicOff,
  Send,
  Sparkles,
  X,
  Volume2,
  Wand2,
  PhoneOff,
  CheckCircle2,
} from 'lucide-react';
import type {
  AppControlAPI,
  ConceptObjectiveId,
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

const QUICK_PROMPTS = [
  'Why do dots cluster at the top?',
  'Why does the period halve when B doubles?',
  'Show me in 3D!',
];

const DEMO_TOOL_SHORTCUTS: Array<{ label: string; call: TutorToolCall }> = [
  {
    label: '2× + 1× Ghost',
    call: { name: 'set_playback_speed', args: { speed: 2, showBaselineGhost: true } },
  },
  {
    label: 'Animate Unspool',
    call: { name: 'animate_graph_construction', args: { targetProgress: 1, durationMs: 2000 } },
  },
  {
    label: 'Highlight Extrema',
    call: {
      name: 'highlight_feature',
      args: { kind: 'extrema-clustering', annotation: 'Equal Δt dots crowd where v_y ≈ 0!' },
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
      return `Gemini unspooled strobe dots → ${Math.round(call.args.targetProgress * 100)}%`;
    case 'highlight_feature':
      return `Gemini highlighted ${call.args.kind.replace(/-/g, ' ')}`;
    case 'set_camera_perspective':
      return `Gemini switched view → ${call.args.perspective}`;
    case 'set_stage':
      return `Gemini moved to Stage: ${call.args.stage}`;
    case 'set_math_parameters':
      return `Gemini adjusted A / C parameters`;
    default:
      return `Gemini ran ${call.name}`;
  }
}

export const TutorDock: React.FC<TutorDockProps> = ({
  open,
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
  const [micMuted, setMicMuted] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [showDemoTools, setShowDemoTools] = useState(false);
  const [messages, setMessages] = useState<TutorMessage[]>([
    {
      id: 'welcome',
      role: 'tutor',
      text: 'Hi! I’m your Mathematics in Motion tutor. Ask me anything by voice or text — I can also drive the simulation with you as we explore.',
      provider: 'Socratic Guide',
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

  // Check backend /api/config once on mount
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

  // Initialize GeminiLiveAudioClient once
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
            // Run adaptive Decisions API assessment on student speech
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
              text: `Live voice note: ${err.message}. You can still use text tutoring & quick prompts right below!`,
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

  // Auto-send a Stage 8 reflection prompt when clicked
  useEffect(() => {
    if (open && pendingPrompt) {
      const promptToSend = pendingPrompt;
      onConsumePendingPrompt?.();
      void handleSendText(promptToSend);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pendingPrompt]);

  const handleToggleVoice = async () => {
    const client = liveClientRef.current;
    if (!client) return;
    if (liveState === 'connected' || liveState === 'speaking' || liveState === 'connecting') {
      await client.disconnect();
      setMicMuted(false);
      return;
    }
    try {
      await client.connect();
      await client.startMicrophone();
      client.sendContextUpdate({ note: 'Student opened Live Voice session.' });
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `v-err-${Date.now()}`,
          role: 'tutor',
          text: `Could not start Live Voice (${err instanceof Error ? err.message : 'server offline'}). Try the quick prompt chips below!`,
        },
      ]);
    }
  };

  const handleSendText = async (overrideText?: string) => {
    const text = (overrideText ?? inputText).trim();
    if (!text || isSending) return;
    setInputText('');
    setIsSending(true);
    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'student', text }]);

    const client = liveClientRef.current;

    // If Live Voice is connected, send straight into the Live session
    if (client && (liveState === 'connected' || liveState === 'speaking')) {
      client.sendLiveText(text);
      setIsSending(false);
      return;
    }

    // Otherwise call POST /api/tutor/turn + POST /api/assess (with graceful offline demo fallback)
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

      // Adaptive assessment via Decisions API
      void client
        .assessUtterance(text)
        .then((res) => {
          if (res.updatedAssessments) onMergeAssessments(res.updatedAssessments);
        })
        .catch(() => {});
    } catch {
      // Built-in local Socratic fallback if backend isn't running (e.g., static preview)
      const lower = text.toLowerCase();
      let reply =
        'Great question! Look closely at how the ball’s vertical motion slows down near the top and bottom even while the orbit speed stays constant. What do you notice about the strobe dot spacing?';
      let localCall: TutorToolCall | null = null;

      if (lower.includes('cluster') || lower.includes('top') || lower.includes('dot')) {
        reply =
          'Look at the circle vs the vertical line: near the top, the ball moves mostly sideways, so its height barely changes during each equal time step Δt. What happens to its vertical velocity v_y right at the peak?';
        localCall = {
          name: 'highlight_feature',
          args: {
            kind: 'extrema-clustering',
            annotation: 'Near peaks, motion is mostly horizontal → tiny Δy per Δt',
          },
        };
      } else if (lower.includes('period') || lower.includes('halve') || lower.includes('double') || lower.includes('b')) {
        reply =
          'Let’s test it together! I’ve set speed B to 2× with the 1× baseline ghost overlaid. Count how many complete cycles fit inside the original 1× period T₀ — and check whether amplitude A changed!';
        localCall = {
          name: 'set_playback_speed',
          args: { speed: 2, showBaselineGhost: true },
        };
      } else if (lower.includes('3d') || lower.includes('helix')) {
        reply =
          'Switching to the 3D Helix! Drag to orbit from the Front (Circle) to the Side Wall — you’ll see that a sine wave is literally the side shadow of circular motion extruded through time.';
        localCall = { name: 'set_camera_perspective', args: { perspective: '3d-helix' } };
      }

      if (localCall) {
        api.executeToolCall(localCall);
        const summary = formatToolActionSummary(localCall);
        onToolToast(summary);
        setMessages((prev) => [...prev, { id: `tool-${Date.now()}`, role: 'tool', text: summary }]);
      }
      setMessages((prev) => [
        ...prev,
        { id: `t-${Date.now()}`, role: 'tutor', text: reply, provider: 'Demo Socratic Guide' },
      ]);
    } finally {
      setIsSending(false);
    }
  };

  if (!open) {
    return (
      <button
        onClick={onToggleOpen}
        className="fixed bottom-16 right-5 z-30 studio-glass rounded-full pl-3 pr-4 py-2 shadow-2xl border border-cyan-400/40 hover:border-cyan-300/70 transition flex items-center gap-2.5 group"
      >
        <span
          className={`w-7 h-7 rounded-full flex items-center justify-center ${
            liveState === 'speaking' || liveState === 'connected'
              ? 'bg-emerald-500/25 text-emerald-300 animate-pulse'
              : 'bg-cyan-500/20 text-cyan-300'
          }`}
        >
          <Sparkles className="w-3.5 h-3.5" />
        </span>
        <div className="text-left leading-tight">
          <div className="text-xs font-semibold text-slate-100">Gemini Tutor</div>
          <div className="text-[10px] text-slate-400 font-mono">
            {masteredCount}/{totalObjectives} concepts
          </div>
        </div>
      </button>
    );
  }

  const isVoiceActive = liveState === 'connected' || liveState === 'speaking';

  return (
    <aside className="fixed top-16 right-4 bottom-20 w-[356px] z-40 studio-glass rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-cyan-500/35">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <div
            className={`w-8 h-8 rounded-full flex items-center justify-center border transition ${
              liveState === 'speaking'
                ? 'bg-emerald-500/25 border-emerald-400/60 shadow-[0_0_16px_rgba(52,211,153,0.45)]'
                : isVoiceActive
                  ? 'bg-cyan-500/25 border-cyan-400/60'
                  : 'bg-slate-800/90 border-slate-700'
            }`}
          >
            {liveState === 'speaking' ? (
              <Volume2 className="w-4 h-4 text-emerald-300 animate-pulse" />
            ) : (
              <Sparkles className="w-4 h-4 text-cyan-300" />
            )}
          </div>
          <div className="leading-tight">
            <div className="text-xs font-semibold text-slate-100 flex items-center gap-1.5">
              Gemini Voice Tutor
              <span
                className={`px-1.5 py-0.5 rounded text-[9px] font-mono ${
                  serverMode === 'live'
                    ? 'bg-emerald-500/20 text-emerald-300'
                    : 'bg-amber-500/15 text-amber-300'
                }`}
              >
                {serverMode === 'live' ? 'LIVE 4' : 'DEMO'}
              </span>
            </div>
            <div className="text-[10px] text-slate-400 flex items-center gap-1">
              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400" />
              {masteredCount}/{totalObjectives} conceptual signals
            </div>
          </div>
        </div>

        <button
          onClick={onToggleOpen}
          className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-100 transition"
          title="Collapse Tutor Dock"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Voice Orb Control Strip */}
      <div className="px-3.5 py-2.5 bg-slate-900/65 border-b border-slate-800/80 flex items-center justify-between gap-2">
        <button
          onClick={handleToggleVoice}
          className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition ${
            isVoiceActive
              ? 'bg-rose-500/20 hover:bg-rose-500/30 text-rose-200 border border-rose-400/50'
              : 'bg-gradient-to-r from-cyan-500 to-emerald-500 hover:from-cyan-400 hover:to-emerald-400 text-slate-950 shadow-[0_0_14px_rgba(34,211,238,0.3)]'
          }`}
        >
          {isVoiceActive ? (
            <>
              <PhoneOff className="w-3.5 h-3.5" />
              End Voice ({liveState})
            </>
          ) : (
            <>
              <Mic className="w-3.5 h-3.5" />
              {liveState === 'connecting' ? 'Connecting...' : 'Talk to Gemini'}
            </>
          )}
        </button>

        {isVoiceActive && (
          <button
            onClick={() => {
              const next = !micMuted;
              setMicMuted(next);
              liveClientRef.current?.setMicMuted(next);
            }}
            className={`p-2 rounded-xl border transition ${
              micMuted
                ? 'bg-rose-500/20 text-rose-300 border-rose-500/40'
                : 'bg-slate-800 text-cyan-300 border-slate-700'
            }`}
            title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
        )}

        <button
          onClick={() => setShowDemoTools((s) => !s)}
          className={`p-2 rounded-xl border transition ${
            showDemoTools
              ? 'bg-violet-500/20 text-violet-200 border-violet-400/50'
              : 'bg-slate-800/80 text-slate-400 border-slate-700/70 hover:text-slate-200'
          }`}
          title="Toggle Demo AI Tool Shortcuts"
        >
          <Wand2 className="w-4 h-4" />
        </button>
      </div>

      {/* Live Mic Level Bar when Voice is active */}
      {isVoiceActive && (
        <div className="h-1 w-full bg-slate-900 overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-cyan-400 to-emerald-400 transition-all duration-75"
            style={{ width: `${Math.min(100, Math.round(micLevel * 500))}%` }}
          />
        </div>
      )}

      {/* Optional Demo AI Tools Quick-Trigger Strip */}
      {showDemoTools && (
        <div className="px-3 py-2 bg-slate-950/75 border-b border-slate-800/80 flex flex-wrap gap-1.5">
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
              className="px-2 py-1 rounded-lg text-[10px] font-medium bg-slate-900 hover:bg-slate-800 text-cyan-200 border border-slate-700/80 transition"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* Messages Feed */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto p-3.5 flex flex-col gap-2.5">
        {messages.map((m) =>
          m.role === 'tool' ? (
            <div
              key={m.id}
              className="self-center px-2.5 py-1 rounded-full bg-cyan-500/12 border border-cyan-500/30 text-[10px] font-mono text-cyan-200"
            >
              ✦ {m.text}
            </div>
          ) : (
            <div
              key={m.id}
              className={`max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                m.role === 'student'
                  ? 'self-end bg-cyan-500/20 text-cyan-50 border border-cyan-400/35'
                  : 'self-start bg-slate-900/90 text-slate-200 border border-slate-800'
              }`}
            >
              <div>{m.text}</div>
              {m.provider && (
                <div className="mt-1 text-[9px] font-mono text-slate-500">{m.provider}</div>
              )}
            </div>
          )
        )}
      </div>

      {/* Quick Prompt Chips */}
      <div className="px-3 pt-2 pb-1.5 border-t border-slate-800/70 flex flex-wrap gap-1.5">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            onClick={() => void handleSendText(q)}
            disabled={isSending}
            className="px-2.5 py-1 rounded-full text-[10px] font-medium bg-slate-900/90 hover:bg-slate-800 text-slate-300 hover:text-cyan-200 border border-slate-700/70 transition"
          >
            {q}
          </button>
        ))}
      </div>

      {/* Text Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSendText();
        }}
        className="p-3 pt-1.5 flex items-center gap-2"
      >
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="Ask about clustering, slope, period..."
          className="flex-1 bg-slate-950/90 border border-slate-700/80 focus:border-cyan-400/60 rounded-xl px-3 py-2 text-xs text-slate-100 placeholder:text-slate-500 outline-none"
        />
        <button
          type="submit"
          disabled={!inputText.trim() || isSending}
          className="p-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 disabled:opacity-40 text-slate-950 transition"
          title="Send message"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </aside>
  );
};

import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, Send, X, PhoneOff } from 'lucide-react';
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
      return `Gemini unspooled strobe dots → ${Math.round(call.args.targetProgress * 100)}%`;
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
      text: 'Observe the Ferris capsule as it rises and falls. Ask me anything by voice or text — I can also adjust the wheel speed, unspool the dots, or switch to 3D with you.',
      provider: 'Socratic Guide',
    },
  ]);

  const scrollRef = useRef<HTMLDivElement | null>(null);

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
              text: `Voice note: ${err.message}. You can continue using text prompts below.`,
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
          text: `Could not start Live Voice (${err instanceof Error ? err.message : 'server offline'}). Try the prompts below.`,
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
        'Look closely at how the capsule’s vertical motion slows near the top and bottom even while the wheel rotates steadily. What happens to the strobe spacing?';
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

  if (!open) return null;

  const isVoiceActive = liveState === 'connected' || liveState === 'speaking';

  return (
    <aside className="fixed top-[62px] right-0 bottom-0 w-[356px] z-40 bg-[#FBF9F4]/98 backdrop-blur-lg border-l border-[#181613]/15 flex flex-col">
      {/* Editorial Header */}
      <div className="px-6 py-4 border-b border-[#181613]/12 flex items-center justify-between">
        <div className="flex items-center gap-3">
          {/* Organic Riso-Ink Audio Ripple Orb */}
          <div className="relative w-8 h-8 flex items-center justify-center">
            {liveState === 'speaking' && (
              <span className="absolute inset-0 rounded-full bg-[#E63B2E]/25 animate-ping" />
            )}
            <span
              className={`w-6 h-6 rounded-full transition-transform duration-150 ${
                liveState === 'speaking'
                  ? 'bg-[#E63B2E] scale-110'
                  : isVoiceActive
                    ? 'bg-[#0D8A65]'
                    : 'bg-[#181613]'
              }`}
              style={
                isVoiceActive
                  ? { transform: `scale(${1 + Math.min(0.35, micLevel * 2.5)})` }
                  : undefined
              }
            />
          </div>

          <div className="leading-tight">
            <div className="font-serif-editorial text-[24px] text-[#181613] leading-none">
              Gemini <em className="italic text-[#E63B2E]">Tutor</em>
            </div>
            <div className="mt-1 font-mono text-[11.5px] font-semibold text-[#3A352F] flex items-center gap-2">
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
          className="p-1 text-[#3A352F] hover:text-[#181613] transition cursor-pointer"
          title="Collapse Tutor Dock"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Minimal Voice Action Row */}
      <div className="px-6 py-3 border-b border-[#181613]/12 flex items-center justify-between gap-3">
        <button
          onClick={handleToggleVoice}
          className={`flex-1 py-2.5 px-4 rounded-full text-[13.5px] font-bold flex items-center justify-center gap-2 transition cursor-pointer ${
            isVoiceActive
              ? 'bg-[#E63B2E] text-[#FBF9F4]'
              : 'bg-[#181613] hover:bg-[#E63B2E] text-[#FBF9F4]'
          }`}
        >
          {isVoiceActive ? (
            <>
              <PhoneOff className="w-4 h-4" />
              End Voice ({liveState})
            </>
          ) : (
            <>
              <Mic className="w-4 h-4" />
              {liveState === 'connecting' ? 'Connecting...' : 'Start Voice Session'}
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
            className={`p-2 rounded-full transition cursor-pointer ${
              micMuted ? 'text-[#E63B2E]' : 'text-[#181613]'
            }`}
            title={micMuted ? 'Unmute microphone' : 'Mute microphone'}
          >
            {micMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
          </button>
        )}

        <button
          onClick={() => setShowDemoTools((s) => !s)}
          className={`font-mono text-[12px] font-bold transition cursor-pointer ${
            showDemoTools ? 'text-[#1C4ED8]' : 'text-[#3A352F] hover:text-[#181613]'
          }`}
          title="Toggle Quick Tool Triggers"
        >
          Tools
        </button>
      </div>

      {/* Optional Tool Shortcuts Strip (borderless inline links) */}
      {showDemoTools && (
        <div className="px-6 py-2.5 bg-[#EFEAE0]/70 border-b border-[#181613]/12 flex flex-wrap gap-x-3.5 gap-y-1.5">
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
              className="font-mono text-[12px] font-semibold text-[#1C4ED8] hover:text-[#E63B2E] underline underline-offset-4 cursor-pointer"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* Editorial Transcript Stream (Projector-Grade 15px Ink!) */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-6 py-4 flex flex-col gap-5">
        {messages.map((m) =>
          m.role === 'tool' ? (
            <div
              key={m.id}
              className="border-l-2 border-[#0D8A65] pl-3 py-0.5 font-mono text-[12px] font-semibold text-[#0D8A65]"
            >
              {m.text}
            </div>
          ) : (
            <div key={m.id} className="flex flex-col gap-1">
              <div className="flex items-center justify-between font-mono text-[11px] font-bold uppercase tracking-[0.1em]">
                <span className={m.role === 'student' ? 'text-[#1C4ED8]' : 'text-[#E63B2E]'}>
                  {m.role === 'student' ? 'You' : 'Gemini'}
                </span>
                {m.provider && <span className="text-[#4A453E]">{m.provider}</span>}
              </div>
              <p className="text-[15px] leading-[1.58] font-medium text-[#181613] m-0">{m.text}</p>
            </div>
          )
        )}
      </div>

      {/* Projector-Readable Prompt Links */}
      <div className="px-6 py-3 border-t border-[#181613]/12 flex flex-col gap-2">
        {QUICK_PROMPTS.map((q) => (
          <button
            key={q}
            onClick={() => void handleSendText(q)}
            disabled={isSending}
            className="text-left text-[13.5px] font-semibold text-[#2B2723] hover:text-[#E63B2E] transition flex items-center justify-between group cursor-pointer"
          >
            <span>{q}</span>
            <span className="font-mono text-[12px] text-[#E63B2E]">→</span>
          </button>
        ))}
      </div>

      {/* Hairline Underlined Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void handleSendText();
        }}
        className="px-6 py-3.5 border-t border-[#181613]/12 flex items-center gap-2"
      >
        <input
          type="text"
          value={inputText}
          onChange={(e) => setInputText(e.target.value)}
          placeholder="Ask about clustering, slope, period..."
          className="flex-1 bg-transparent text-[14px] font-medium text-[#181613] placeholder:text-[#4A453E] outline-none"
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

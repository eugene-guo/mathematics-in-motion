import React, { useState } from 'react';
import { X, Play, Terminal, ChevronDown, ChevronRight } from 'lucide-react';
import type { AppControlAPI, TutorToolCall } from '../../../../shared/contracts';

interface AiToolSimulatorDrawerProps {
  open: boolean;
  api: AppControlAPI;
  onClose: () => void;
}

interface PresetCall {
  label: string;
  badge: string;
  call: TutorToolCall;
}

const PRESET_CALLS: PresetCall[] = [
  {
    label: '2× Speed + 1× Ghost Overlay',
    badge: 'Stage 7',
    call: { name: 'set_playback_speed', args: { speed: 2, showBaselineGhost: true } },
  },
  {
    label: 'Animate Unspool (0% → 100%)',
    badge: 'Stage 5',
    call: { name: 'animate_graph_construction', args: { targetProgress: 1, durationMs: 2200 } },
  },
  {
    label: 'Highlight One Cycle (T)',
    badge: 'Overlay',
    call: {
      name: 'highlight_feature',
      args: { kind: 'one-cycle', annotation: 'One full cycle T = 2π / |B|' },
    },
  },
  {
    label: 'Highlight Extrema Clustering',
    badge: 'Stage 4',
    call: {
      name: 'highlight_feature',
      args: { kind: 'extrema-clustering', annotation: 'Notice how equal-time dots crowd at peaks!' },
    },
  },
  {
    label: 'Switch to 3D Helix View',
    badge: '3D',
    call: { name: 'set_camera_perspective', args: { perspective: '3d-helix' } },
  },
  {
    label: 'Switch to 2D Edge-On View',
    badge: '1D Slit',
    call: { name: 'set_camera_perspective', args: { perspective: '2d-edge' } },
  },
  {
    label: 'Scale A = 1.4, Shift C = +0.4',
    badge: 'Params',
    call: {
      name: 'set_math_parameters',
      args: { amplitudeScale: 1.4, verticalShiftOffset: 0.4, showBaselineGhost: true },
    },
  },
  {
    label: 'Record Mastery: Inverse B–T Law',
    badge: 'Assess',
    call: {
      name: 'record_assessment_signal',
      args: {
        objectiveId: 'inverse_B_T_relationship',
        signal: 'demonstrated',
        evidenceSummary: 'Student explained that doubling B halves period T.',
      },
    },
  },
  {
    label: 'Present Guided Challenge',
    badge: 'Prompt',
    call: {
      name: 'present_challenge',
      args: {
        title: 'Predict 2× Speed Period',
        prompt: 'If we double angular speed B to 2×, how many full cycles fit into 3.0 seconds?',
        targetObjectiveId: 'inverse_B_T_relationship',
      },
    },
  },
];

export const AiToolSimulatorDrawer: React.FC<AiToolSimulatorDrawerProps> = ({
  open,
  api,
  onClose,
}) => {
  const [logs, setLogs] = useState<string[]>([]);
  const [showSnapshot, setShowSnapshot] = useState(false);

  if (!open) return null;

  const fire = (call: TutorToolCall) => {
    const res = api.executeToolCall(call);
    const ts = new Date().toLocaleTimeString([], { hour12: false });
    setLogs((prev) => [`[${ts}] ${call.name} → ${res.ok ? 'OK' : 'ERR'}: ${res.summary}`, ...prev.slice(0, 14)]);
  };

  const snapshot = showSnapshot ? api.getContextSnapshot() : null;

  return (
    <aside className="fixed top-16 right-4 bottom-20 w-[340px] z-40 studio-glass rounded-2xl shadow-2xl flex flex-col overflow-hidden border border-cyan-500/30">
      <div className="px-4 py-3 border-b border-slate-800/80 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <Terminal className="w-4 h-4 text-cyan-300" />
          <span className="text-xs font-semibold text-slate-100">Simulate AI Tool Calls</span>
        </div>
        <button
          onClick={onClose}
          className="p-1 rounded-lg hover:bg-slate-800 text-slate-400 hover:text-slate-100 transition"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="p-3 overflow-y-auto flex-1 flex flex-col gap-3">
        <div className="text-[11px] text-slate-400 leading-relaxed">
          Directly invokes <span className="font-mono text-cyan-300">AppControlAPI.executeToolCall</span>{' '}
          just as Gemini Live will in Phase 2.
        </div>

        <div className="flex flex-col gap-1.5">
          {PRESET_CALLS.map((item) => (
            <button
              key={item.label}
              onClick={() => fire(item.call)}
              className="w-full text-left px-3 py-2 rounded-xl bg-slate-900/80 hover:bg-slate-800/90 border border-slate-800 hover:border-cyan-500/40 transition flex items-center justify-between gap-2 group"
            >
              <div className="min-w-0">
                <div className="text-xs font-medium text-slate-200 truncate">{item.label}</div>
                <div className="font-mono text-[10px] text-slate-500 truncate">{item.call.name}</div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-slate-800 text-cyan-300 border border-slate-700">
                  {item.badge}
                </span>
                <Play className="w-3 h-3 text-slate-500 group-hover:text-cyan-300" />
              </div>
            </button>
          ))}
        </div>

        {/* Context Snapshot Collapsible */}
        <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 overflow-hidden">
          <button
            onClick={() => setShowSnapshot((s) => !s)}
            className="w-full px-3 py-2 text-left text-[11px] font-mono text-slate-300 flex items-center justify-between hover:bg-slate-900/60"
          >
            <span>getContextSnapshot()</span>
            {showSnapshot ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
          </button>
          {showSnapshot && snapshot && (
            <pre className="p-2.5 text-[10px] font-mono text-emerald-300/90 overflow-x-auto max-h-48 border-t border-slate-800/80">
              {JSON.stringify(snapshot, null, 2)}
            </pre>
          )}
        </div>

        {/* Execution Log */}
        {logs.length > 0 && (
          <div className="rounded-xl bg-slate-950/70 border border-slate-800/80 p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-slate-500 mb-1.5">
              Execution Log
            </div>
            <div className="flex flex-col gap-1 font-mono text-[10px] text-slate-300">
              {logs.map((line, i) => (
                <div key={i} className="leading-snug break-words">
                  {line}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </aside>
  );
};

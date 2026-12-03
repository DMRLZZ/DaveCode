import {
  Check,
  ChevronDown,
  Folder,
  GitBranch,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn';
import { availableAgents, ORCHESTRATOR_AGENT_IDS } from '../../lib/orchestrator';
import type {
  AgentAvailability,
  OrchestratorAccess,
  OrchestratorAgent,
  OrchestratorRequestedMode,
} from '../../lib/types';
import { kindMeta } from './kinds';

export type BarMode = 'orchestrate' | 'broadcast';

export const STATUS_TEXT: Record<string, string> = {
  running: 'text-zinc-100',
  planning: 'text-zinc-100',
  done: 'text-emerald-400',
  failed: 'text-red-400',
  conflict: 'text-red-400',
  cancelled: 'text-zinc-500',
  skipped: 'text-zinc-500',
  pending: 'text-zinc-500',
};

/** The agent's accent as a dot: the only colour an agent gets. */
export function AgentDot({
  agent,
  pulse = false,
}: {
  agent: OrchestratorAgent | undefined;
  pulse?: boolean;
}) {
  return (
    <span
      aria-hidden
      className={cn('size-1.5 shrink-0 rounded-full', pulse && 'animate-pulse')}
      style={{ background: agent ? kindMeta(agent).accent : '#52525b' }}
    />
  );
}

/** Re-renders every second while `ticking`, for elapsed times. */
export function useNow(ticking: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    if (!ticking) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [ticking]);
  return now;
}

// --- Composer controls ------------------------------------------------------------------------

export function ModeSwitch({ mode, onChange }: { mode: BarMode; onChange: (m: BarMode) => void }) {
  const options: { id: BarMode; label: string; hint: string }[] = [
    {
      id: 'orchestrate',
      label: 'Orchestrate',
      hint: 'DaveCode picks the right agents and runs the objective for you',
    },
    {
      id: 'broadcast',
      label: 'Send to panes',
      hint: 'Types the same prompt into the open terminal panes',
    },
  ];
  return (
    <fieldset className="flex shrink-0 items-center rounded-md border border-[var(--ws-border)] bg-[var(--ws-frame)] p-0.5">
      <legend className="sr-only">Message mode</legend>
      {options.map(({ id, label, hint }) => (
        <button
          key={id}
          type="button"
          aria-pressed={mode === id}
          title={hint}
          onClick={() => onChange(id)}
          className={cn(
            'h-6 rounded px-2 text-[11px] font-medium transition-colors',
            mode === id
              ? 'bg-[var(--ws-elevated)] text-zinc-100'
              : 'text-zinc-500 hover:text-zinc-200',
          )}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}

/**
 * T3-style compact agent routing control: defaults to Auto (DaveCode decides which installed
 * agents to use for each part of the objective), with a popover to customize participants or
 * pin the lead planner.
 */
export function AgentRoutingMenu({
  agents,
  selection,
  planner,
  onToggle,
  onSelectAll,
  onPlannerChange,
}: {
  agents: AgentAvailability[];
  selection: readonly OrchestratorAgent[];
  planner: OrchestratorAgent | undefined;
  onToggle: (agent: OrchestratorAgent) => void;
  onSelectAll: () => void;
  onPlannerChange: (agent: OrchestratorAgent | undefined) => void;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const installed = availableAgents(agents);
  const isAuto =
    installed.length > 0 &&
    selection.length === installed.length &&
    installed.every((a) => selection.includes(a)) &&
    planner === undefined;

  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!container.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const label = isAuto
    ? `Auto · ${installed.length} ${installed.length === 1 ? 'agent' : 'agents'}`
    : selection.map((id) => kindMeta(id).label.split(' ')[0]).join(', ') || 'Select agents';

  return (
    <div ref={container} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        title="DaveCode automatically decides which agents to use. Click to customize."
        className="flex h-6 items-center gap-1.5 rounded-md border border-[var(--ws-border)] bg-[var(--ws-frame)] px-2 text-[11px] font-medium text-zinc-200 transition-colors hover:border-[var(--ws-border-strong)]"
      >
        <Sparkles aria-hidden className="size-3 text-zinc-400" />
        <span>{label}</span>
        <ChevronDown aria-hidden className="size-3 text-zinc-500" />
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Agent routing"
          className="absolute bottom-8 left-0 z-30 w-64 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] p-2 shadow-2xl animate-pop-in"
        >
          <div className="mb-1.5 flex items-center justify-between px-1">
            <span className="text-[10px] font-medium tracking-wide text-zinc-500 uppercase">
              Agents
            </span>
            {!isAuto && (
              <button
                type="button"
                onClick={() => {
                  onSelectAll();
                  onPlannerChange(undefined);
                }}
                className="text-[11px] text-zinc-400 hover:text-zinc-100"
              >
                Reset to Auto
              </button>
            )}
          </div>
          <div className="space-y-0.5">
            {ORCHESTRATOR_AGENT_IDS.map((agent) => {
              const available = agents.some((a) => a.agent === agent && a.available);
              const on = available && selection.includes(agent);
              return (
                <button
                  key={agent}
                  type="button"
                  disabled={!available}
                  onClick={() => onToggle(agent)}
                  className={cn(
                    'flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] transition-colors',
                    available
                      ? 'text-zinc-200 hover:bg-[var(--ws-elevated)]'
                      : 'cursor-not-allowed text-zinc-600',
                  )}
                >
                  <AgentDot agent={agent} />
                  <span className="flex-1 truncate">{kindMeta(agent).label}</span>
                  {!available ? (
                    <span className="font-mono text-[10px] text-zinc-600">not found</span>
                  ) : on ? (
                    <Check aria-hidden className="size-3.5 text-zinc-200" />
                  ) : null}
                </button>
              );
            })}
          </div>
          {installed.length > 1 && (
            <div className="mt-2 border-t border-[var(--ws-border)] pt-2">
              <label className="flex items-center justify-between gap-2 px-1 text-[11px] text-zinc-400">
                <span>Lead planner</span>
                <select
                  aria-label="Lead planner"
                  value={planner ?? 'auto'}
                  onChange={(event) => {
                    const v = event.target.value;
                    onPlannerChange(v === 'auto' ? undefined : (v as OrchestratorAgent));
                  }}
                  className="h-6 rounded border border-[var(--ws-border)] bg-[var(--ws-frame)] px-1.5 text-[11px] text-zinc-200 outline-none"
                >
                  <option value="auto">Auto</option>
                  {installed.map((id) => (
                    <option key={id} value={id}>
                      {kindMeta(id).label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Local folder (direct, zero git needed) vs Isolated Git Worktree toggle.
 * When the folder is not a ready git repository, shows a quiet Local badge and never blocks.
 */
export function WorkspaceModePill({
  gitReady,
  mode,
  onChange,
}: {
  gitReady: boolean;
  mode: OrchestratorRequestedMode;
  onChange: (mode: OrchestratorRequestedMode) => void;
}) {
  if (!gitReady) {
    return (
      <span
        title="Runs directly in your project folder — no git repository needed"
        className="flex h-6 shrink-0 items-center gap-1.5 rounded-md border border-[var(--ws-border)] bg-[var(--ws-frame)] px-2 text-[11px] text-zinc-400"
      >
        <Folder aria-hidden className="size-3 text-zinc-500" />
        Local folder
      </span>
    );
  }
  const isolated = mode !== 'direct';
  return (
    <button
      type="button"
      aria-pressed={isolated}
      onClick={() => onChange(isolated ? 'direct' : 'auto')}
      title={
        isolated
          ? 'Worktree: agents run in isolated git worktrees until you click Apply. Click to edit the folder directly.'
          : 'Local: agents edit your folder directly with zero branch merges. Click for isolated git worktrees.'
      }
      className="flex h-6 shrink-0 items-center gap-1.5 rounded-md border border-[var(--ws-border)] bg-[var(--ws-frame)] px-2 text-[11px] font-medium text-zinc-300 transition-colors hover:border-[var(--ws-border-strong)] hover:text-zinc-100"
    >
      {isolated ? (
        <GitBranch aria-hidden className="size-3 text-zinc-400" />
      ) : (
        <Folder aria-hidden className="size-3 text-zinc-400" />
      )}
      {isolated ? 'Worktree' : 'Local'}
    </button>
  );
}

/**
 * Whether the agents of the next run may run shell commands (installs, builds, tests).
 */
export function AccessToggle({
  access,
  onChange,
}: {
  access: OrchestratorAccess;
  onChange: (access: OrchestratorAccess) => void;
}) {
  const full = access === 'full';
  const Icon = full ? ShieldAlert : ShieldCheck;
  return (
    <button
      type="button"
      aria-pressed={full}
      onClick={() => onChange(full ? 'edit' : 'full')}
      title={
        full
          ? 'Full access: agents can run commands (builds, installs, tests) with your permissions.'
          : 'Edit only: agents edit files without running shell commands.'
      }
      className={cn(
        'flex h-6 shrink-0 items-center gap-1.5 rounded-md border px-2 text-[11px] font-medium transition-colors',
        full
          ? 'border-[var(--ws-border-strong)] bg-[var(--ws-elevated)] text-zinc-100'
          : 'border-[var(--ws-border)] bg-[var(--ws-frame)] text-zinc-400 hover:text-zinc-200',
      )}
    >
      <Icon aria-hidden className="size-3" />
      {full ? 'Full access' : 'Edit only'}
    </button>
  );
}

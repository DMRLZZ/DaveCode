import {
  Folder,
  GitBranch,
  GitMerge,
  Maximize2,
  Minimize2,
  Square,
  TerminalSquare,
} from 'lucide-react';
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react';
import { errorMessage } from '../../lib/api';
import { cn } from '../../lib/cn';
import { useOrchestratorOutput } from '../../lib/data';
import { formatDuration, formatRelative } from '../../lib/format';
import {
  canApply,
  isActiveRun,
  type OutputLine,
  PLAN_TASK_ID,
  planElapsedMs,
  planStatus,
  RUN_STATUS_LABEL,
  runChangedFiles,
  runElapsedMs,
  runProgress,
  TASK_STATUS_LABEL,
  taskElapsedMs,
  withoutPlanReply,
} from '../../lib/orchestrator';
import {
  useApplyOrchestratorRun,
  useCancelOrchestratorRun,
  useOrchestratorTranscript,
} from '../../lib/queries';
import type { OrchestratorAgent, OrchestratorRun, OrchestratorTask } from '../../lib/types';
import { kindMeta } from './kinds';
import { AgentDot, STATUS_TEXT, useNow } from './Orchestrator';

const elapsed = (ms: number | undefined) => (ms === undefined ? '' : formatDuration(ms / 1000));

type CardStatus = keyof typeof TASK_STATUS_LABEL;

/**
 * One orchestrator run as a studio thread: the objective, the plan, and one live card per agent
 * showing why DaveCode picked that agent, live output, changed files, and a 1-click button to
 * jump into an interactive terminal with that agent.
 */
export function RunThread({
  run,
  folderName,
  onOpenTerminals,
  onOpenAgentTerminal,
}: {
  run: OrchestratorRun;
  folderName?: string | undefined;
  onOpenTerminals: () => void;
  onOpenAgentTerminal?: (agent: OrchestratorAgent, projectId?: string) => void;
}) {
  const active = isActiveRun(run);
  const now = useNow(active);
  useOrchestratorTranscript(run.id);
  const cancel = useCancelOrchestratorRun();
  const apply = useApplyOrchestratorRun();
  const [notice, setNotice] = useState<{ error: boolean; text: string }>();
  const [expanded, setExpanded] = useState<string>();
  const plan = planStatus(run);
  const files = runChangedFiles(run);
  const direct = run.workspaceMode === 'direct';
  const toggle = (id: string) => setExpanded((current) => (current === id ? undefined : id));

  const doCancel = () =>
    cancel.mutate(run.id, { onError: (e) => setNotice({ error: true, text: errorMessage(e) }) });
  const doApply = () =>
    apply.mutate(run.id, {
      onSuccess: (r) =>
        setNotice({
          error: false,
          text: `Merged ${r.integrationBranch ?? 'the run'} into ${r.baseBranch ?? 'your branch'}.`,
        }),
      onError: (e) => setNotice({ error: true, text: errorMessage(e) }),
    });

  return (
    <section
      aria-label="Orchestrator run"
      className="flex h-full min-h-0 flex-col bg-[var(--ws-canvas)] font-sans text-[12px] text-zinc-400"
    >
      <header className="flex h-10 shrink-0 items-center gap-3 border-b border-[var(--ws-border)] bg-[var(--ws-frame)] px-4">
        <span
          aria-hidden
          className={cn('size-2 shrink-0 rounded-full bg-white', active && 'animate-pulse')}
        />
        <span
          className={cn('shrink-0 font-medium capitalize', STATUS_TEXT[run.status])}
          aria-live="polite"
        >
          {RUN_STATUS_LABEL[run.status]}
          {run.appliedAt && <span className="font-normal text-zinc-500"> · applied</span>}
        </span>
        {runProgress(run) && (
          <span className="shrink-0 font-mono text-[11px] tabular-nums text-zinc-500">
            {runProgress(run)} tasks
          </span>
        )}
        <span className="shrink-0 font-mono text-[11px] tabular-nums text-zinc-500">
          {elapsed(runElapsedMs(run, now))}
        </span>
        {direct ? (
          <span className="flex min-w-0 items-center gap-1 rounded bg-[var(--ws-surface)] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400">
            <Folder aria-hidden className="size-3 shrink-0 text-zinc-500" />
            <span className="truncate">{folderName ?? 'Local folder'}</span>
          </span>
        ) : (
          run.baseBranch && (
            <span
              className="flex min-w-0 items-center gap-1 font-mono text-[11px] text-zinc-500"
              title={`${run.baseBranch} → ${run.integrationBranch ?? ''}`}
            >
              <GitBranch aria-hidden className="size-3 shrink-0" />
              <span className="truncate">
                {run.baseBranch}
                {run.integrationBranch && (
                  <span className="text-zinc-600"> → {run.integrationBranch}</span>
                )}
              </span>
            </span>
          )
        )}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          {active && (
            <button
              type="button"
              onClick={doCancel}
              disabled={cancel.isPending}
              className="flex h-7 items-center gap-1.5 rounded-md border border-[var(--ws-border-strong)] px-2.5 text-[11px] font-medium text-zinc-200 transition-colors hover:bg-[var(--ws-elevated)] disabled:opacity-50"
            >
              <Square aria-hidden className="size-2.5" />
              {cancel.isPending ? 'Cancelling…' : 'Cancel'}
            </button>
          )}
          {canApply(run) && <ApplyButton run={run} pending={apply.isPending} onApply={doApply} />}
          <button
            type="button"
            onClick={onOpenTerminals}
            title="Back to the terminals"
            className="flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] text-zinc-400 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
          >
            <TerminalSquare aria-hidden className="size-3.5" />
            Terminals
          </button>
        </span>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 p-5">
          <div className="flex justify-end">
            <div className="max-w-[78%] rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-4 py-3">
              <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-zinc-100">
                {run.objective}
              </p>
              <p className="mt-1.5 text-right font-mono text-[10px] text-zinc-500">
                {formatRelative(Date.parse(run.createdAt))}
                {run.access === 'full' && ' · full access'}
                {direct && ' · direct in folder'}
              </p>
            </div>
          </div>

          <Narration>
            {run.status === 'planning' ? (
              <>
                <AgentName agent={run.planner} /> is reading the project and choosing the best agent
                plan for this objective.
              </>
            ) : run.tasks.length > 0 ? (
              direct ? (
                <>
                  <AgentName agent={run.planner} /> planned {run.tasks.length}{' '}
                  {run.tasks.length === 1 ? 'task' : 'tasks'} directly in{' '}
                  <span className="font-medium text-zinc-200">{folderName ?? 'your folder'}</span>.
                  Changes land live — no git branches needed.
                </>
              ) : (
                <>
                  <AgentName agent={run.planner} /> planned {run.tasks.length}{' '}
                  {run.tasks.length === 1 ? 'task' : 'tasks'}. Each runs in its own isolated git
                  worktree; your files stay untouched until you press Apply.
                </>
              )
            ) : (
              <>The run ended before a plan was produced.</>
            )}
          </Narration>

          <ul
            aria-label="Agents"
            className="grid gap-3"
            style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 360px), 1fr))' }}
          >
            <AgentCard
              runId={run.id}
              taskId={PLAN_TASK_ID}
              tag="plan"
              title="Plan & agent routing"
              agent={run.planner}
              status={plan}
              time={elapsed(planElapsedMs(run, now))}
              expanded={expanded === PLAN_TASK_ID}
              onToggle={toggle}
              empty={plan === 'running' ? 'Analyzing the folder…' : 'No planner output.'}
              plan={run.tasks}
            />
            {run.tasks.map((task) => (
              <TaskCard
                key={task.id}
                run={run}
                task={task}
                time={elapsed(taskElapsedMs(task, now))}
                expanded={expanded === task.id}
                onToggle={toggle}
                onOpenTerminal={
                  onOpenAgentTerminal
                    ? () => onOpenAgentTerminal(task.agent, run.projectId)
                    : undefined
                }
              />
            ))}
          </ul>

          {!active && (
            <Narration>
              <div className="space-y-2.5">
                {run.summary && (
                  <p className="whitespace-pre-wrap break-words text-[13px] leading-relaxed text-zinc-200">
                    {run.summary}
                  </p>
                )}
                {run.error && run.error !== run.summary && (
                  <p className="whitespace-pre-wrap break-words text-[12px] text-red-400">
                    {run.error}
                  </p>
                )}
                {files.length > 0 && (
                  <details className="rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 py-2">
                    <summary className="cursor-pointer font-mono text-[11px] text-zinc-300 hover:text-zinc-100">
                      {files.length === 1 ? '1 file changed' : `${files.length} files changed`}
                      {!direct && run.integrationBranch ? ` on ${run.integrationBranch}` : ''}
                    </summary>
                    <ul className="mt-2 max-h-40 space-y-0.5 overflow-y-auto font-mono text-[11px] text-zinc-400">
                      {files.map((file) => (
                        <li key={file} className="truncate" title={file}>
                          {file}
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
                {canApply(run) && (
                  <ApplyButton run={run} pending={apply.isPending} onApply={doApply} />
                )}
              </div>
            </Narration>
          )}
          {notice && (
            <p
              role={notice.error ? 'alert' : 'status'}
              className={cn(
                'break-words text-[12px]',
                notice.error ? 'text-red-400' : 'text-zinc-300',
              )}
            >
              {notice.text}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function ApplyButton({
  run,
  pending,
  onApply,
}: {
  run: OrchestratorRun;
  pending: boolean;
  onApply: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onApply}
      disabled={pending}
      className="flex h-7 max-w-full items-center gap-1.5 rounded-md bg-zinc-100 px-2.5 text-[11px] font-medium text-black transition-colors hover:bg-white disabled:opacity-50"
    >
      <GitMerge aria-hidden className="size-3 shrink-0" />
      <span className="truncate">
        {pending ? 'Applying…' : `Apply to ${run.baseBranch ?? 'base branch'}`}
      </span>
    </button>
  );
}

/** A line from DaveCode itself, between the user's objective and the agents' cards. */
function Narration({ children }: { children: ReactNode }) {
  return (
    <div className="flex gap-2.5">
      <span aria-hidden className="mt-1.5 size-1.5 shrink-0 rounded-full bg-zinc-300" />
      <div className="min-w-0 flex-1 text-[13px] leading-relaxed text-zinc-400">{children}</div>
    </div>
  );
}

function AgentName({ agent }: { agent: OrchestratorAgent | undefined }) {
  if (!agent) return <span className="font-medium text-zinc-200">The planner</span>;
  return (
    <span className="inline-flex items-center gap-1.5 font-medium text-zinc-100">
      <AgentDot agent={agent} />
      {kindMeta(agent).label}
    </span>
  );
}

function TaskCard({
  run,
  task,
  time,
  expanded,
  onToggle,
  onOpenTerminal,
}: {
  run: OrchestratorRun;
  task: OrchestratorTask;
  time: string;
  expanded: boolean;
  onToggle: (id: string) => void;
  onOpenTerminal?: (() => void) | undefined;
}) {
  const showError =
    task.error &&
    (task.status === 'failed' || task.status === 'conflict' || task.status === 'skipped');
  const finished = task.status === 'done' || task.status === 'conflict';
  return (
    <AgentCard
      runId={run.id}
      taskId={task.id}
      tag={task.id}
      title={task.title}
      rationale={task.rationale}
      agent={task.agent}
      status={task.status}
      time={time}
      expanded={expanded}
      onToggle={onToggle}
      onOpenTerminal={onOpenTerminal}
      empty={
        task.status === 'pending'
          ? `Waiting for ${task.dependsOn.length > 0 ? task.dependsOn.join(', ') : 'its turn'}.`
          : 'No output yet.'
      }
      summary={task.summary}
    >
      {task.dependsOn.length > 0 && <span>after {task.dependsOn.join(', ')}</span>}
      {finished && task.changedFiles && (
        <span title={task.changedFiles.join('\n')} className="text-zinc-400">
          {task.changedFiles.length === 1
            ? '1 file changed'
            : `${task.changedFiles.length} files changed`}
        </span>
      )}
      {finished && task.branch && (
        <span className="truncate" title={task.branch}>
          {task.branch}
        </span>
      )}
      {showError && (
        <span className="w-full whitespace-pre-wrap break-words text-red-400">{task.error}</span>
      )}
    </AgentCard>
  );
}

function AgentCard({
  runId,
  taskId,
  tag,
  title,
  rationale,
  agent,
  status,
  time,
  expanded,
  onToggle,
  onOpenTerminal,
  empty,
  summary,
  plan,
  children,
}: {
  runId: string;
  taskId: string;
  tag: string;
  title: string;
  rationale?: string | undefined;
  agent: OrchestratorAgent | undefined;
  status: CardStatus;
  time: string;
  expanded: boolean;
  onToggle: (id: string) => void;
  onOpenTerminal?: (() => void) | undefined;
  empty: string;
  summary?: string | undefined;
  plan?: OrchestratorTask[] | undefined;
  children?: ReactNode;
}) {
  const output = useOrchestratorOutput(runId, taskId);
  const lines = plan && plan.length > 0 ? withoutPlanReply(output) : output;
  const running = status === 'running';
  return (
    <li
      data-agent-card={taskId}
      className={cn(
        'flex min-w-0 flex-col overflow-hidden rounded-xl border bg-[var(--ws-surface)] transition-colors',
        running ? 'border-[var(--ws-border-strong)]' : 'border-[var(--ws-border)]',
        expanded ? 'col-span-full h-[70vh]' : 'h-80',
      )}
    >
      <header className="flex h-8 shrink-0 items-center gap-2 border-b border-[var(--ws-border)] px-3">
        <AgentDot agent={agent} pulse={running} />
        <span className="shrink-0 text-[12px] font-medium text-zinc-200">
          {agent ? kindMeta(agent).label : 'Agent'}
        </span>
        <span className="shrink-0 font-mono text-[10px] text-zinc-500">{tag}</span>
        <span className={cn('ml-auto shrink-0 font-mono text-[10px]', STATUS_TEXT[status])}>
          {TASK_STATUS_LABEL[status]}
        </span>
        <span className="w-10 shrink-0 text-right font-mono text-[10px] tabular-nums text-zinc-500">
          {time}
        </span>
        {onOpenTerminal && (
          <button
            type="button"
            aria-label={`Open ${agent ? kindMeta(agent).label : 'agent'} terminal`}
            title="Open interactive terminal with this agent"
            onClick={onOpenTerminal}
            className="rounded p-1 text-zinc-500 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
          >
            <TerminalSquare aria-hidden className="size-3" />
          </button>
        )}
        <button
          type="button"
          aria-label={expanded ? `Shrink ${title}` : `Expand ${title}`}
          aria-expanded={expanded}
          onClick={() => onToggle(taskId)}
          className="rounded p-1 text-zinc-500 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
        >
          {expanded ? (
            <Minimize2 aria-hidden className="size-3" />
          ) : (
            <Maximize2 aria-hidden className="size-3" />
          )}
        </button>
      </header>
      <div className="shrink-0 border-b border-[var(--ws-border)] px-3 py-2">
        <p
          className={cn('text-[12.5px] font-medium text-zinc-100', !expanded && 'truncate')}
          title={title}
        >
          {title}
        </p>
        {rationale && (
          <p
            className={cn('mt-0.5 text-[11px] text-zinc-500', !expanded && 'truncate')}
            title={rationale}
          >
            {rationale}
          </p>
        )}
      </div>
      <OutputLog
        key={`${runId}:${taskId}`}
        lines={lines}
        label={`Activity of ${title}`}
        empty={empty}
        summary={summary}
      >
        {plan && plan.length > 0 && (
          <ol
            aria-label="Planned tasks"
            className="mt-2 space-y-1 border-t border-[var(--ws-border)] pt-2"
          >
            {plan.map((task) => (
              <li key={task.id} className="flex items-baseline gap-2">
                <span className="w-5 shrink-0 font-mono text-[10px] text-zinc-500">{task.id}</span>
                <AgentDot agent={task.agent} />
                <span className="w-12 shrink-0 font-mono text-[10px] text-zinc-400">
                  {task.agent}
                </span>
                <span className="min-w-0 break-words text-[11px] text-zinc-200">
                  {task.title}
                  {task.rationale && <span className="text-zinc-500"> · {task.rationale}</span>}
                  {task.dependsOn.length > 0 && (
                    <span className="text-zinc-600"> · after {task.dependsOn.join(', ')}</span>
                  )}
                </span>
              </li>
            ))}
          </ol>
        )}
      </OutputLog>
      {children && (
        <footer className="flex max-h-16 shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 overflow-y-auto border-t border-[var(--ws-border)] px-3 py-1.5 font-mono text-[10px] text-zinc-500">
          {children}
        </footer>
      )}
    </li>
  );
}

const LINE_CLASS: Record<OutputLine['kind'], string> = {
  text: 'text-zinc-300',
  tool: 'text-zinc-500',
  status: 'text-zinc-500',
  error: 'text-red-400',
};

/** Live output that follows new lines unless the user scrolled up to read. */
function OutputLog({
  lines,
  label,
  empty,
  summary,
  children,
}: {
  lines: OutputLine[];
  label: string;
  empty: string;
  summary: string | undefined;
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll whenever new lines arrive
  useLayoutEffect(() => {
    const el = box.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [lines, summary]);
  const last = lines.at(-1);
  const repeated = summary !== undefined && last?.kind === 'text' && summary.endsWith(last.text);
  return (
    <div
      ref={box}
      role="log"
      aria-label={label}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: a scroll area must be reachable by keyboard
      tabIndex={0}
      onScroll={(e) => {
        const el = e.currentTarget;
        stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 24;
      }}
      className="min-h-0 flex-1 overflow-y-auto px-3 py-2 font-mono text-[11px] leading-relaxed outline-none focus-visible:ring-1 focus-visible:ring-zinc-600"
    >
      {lines.length === 0 && !summary && !children ? (
        <p className="text-zinc-500">{empty}</p>
      ) : (
        lines.map((line) => (
          <div
            key={line.id}
            className={cn('whitespace-pre-wrap break-words', LINE_CLASS[line.kind])}
          >
            {line.kind === 'tool' ? `› ${line.text}` : line.text || ' '}
          </div>
        ))
      )}
      {summary && !repeated && (
        <p className="mt-2 whitespace-pre-wrap break-words border-t border-[var(--ws-border)] pt-2 text-zinc-200">
          {summary}
        </p>
      )}
      {children}
    </div>
  );
}

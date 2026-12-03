import {
  ChevronDown,
  ChevronRight,
  Folder,
  FolderPlus,
  GitBranch,
  GitCompareArrows,
  Minus,
  PanelLeftClose,
  Plus,
  Settings,
  Sparkles,
  SquareArrowOutUpRight,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { BrandMark } from '../../components/shell/Sidebar';
import { cn } from '../../lib/cn';
import type { DesktopProject, PaneKind } from '../../lib/desktop';
import { formatRelative } from '../../lib/format';
import { isActiveRun, RUN_STATUS_LABEL, runProgress } from '../../lib/orchestrator';
import type { OrchestratorRun } from '../../lib/types';
import { KINDS, kindMeta } from './kinds';
import { STATUS_TEXT } from './Orchestrator';
import { EditableName } from './Pane';

export interface SidebarSession {
  key: number;
  kind: PaneKind;
  name: string;
  projectId?: string | undefined;
  minimized: boolean;
  live: boolean;
  /** Short branch of its isolated workspace, when it has one. */
  branch?: string | undefined;
  /** It finished or asked for the person while they looked elsewhere. */
  attention: boolean;
}

/** Runs listed before "Show all". */
const RUNS_SHOWN = 6;

function RowButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className="rounded p-0.5 text-zinc-500 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
    >
      {children}
    </button>
  );
}

/**
 * Multi-folder studio sidebar: shows every open folder with a unified `+` picker to launch
 * any agent or shell inside that folder, active terminal sessions, orchestrator runs, and
 * clean Changes + Settings controls in the footer.
 */
export function SessionSidebar({
  projects,
  activeProjectId,
  onAddProject,
  onSelectProject,
  onRemoveProject,
  sessions,
  focused,
  showingRun,
  onSelectSession,
  onRenameSession,
  onToggleMinimize,
  onCloseSession,
  onAdd,
  isolateOffered,
  isolate,
  onIsolate,
  creating,
  addError,
  runsOffered,
  runs,
  runId,
  onSelectRun,
  onNewRun,
  changesOffered,
  changesCount,
  onShowChanges,
  onOpenSettings,
  onCollapse,
  installed,
  defaultAgent,
  yolo,
}: {
  projects: DesktopProject[];
  activeProjectId: string | undefined;
  onAddProject: (() => void) | undefined;
  onSelectProject: (id: string) => void;
  onRemoveProject: (id: string) => void;
  sessions: SidebarSession[];
  focused: number | undefined;
  /** A run is on screen instead of the terminals, so no session row is current. */
  showingRun: boolean;
  onSelectSession: (key: number) => void;
  onRenameSession: (key: number, name: string) => void;
  onToggleMinimize: (key: number) => void;
  onCloseSession: (key: number) => void;
  onAdd: (kind: PaneKind, projectId?: string) => void;
  isolateOffered: boolean;
  isolate: boolean;
  onIsolate: (on: boolean) => void;
  creating: boolean;
  addError: string | undefined;
  runsOffered: boolean;
  runs: OrchestratorRun[];
  runId: string | undefined;
  onSelectRun: (id: string) => void;
  onNewRun: (projectId?: string) => void;
  changesOffered: boolean;
  changesCount: number;
  onShowChanges: () => void;
  onOpenSettings: () => void;
  onCollapse: () => void;
  /** Which agent CLIs are on this computer; undefined until known. */
  installed: Map<string, boolean> | undefined;
  defaultAgent: PaneKind;
  /** New agent sessions start without asking for permission. */
  yolo: boolean;
}) {
  /** Which folder id (or `'default'`) currently has its unified `+` menu open. */
  const [menuFor, setMenuFor] = useState<string | undefined>(undefined);
  const [confirmCloseKey, setConfirmCloseKey] = useState<number | undefined>(undefined);
  const [allKinds, setAllKinds] = useState(false);
  const [collapsedFolders, setCollapsedFolders] = useState<ReadonlySet<string>>(() => new Set());
  const [allRuns, setAllRuns] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuFor) return;
    const onDown = (event: MouseEvent) => {
      const target = event.target as HTMLElement | null;
      if (menuRef.current?.contains(target)) return;
      if (target?.closest('[data-new-session-trigger]')) return;
      setMenuFor(undefined);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuFor(undefined);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [menuFor]);

  const present = KINDS.filter(
    (k) => k.kind === 'shell' || installed === undefined || installed.get(k.kind),
  ).sort((a, b) => Number(b.kind === defaultAgent) - Number(a.kind === defaultAgent));
  const absent = KINDS.filter((k) => !present.includes(k));
  const shownRuns = allRuns ? runs : runs.slice(0, RUNS_SHOWN);

  const toggleFolder = (id: string) => {
    setCollapsedFolders((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const renderNewMenu = (folderId: string | undefined, canIsolate: boolean) => (
    <div
      ref={menuRef}
      id="new-session-menu"
      role="menu"
      aria-label="New session"
      className="mx-2 my-1.5 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] p-1 shadow-xl animate-pop-in"
    >
      <div className="flex items-center justify-between px-2 py-1 text-[10px] font-medium tracking-wide text-zinc-500 uppercase">
        <span>Open in folder</span>
        {yolo && (
          <span
            title="YOLO mode: agents run commands and edits without prompting"
            className="rounded border border-amber-300/40 px-1 py-px font-mono text-[9px] text-amber-300"
          >
            YOLO
          </span>
        )}
      </div>
      {[...present, ...(allKinds ? absent : [])].map(({ kind, label, accent }) => {
        const missing = absent.some((k) => k.kind === kind);
        return (
          <button
            key={kind}
            type="button"
            role="menuitem"
            disabled={creating}
            title={missing ? `${label} was not found on this computer` : undefined}
            onClick={() => {
              onAdd(kind, folderId);
              setMenuFor(undefined);
            }}
            className={cn(
              'flex h-7 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100 disabled:opacity-50',
              missing ? 'text-zinc-600' : 'text-zinc-200',
            )}
          >
            <span
              aria-hidden
              className="size-1.5 shrink-0 rounded-full"
              style={{ background: accent }}
            />
            <span className="truncate">{label}</span>
            {kind === defaultAgent && (
              <span className="ml-auto font-mono text-[10px] text-zinc-500">default</span>
            )}
            {missing && (
              <span className="ml-auto font-mono text-[10px] text-zinc-600">not found</span>
            )}
          </button>
        );
      })}
      {absent.length > 0 && (
        <button
          type="button"
          onClick={() => setAllKinds((all) => !all)}
          className="mt-0.5 flex h-6 w-full items-center px-2 text-left text-[11px] text-zinc-500 transition-colors hover:text-zinc-200"
        >
          {allKinds ? 'Show fewer agents' : `More agents (${absent.length})`}
        </button>
      )}
      {canIsolate && (
        <label
          title="New sessions get their own git worktree and branch, so agents never step on each other"
          className="mt-1 flex h-7 cursor-pointer items-center gap-2 border-t border-[var(--ws-border)] px-2 pt-1 text-[11px] text-zinc-400 hover:text-zinc-200"
        >
          <input
            type="checkbox"
            checked={isolate}
            onChange={(event) => onIsolate(event.target.checked)}
            className="size-3 accent-white"
          />
          <GitBranch aria-hidden className="size-3 shrink-0" />
          <span>{creating ? 'Creating worktree…' : 'Isolated worktree'}</span>
        </label>
      )}
    </div>
  );

  const renderSessionRow = (session: SidebarSession) => {
    const meta = kindMeta(session.kind);
    const current = !showingRun && session.key === focused && !session.minimized;
    return (
      <li
        key={session.key}
        aria-current={current ? 'true' : undefined}
        className={cn(
          'group mx-1.5 flex h-7 items-center gap-2 rounded-md px-2 text-[12px] transition-colors',
          current
            ? 'bg-[var(--ws-elevated)] text-zinc-100'
            : 'text-zinc-400 hover:bg-[var(--ws-surface)] hover:text-zinc-200',
        )}
      >
        <button
          type="button"
          aria-label={session.minimized ? `Restore ${session.name}` : `Go to ${session.name}`}
          onClick={() => onSelectSession(session.key)}
          className="flex size-3.5 shrink-0 items-center justify-center"
        >
          <span
            aria-hidden
            className={cn(
              'size-1.5 rounded-full',
              session.minimized && 'ring-1 ring-zinc-600 ring-offset-1 ring-offset-black',
            )}
            style={{ background: session.live ? meta.accent : '#52525b' }}
          />
        </button>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the dot button is the keyboard path */}
        {/* biome-ignore lint/a11y/useKeyWithClickEvents: the dot button is the keyboard path */}
        <div
          onClick={() => onSelectSession(session.key)}
          className="flex min-w-0 flex-1 cursor-default items-center gap-1.5"
        >
          <EditableName
            name={session.name}
            label={`Name of ${session.name}`}
            onRename={(name) => onRenameSession(session.key, name)}
            className={cn(
              session.minimized ? 'text-zinc-500' : 'text-zinc-200',
              !session.live && 'line-through decoration-zinc-600',
            )}
          />
          {session.branch && (
            <span className="flex min-w-0 shrink items-center gap-0.5 font-mono text-[10px] text-zinc-500">
              <GitBranch aria-hidden className="size-2.5 shrink-0" />
              <span className="truncate">{session.branch}</span>
            </span>
          )}
        </div>
        {session.attention && (
          <span
            role="img"
            aria-label="Finished or needs you"
            title="Finished or needs you"
            className="size-1.5 shrink-0 rounded-full bg-white"
          />
        )}
        {session.minimized && (
          <span className="shrink-0 font-mono text-[10px] text-zinc-600">min</span>
        )}
        <span className="hidden shrink-0 items-center gap-0.5 group-focus-within:flex group-hover:flex">
          <RowButton
            label={session.minimized ? `Restore ${session.name}` : `Minimize ${session.name}`}
            onClick={() => onToggleMinimize(session.key)}
          >
            {session.minimized ? (
              <SquareArrowOutUpRight aria-hidden className="size-3" />
            ) : (
              <Minus aria-hidden className="size-3" />
            )}
          </RowButton>
          {confirmCloseKey === session.key ? (
            <button
              type="button"
              ref={(el) => el?.focus()}
              onMouseDown={(event) => event.stopPropagation()}
              onClick={(event) => {
                event.stopPropagation();
                setConfirmCloseKey(undefined);
                onCloseSession(session.key);
              }}
              onBlur={() => setConfirmCloseKey(undefined)}
              className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-medium text-red-400 hover:bg-red-500/30"
            >
              Close?
            </button>
          ) : (
            <RowButton
              label={`Close ${session.name}`}
              onClick={() => {
                if (session.live && session.kind !== 'shell') {
                  setConfirmCloseKey(session.key);
                  return;
                }
                onCloseSession(session.key);
              }}
            >
              <X aria-hidden className="size-3" />
            </RowButton>
          )}
        </span>
      </li>
    );
  };

  // Match sessions without an explicit projectId to the active/first project so nothing gets orphaned.
  const fallbackProjectId = activeProjectId ?? projects[0]?.id;

  return (
    <aside
      id="workspace-sidebar"
      aria-label="Workspace"
      className="flex w-64 shrink-0 flex-col border-r border-[var(--ws-border)] bg-[var(--ws-frame)] font-sans text-[12px] text-zinc-400 select-none"
    >
      <div className="flex h-11 shrink-0 items-center gap-2 border-b border-[var(--ws-border)] px-3">
        <BrandMark className="size-5 shrink-0" />
        <span className="text-[13px] font-semibold tracking-tight text-zinc-100">DaveCode</span>
        <span className="ml-auto flex items-center gap-0.5">
          {onAddProject && (
            <button
              type="button"
              aria-label="Add folder"
              title="Add folder to workspace (Ctrl+O)"
              onClick={onAddProject}
              className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
            >
              <FolderPlus aria-hidden className="size-3.5" />
            </button>
          )}
          <button
            type="button"
            aria-label="Hide the sidebar"
            title="Hide the sidebar (Ctrl+Shift+B)"
            onClick={onCollapse}
            className="rounded-md p-1.5 text-zinc-500 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
          >
            <PanelLeftClose aria-hidden className="size-3.5" />
          </button>
        </span>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto py-2">
        <div className="flex items-center justify-between px-3 pb-1 text-[10px] font-medium tracking-wider text-zinc-500 uppercase">
          <span>Folders</span>
          {projects.length === 0 && (
            <button
              type="button"
              data-new-session-trigger
              aria-label="New session"
              title="New session"
              onClick={() => setMenuFor((cur) => (cur === 'default' ? undefined : 'default'))}
              className="rounded p-0.5 text-zinc-400 hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
            >
              <Plus aria-hidden className="size-3.5" />
            </button>
          )}
        </div>

        {projects.length === 0 ? (
          <div className="px-2">
            {menuFor === 'default' && renderNewMenu(undefined, isolateOffered)}
            <ul aria-label="Open sessions" className="space-y-0.5">
              {sessions.map(renderSessionRow)}
            </ul>
            {onAddProject && (
              <button
                type="button"
                onClick={onAddProject}
                className="mt-2 flex h-8 w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-[var(--ws-border-strong)] px-3 text-[12px] text-zinc-300 transition-colors hover:bg-[var(--ws-surface)] hover:text-zinc-100"
              >
                <FolderPlus aria-hidden className="size-3.5" />
                Add folder
              </button>
            )}
          </div>
        ) : (
          <div className="space-y-1">
            {projects.map((project) => {
              const isActive = project.id === activeProjectId;
              const isCollapsed = collapsedFolders.has(project.id);
              const folderSessions = sessions.filter(
                (s) => (s.projectId ?? fallbackProjectId) === project.id,
              );
              const isMenuOpen = menuFor === project.id;
              return (
                <div key={project.id} className="space-y-0.5">
                  <div
                    className={cn(
                      'group mx-1.5 flex h-7 items-center gap-1.5 rounded-md px-1.5 transition-colors',
                      isActive
                        ? 'bg-[var(--ws-surface)] text-zinc-100'
                        : 'text-zinc-400 hover:bg-[var(--ws-surface)]/60 hover:text-zinc-200',
                    )}
                  >
                    <button
                      type="button"
                      aria-label={
                        isCollapsed ? `Expand ${project.name}` : `Collapse ${project.name}`
                      }
                      onClick={() => toggleFolder(project.id)}
                      className="rounded p-0.5 text-zinc-500 hover:text-zinc-200"
                    >
                      {isCollapsed ? (
                        <ChevronRight aria-hidden className="size-3" />
                      ) : (
                        <ChevronDown aria-hidden className="size-3" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSelectProject(project.id)}
                      title={project.path}
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                    >
                      <Folder
                        aria-hidden
                        className={cn(
                          'size-3.5 shrink-0',
                          isActive ? 'text-zinc-200' : 'text-zinc-500',
                        )}
                      />
                      <span className="truncate text-[12.5px] font-medium">{project.name}</span>
                    </button>
                    <span className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        data-new-session-trigger
                        aria-label={`New session in ${project.name}`}
                        aria-expanded={isMenuOpen}
                        title={`New agent or terminal in ${project.name}`}
                        onClick={(event) => {
                          event.stopPropagation();
                          onSelectProject(project.id);
                          setMenuFor((cur) => (cur === project.id ? undefined : project.id));
                        }}
                        className={cn(
                          'rounded p-1 transition-colors',
                          isMenuOpen
                            ? 'bg-[var(--ws-elevated)] text-zinc-100'
                            : 'text-zinc-400 hover:bg-[var(--ws-elevated)] hover:text-zinc-100',
                        )}
                      >
                        <Plus aria-hidden className="size-3.5" />
                      </button>
                      {projects.length > 1 && (
                        <button
                          type="button"
                          aria-label={`Remove ${project.name} from workspace`}
                          title={`Remove ${project.name}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            onRemoveProject(project.id);
                          }}
                          className="hidden rounded p-1 text-zinc-500 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100 group-focus-within:flex group-hover:flex"
                        >
                          <X aria-hidden className="size-3" />
                        </button>
                      )}
                    </span>
                  </div>

                  {isMenuOpen && renderNewMenu(project.id, isolateOffered && project.isGit)}

                  {!isCollapsed && folderSessions.length > 0 && (
                    <ul aria-label={`Sessions in ${project.name}`} className="space-y-0.5 pl-2">
                      {folderSessions.map(renderSessionRow)}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {addError && (
          <p role="alert" className="mx-3 mt-2 break-words text-[11px] text-red-400">
            {addError}
          </p>
        )}

        {runsOffered && (
          <div className="mt-4 border-t border-[var(--ws-border)] pt-3">
            <div className="flex items-center justify-between px-3 pb-1 text-[10px] font-medium tracking-wider text-zinc-500 uppercase">
              <span className="flex items-center gap-1.5">
                <Sparkles aria-hidden className="size-3" />
                Orchestrator
              </span>
              <button
                type="button"
                aria-label="New orchestrator run"
                title="Start a new orchestrated run"
                onClick={() => onNewRun(activeProjectId)}
                className="rounded p-0.5 text-zinc-400 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
              >
                <Plus aria-hidden className="size-3.5" />
              </button>
            </div>
            <ul aria-label="Orchestrator runs" className="space-y-0.5 px-1.5">
              {shownRuns.map((run) => {
                const current = showingRun && run.id === runId;
                const active = isActiveRun(run);
                return (
                  <li key={run.id}>
                    <button
                      type="button"
                      aria-current={current ? 'true' : undefined}
                      onClick={() => onSelectRun(run.id)}
                      title={run.objective}
                      className={cn(
                        'flex w-full flex-col gap-0.5 rounded-md px-2 py-1.5 text-left transition-colors',
                        current
                          ? 'bg-[var(--ws-elevated)] text-zinc-100'
                          : 'hover:bg-[var(--ws-surface)]',
                      )}
                    >
                      <span className="flex items-center gap-2">
                        <span
                          aria-hidden
                          className={cn(
                            'size-1.5 shrink-0 rounded-full',
                            active ? 'animate-pulse bg-white' : 'bg-zinc-600',
                          )}
                        />
                        <span className="truncate text-[12px] text-zinc-200">{run.objective}</span>
                      </span>
                      <span className="flex items-center gap-2 pl-3.5 font-mono text-[10px]">
                        <span className={STATUS_TEXT[run.status]}>
                          {RUN_STATUS_LABEL[run.status]}
                        </span>
                        {runProgress(run) && (
                          <span className="tabular-nums text-zinc-500">{runProgress(run)}</span>
                        )}
                        {run.workspaceMode === 'direct' && (
                          <span className="text-zinc-500">local</span>
                        )}
                        {run.appliedAt && <span className="text-zinc-500">applied</span>}
                        <span className="ml-auto text-zinc-600">
                          {formatRelative(Date.parse(run.createdAt))}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
            {runs.length === 0 && (
              <p className="px-3 py-1 text-[11px] leading-relaxed text-zinc-500">
                Describe an objective below and DaveCode picks the right agents for you.
              </p>
            )}
            {runs.length > RUNS_SHOWN && (
              <button
                type="button"
                onClick={() => setAllRuns((all) => !all)}
                className="mt-1 px-3 py-1 text-[11px] text-zinc-500 hover:text-zinc-200"
              >
                {allRuns ? 'Show fewer' : `Show all ${runs.length}`}
              </button>
            )}
          </div>
        )}
      </div>

      <footer className="shrink-0 space-y-0.5 border-t border-[var(--ws-border)] p-1.5">
        {changesOffered && (
          <button
            type="button"
            onClick={onShowChanges}
            title="Review git changes, commit, push and open a pull request"
            className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-zinc-300 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
          >
            <GitCompareArrows aria-hidden className="size-3.5 text-zinc-400" />
            <span>Changes</span>
            {changesCount > 0 && (
              <span className="ml-auto rounded bg-[var(--ws-elevated)] px-1.5 py-0.5 font-mono text-[10px] tabular-nums text-zinc-200">
                {changesCount}
              </span>
            )}
          </button>
        )}
        <button
          type="button"
          onClick={onOpenSettings}
          className="flex h-8 w-full items-center gap-2 rounded-md px-2 text-left text-[12px] text-zinc-300 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
        >
          <Settings aria-hidden className="size-3.5 text-zinc-400" />
          <span>Settings</span>
        </button>
      </footer>
    </aside>
  );
}

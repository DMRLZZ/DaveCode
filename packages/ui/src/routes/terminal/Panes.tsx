import {
  ChevronDown,
  ChevronUp,
  Columns3,
  Folder,
  GitCompareArrows,
  PanelLeftOpen,
  Plus,
  SendHorizontal,
  Sparkles,
  TerminalSquare,
} from 'lucide-react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from 'react';
import { errorMessage } from '../../lib/api';
import { changedFileCount, shortBranch } from '../../lib/changes';
import { cn } from '../../lib/cn';
import { useOrchestratorRunMap } from '../../lib/data';
import {
  type DesktopProject,
  onNotificationClick,
  type PaneKind,
  type ProjectsSnapshot,
  projectsBridge,
  type TerminalBridge,
  workspaceBridge,
} from '../../lib/desktop';
import { takeFirstSession } from '../../lib/first-session';
import { useInstalled } from '../../lib/installed';
import {
  type Divider,
  dividers,
  type Layout,
  paneRects,
  resizeAt,
  type SplitDirection,
} from '../../lib/layout';
import { notifyUser } from '../../lib/notify';
import {
  availableAgents,
  isActiveRun,
  orchestratorOffered,
  sortedRuns,
  startRequest,
  toggleAgent,
} from '../../lib/orchestrator';
import { usePreferences } from '../../lib/preferences';
import {
  useChangesWorkspaces,
  useCreateWorkspace,
  useOrchestratorAgents,
  useOrchestratorRuns,
  useStartOrchestratorRun,
} from '../../lib/queries';
import { workspaceAction } from '../../lib/sessions';
import type {
  OrchestratorAccess,
  OrchestratorAgent,
  OrchestratorRequestedMode,
} from '../../lib/types';
import {
  EMPTY_WORKSPACE,
  initialWorkspace,
  isShown,
  parseSavedWorkspace,
  restoreWorkspace,
  savedWorkspace,
  type WorkspaceState,
  workspaceReducer,
} from '../../lib/workspace';
import { ChangesPanel } from './Changes';
import { KINDS, kindMeta } from './kinds';
import {
  AccessToggle,
  AgentRoutingMenu,
  type BarMode,
  ModeSwitch,
  WorkspaceModePill,
} from './Orchestrator';
import { Pane, type PaneAttention } from './Pane';
import { RunThread } from './RunThread';
import { SessionSidebar, type SidebarSession } from './SessionSidebar';
import { SettingsModal } from './SettingsModal';

type View = 'terminals' | 'run';
type Target = 'agents' | 'focused';

/** How long the page waits for the saved workspace before it opens a fresh one. */
const LOAD_TIMEOUT_MS = 3000;
/** A burst of changes (a border being dragged) is saved once it settles. */
const SAVE_DELAY_MS = 300;

/** What the workspace opens with: the last launch's sessions, layout and preferences. */
interface Opening {
  state: WorkspaceState;
  sidebar: boolean;
  access: OrchestratorAccess;
  workspaceMode: OrchestratorRequestedMode;
  projects: DesktopProject[];
  activeProjectId?: string | undefined;
  /** Isolated sessions brought back from the last launch, whose worktree may be gone since. */
  restoredIsolated: ReadonlySet<number>;
}

function freshOpening(projects: DesktopProject[], activeProjectId?: string): Opening {
  const agent = takeFirstSession();
  const base = agent
    ? workspaceReducer(EMPTY_WORKSPACE, {
        type: 'open',
        kind: agent,
        label: kindMeta(agent).label,
        ...(activeProjectId ? { projectId: activeProjectId } : {}),
      })
    : activeProjectId
      ? workspaceReducer(EMPTY_WORKSPACE, {
          type: 'open',
          kind: 'shell',
          label: 'Shell',
          projectId: activeProjectId,
        })
      : initialWorkspace();
  return {
    state: base,
    sidebar: true,
    access: 'full',
    workspaceMode: 'direct',
    projects,
    activeProjectId,
    restoredIsolated: new Set(),
  };
}

/**
 * The studio workspace. Loads the saved open folders, sessions and layout before spawning
 * any PTY so DaveCode opens directly where you left off.
 */
export function Panes({ bridge, active }: { bridge: TerminalBridge; active: boolean }) {
  const [opening, setOpening] = useState<Opening>();
  useEffect(() => {
    let settled = false;
    const finish = (value: Opening) => {
      if (settled) return;
      settled = true;
      setOpening(value);
    };
    const timer = window.setTimeout(() => finish(freshOpening([])), LOAD_TIMEOUT_MS);
    const store = workspaceBridge();
    const proj = projectsBridge();

    const emptyProjects: ProjectsSnapshot = { projects: [] };
    Promise.all([
      store ? store.load().catch(() => undefined) : Promise.resolve(undefined),
      proj ? proj.list().catch(() => emptyProjects) : Promise.resolve(emptyProjects),
    ]).then(([savedRaw, projSnap]) => {
      const projects = projSnap?.projects ?? [];
      const activeProjectId = projSnap?.activeId ?? projects[0]?.id;
      const saved = parseSavedWorkspace(savedRaw);
      if (!saved) return finish(freshOpening(projects, activeProjectId));
      const restored = restoreWorkspace(saved) ?? freshOpening(projects, activeProjectId).state;
      const state = activeProjectId
        ? {
            ...restored,
            sessions: restored.sessions.map((s) =>
              s.projectId ? s : { ...s, projectId: activeProjectId },
            ),
          }
        : restored;
      finish({
        state,
        sidebar: saved.sidebar,
        access: saved.access,
        workspaceMode: saved.workspaceMode ?? 'direct',
        projects,
        activeProjectId,
        restoredIsolated: new Set(state.sessions.filter((s) => s.workspace).map((s) => s.key)),
      });
    });

    return () => {
      settled = true;
      window.clearTimeout(timer);
    };
  }, []);
  if (!opening) return <div aria-busy="true" className="h-full bg-[var(--ws-frame)]" />;
  return <Workspace bridge={bridge} active={active} opening={opening} />;
}

/** A border between two panes that can be dragged. */
function DividerHandle({
  divider,
  layout,
  area,
  onResize,
  onReset,
}: {
  divider: Divider;
  layout: Layout;
  area: RefObject<HTMLDivElement | null>;
  onResize: (layout: Layout) => void;
  onReset: () => void;
}) {
  const column = divider.kind === 'column';
  const [dragging, setDragging] = useState(false);
  const start = useRef<{ x: number; y: number; layout: Layout } | undefined>(undefined);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    start.current = { x: event.clientX, y: event.clientY, layout };
    setDragging(true);
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const from = start.current;
    const box = area.current?.getBoundingClientRect();
    if (!from || !box || box.width === 0 || box.height === 0) return;
    const share = column
      ? (event.clientX - from.x) / box.width
      : (event.clientY - from.y) / box.height;
    onResize(resizeAt(from.layout, divider.path, divider.index, share));
  };
  const end = () => {
    start.current = undefined;
    setDragging(false);
  };
  const step = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const back = column ? 'ArrowLeft' : 'ArrowUp';
    const forward = column ? 'ArrowRight' : 'ArrowDown';
    if (event.key !== back && event.key !== forward) return;
    event.preventDefault();
    onResize(resizeAt(layout, divider.path, divider.index, event.key === back ? -0.02 : 0.02));
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: an <hr> cannot be dragged or focused
    <div
      role="separator"
      aria-orientation={column ? 'vertical' : 'horizontal'}
      aria-label={column ? 'Resize columns' : 'Resize panes'}
      aria-valuenow={Math.round((column ? divider.left : divider.top) * 100)}
      tabIndex={0}
      title="Drag to resize; double-click to even out"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={end}
      onPointerCancel={end}
      onDoubleClick={onReset}
      onKeyDown={step}
      className={cn(
        'group absolute z-10 flex items-center justify-center outline-none',
        column
          ? 'w-2 -translate-x-1/2 cursor-col-resize'
          : 'h-2 -translate-y-1/2 cursor-row-resize',
      )}
      style={{
        left: `${divider.left * 100}%`,
        top: `${divider.top * 100}%`,
        ...(column ? { height: `${divider.height * 100}%` } : { width: `${divider.width * 100}%` }),
      }}
    >
      <span
        aria-hidden
        className={cn(
          'rounded-full bg-zinc-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100',
          dragging && 'opacity-100',
          column ? 'h-full w-px' : 'h-px w-full',
        )}
      />
    </div>
  );
}

function Workspace({
  bridge,
  active,
  opening,
}: {
  bridge: TerminalBridge;
  active: boolean;
  opening: Opening;
}) {
  const [state, dispatch] = useReducer(workspaceReducer, opening.state);
  const [projects, setProjects] = useState<DesktopProject[]>(opening.projects);
  const [activeProjectId, setActiveProjectId] = useState<string | undefined>(
    opening.activeProjectId,
  );
  const [view, setView] = useState<View>('terminals');
  const [liveKeys, setLiveKeys] = useState<ReadonlySet<number>>(() => new Set());
  const [sidebar, setSidebar] = useState<'on' | 'off'>(opening.sidebar ? 'on' : 'off');
  const [composerOpen, setComposerOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const writers = useRef(new Map<number, (data: string) => void>());
  const area = useRef<HTMLDivElement>(null);
  const composer = useRef<HTMLTextAreaElement>(null);
  const [message, setMessage] = useState('');

  // Keep open folders in sync when File -> Add folder (Ctrl+O) is used from the native menu.
  useEffect(() => {
    const proj = projectsBridge();
    if (!proj) return;
    return proj.onChanged((snapshot) => {
      if (!snapshot || !Array.isArray(snapshot.projects)) return;
      setProjects(snapshot.projects);
      setActiveProjectId(snapshot.activeId ?? snapshot.projects[0]?.id);
    });
  }, []);

  const projectById = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const activeProject = activeProjectId ? projectById.get(activeProjectId) : projects[0];
  const resolvedProjectId = activeProject?.id;

  const handleAddProject = async () => {
    const proj = projectsBridge();
    if (!proj) return;
    const result = await proj.add();
    if (!result) return;
    setProjects(result.projects);
    setActiveProjectId(result.activeId ?? result.added?.id);
  };

  const handleSelectProject = (id: string) => {
    setActiveProjectId(id);
    void projectsBridge()?.select(id);
  };

  const handleRemoveProject = async (id: string) => {
    const proj = projectsBridge();
    if (!proj) return;
    dispatch({ type: 'close-project', projectId: id });
    const snapshot = await proj.remove(id);
    if (!snapshot) return;
    setProjects(snapshot.projects);
    setActiveProjectId(snapshot.activeId ?? snapshot.projects[0]?.id);
  };

  // --- Isolated workspaces and the changes review ---------------------------------------------
  const [isolate, setIsolate] = useState(false);
  const [addError, setAddError] = useState<string>();
  const createWorkspace = useCreateWorkspace();
  const changesQuery = useChangesWorkspaces(
    active && Boolean(activeProject?.isGit),
    resolvedProjectId,
  );
  const workspaces = changesQuery.data ?? undefined;
  const gitChangesReady = Boolean(activeProject?.isGit) && workspaces !== undefined;

  const checkedProjects = useRef(new Set<string>());
  useEffect(() => {
    if (opening.restoredIsolated.size === 0 || workspaces === undefined) return;
    const scopeKey = resolvedProjectId ?? '__default__';
    if (checkedProjects.current.has(scopeKey)) return;
    checkedProjects.current.add(scopeKey);
    const ids = new Set(workspaces.map((w) => w.id));
    for (const session of state.sessions) {
      if (!opening.restoredIsolated.has(session.key)) continue;
      if ((session.projectId ?? resolvedProjectId) !== resolvedProjectId) continue;
      if (session.workspace && !ids.has(session.workspace)) {
        dispatch({ type: 'close', key: session.key });
      }
    }
  }, [workspaces, state.sessions, opening.restoredIsolated, resolvedProjectId]);

  const workspaceById = useMemo(
    () => new Map((workspaces ?? []).map((w) => [w.id, w])),
    [workspaces],
  );
  const [changesOpen, setChangesOpen] = useState(false);
  const [changesId, setChangesId] = useState<string>();
  const showChanges = (id?: string) => {
    if (id) setChangesId(id);
    setChangesOpen(true);
  };

  const preferences = usePreferences();
  const installed = useInstalled('agents');

  const add = (kind: PaneKind, projectId: string | undefined = resolvedProjectId) => {
    setAddError(undefined);
    setView('terminals');
    const label = kindMeta(kind).label;
    const targetProject = projectId ? projectById.get(projectId) : activeProject;
    const canIsolateTarget =
      Boolean(targetProject?.isGit) && (projectId === resolvedProjectId ? gitChangesReady : true);
    if (!isolate || !canIsolateTarget) {
      dispatch({
        type: 'open',
        kind,
        label,
        ...(projectId ? { projectId } : {}),
      });
      return;
    }
    createWorkspace.mutate(
      { label, ...(projectId ? { projectId } : {}) },
      {
        onSuccess: (workspace) =>
          dispatch({
            type: 'open',
            kind,
            label,
            ...(projectId ? { projectId } : {}),
            workspace: workspace.id,
          }),
        onError: (error) => setAddError(errorMessage(error)),
      },
    );
  };

  /** A split opens a shell beside the pane, in the same folder (and worktree, if isolated). */
  const split = (near: number, direction: SplitDirection) => {
    const source = state.sessions.find((s) => s.key === near);
    dispatch({
      type: 'open',
      kind: 'shell',
      label: kindMeta('shell').label,
      ...(source?.projectId ? { projectId: source.projectId } : {}),
      workspace: source?.workspace,
      split: { near, direction },
    });
  };
  const select = (key: number) => {
    setView('terminals');
    const session = state.sessions.find((s) => s.key === key);
    if (session?.projectId && session.projectId !== activeProjectId) {
      handleSelectProject(session.projectId);
    }
    dispatch({ type: 'focus', key });
  };

  const onWriter = useCallback((key: number, writer: ((data: string) => void) | undefined) => {
    if (writer) writers.current.set(key, writer);
    else writers.current.delete(key);
  }, []);

  // --- Attention: exact notifications only when a user-submitted task genuinely finishes ------
  const [attention, setAttention] = useState<ReadonlySet<number>>(() => new Set());
  const latest = useRef({ state, view });
  latest.current = { state, view };
  const onAttention = useCallback((key: number, why: PaneAttention) => {
    const { state: now, view: shown } = latest.current;
    const session = now.sessions.find((s) => s.key === key);
    if (!session) return;
    const seen =
      document.hasFocus() && shown === 'terminals' && now.focused === key && isShown(now, key);
    if (seen) return;
    setAttention((current) => (current.has(key) ? current : new Set(current).add(key)));
    const label = kindMeta(session.kind).label;
    notifyUser(`pane:${key}`, {
      title: why.kind === 'signal' ? `${session.name} needs you` : `${session.name} finished`,
      body:
        why.kind === 'signal' && why.message
          ? why.message
          : session.kind === 'shell'
            ? 'The command finished.'
            : `${label} is waiting for you.`,
      target: { kind: 'pane', key },
    });
  }, []);

  useEffect(() => {
    const key = state.focused;
    if (!document.hasFocus() || view !== 'terminals' || key === undefined || !attention.has(key)) {
      return;
    }
    setAttention((current) => {
      const next = new Set(current);
      next.delete(key);
      return next;
    });
  }, [state.focused, view, attention]);

  useEffect(() => {
    const onFocus = () => {
      const { state: now, view: shown } = latest.current;
      const key = now.focused;
      if (shown !== 'terminals' || key === undefined) return;
      setAttention((current) => {
        if (!current.has(key)) return current;
        const next = new Set(current);
        next.delete(key);
        return next;
      });
    };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, []);

  const onLive = useCallback((key: number, live: boolean) => {
    setLiveKeys((current) => {
      if (current.has(key) === live) return current;
      const next = new Set(current);
      if (live) next.add(key);
      else next.delete(key);
      return next;
    });
  }, []);

  // --- Orchestrator ---------------------------------------------------------------------------
  const agentsQuery = useOrchestratorAgents();
  const availability = agentsQuery.data ?? null;
  const offered = orchestratorOffered(availability);
  useOrchestratorRuns(offered, resolvedProjectId);
  const runMap = useOrchestratorRunMap();
  const runs = useMemo(() => sortedRuns({ runs: runMap }), [runMap]);
  const start = useStartOrchestratorRun();
  const [chosenMode, setChosenMode] = useState<BarMode>();
  const mode: BarMode = offered ? (chosenMode ?? 'orchestrate') : 'broadcast';
  const [chosenAgents, setChosenAgents] = useState<OrchestratorAgent[]>();
  const selection = chosenAgents ?? availableAgents(availability);
  const [planner, setPlanner] = useState<OrchestratorAgent>();
  const [access, setAccess] = useState<OrchestratorAccess>(opening.access);
  const [workspaceMode, setWorkspaceMode] = useState<OrchestratorRequestedMode>(
    opening.workspaceMode,
  );
  const [runProjectId, setRunProjectId] = useState<string | undefined>(resolvedProjectId);
  const effectiveRunProjectId =
    runProjectId && projectById.has(runProjectId) ? runProjectId : resolvedProjectId;
  const effectiveRunProject = effectiveRunProjectId
    ? projectById.get(effectiveRunProjectId)
    : activeProject;

  useEffect(() => {
    if (!runProjectId || !projectById.has(runProjectId)) {
      setRunProjectId(resolvedProjectId);
    }
  }, [resolvedProjectId, runProjectId, projectById]);

  // Persist open sessions, split layout and orchestrator preferences across launches.
  useEffect(() => {
    const store = workspaceBridge();
    if (!store) return;
    const saved = savedWorkspace(state, {
      sidebar: sidebar === 'on',
      access,
      workspaceMode,
    });
    const timer = window.setTimeout(() => {
      store.save(saved).catch(() => undefined);
    }, SAVE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [state, sidebar, access, workspaceMode]);

  const [runId, setRunId] = useState<string>();
  const [startError, setStartError] = useState<string>();
  const shownRun = runs.find((r) => r.id === runId) ?? runs[0];
  const busyRun = runs.find(isActiveRun);
  const installedLeads = availableAgents(availability);
  const lead =
    planner ??
    (installedLeads.includes(preferences.defaultAgent as OrchestratorAgent)
      ? (preferences.defaultAgent as OrchestratorAgent)
      : installedLeads[0]);

  // Notify when an orchestrator run finishes while looking elsewhere.
  const runStatus = useRef(new Map<string, boolean>());
  const shownRunId = shownRun?.id;
  useEffect(() => {
    for (const run of runs) {
      const wasActive = runStatus.current.get(run.id);
      const nowActive = isActiveRun(run);
      runStatus.current.set(run.id, nowActive);
      if (wasActive !== true || nowActive) continue;
      const watching = document.hasFocus() && view === 'run' && shownRunId === run.id;
      if (watching) continue;
      const outcome =
        run.status === 'done' ? 'finished' : run.status === 'failed' ? 'failed' : 'was cancelled';
      notifyUser(`run:${run.id}`, {
        title: `Orchestrator run ${outcome}`,
        body: run.objective.length > 160 ? `${run.objective.slice(0, 159)}…` : run.objective,
        target: { kind: 'run', id: run.id },
      });
    }
  }, [runs, view, shownRunId]);

  useEffect(
    () =>
      onNotificationClick((target) => {
        if (target.kind === 'pane') {
          const session = latest.current.state.sessions.find((s) => s.key === target.key);
          if (session?.projectId) {
            setActiveProjectId(session.projectId);
            void projectsBridge()?.select(session.projectId);
          }
          setView('terminals');
          dispatch({ type: 'focus', key: target.key });
        } else if (target.kind === 'run') {
          setRunId(target.id);
          setView('run');
        }
      }),
    [],
  );

  const runTargetGitReady =
    Boolean(effectiveRunProject?.isGit) &&
    (effectiveRunProjectId === resolvedProjectId ? gitChangesReady : true);

  const orchestrate = () => {
    // Non-git folders always run in direct/auto mode so the user never sees git errors.
    const requestedMode: OrchestratorRequestedMode = runTargetGitReady ? workspaceMode : 'auto';
    const input = startRequest(message, selection, availability, lead, access, requestedMode);
    if (!input || start.isPending) return;
    setStartError(undefined);
    start.mutate(
      { ...input, ...(effectiveRunProjectId ? { projectId: effectiveRunProjectId } : {}) },
      {
        onSuccess: (run) => {
          setMessage('');
          setRunId(run.id);
          setView('run');
        },
        onError: (error) => setStartError(errorMessage(error)),
      },
    );
  };

  // --- Sending to panes -----------------------------------------------------------------------
  const [target, setTarget] = useState<Target>('agents');
  const agentSessions = state.sessions.filter((s) => s.kind !== 'shell');
  const focusedSession = state.sessions.find((s) => s.key === state.focused);
  const recipients =
    target === 'focused' && focusedSession
      ? [focusedSession]
      : agentSessions.length > 0
        ? agentSessions
        : state.sessions;
  const broadcast = () => {
    const text = message.trim();
    if (!text || recipients.length === 0) return;
    for (const session of recipients) {
      const write = writers.current.get(session.key);
      if (!write) continue;
      write(text);
      setTimeout(() => write('\r'), 60);
    }
    setMessage('');
  };
  const send = () => (mode === 'orchestrate' ? orchestrate() : broadcast());

  // --- Keyboard shortcuts ---------------------------------------------------------------------
  const shortcut = useRef<(event: KeyboardEvent) => void>(() => {});
  shortcut.current = (event) => {
    if (settingsOpen) return;
    const action = workspaceAction(event);
    if (!action) return;
    if (action === 'sidebar') {
      event.preventDefault();
      setSidebar(sidebar === 'on' ? 'off' : 'on');
      return;
    }
    if (action === 'new-agent') {
      event.preventDefault();
      add(preferences.defaultAgent, resolvedProjectId);
      return;
    }
    const key = state.focused;
    if (view !== 'terminals' || key === undefined) return;
    event.preventDefault();
    if (action === 'split-right') split(key, 'right');
    else if (action === 'split-down') split(key, 'down');
    else if (action === 'minimize') dispatch({ type: 'minimize', key });
    else if (action === 'zoom') dispatch({ type: 'zoom', key });
    else dispatch({ type: 'close', key });
  };
  useEffect(() => {
    if (!active) return;
    const onKeyDown = (event: KeyboardEvent) => shortcut.current(event);
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [active]);

  // --- Rendering ------------------------------------------------------------------------------
  const rects = useMemo(() => paneRects(state.layout), [state.layout]);
  const lines = useMemo(() => dividers(state.layout), [state.layout]);
  const terminals = view === 'terminals';
  const shownCount =
    state.zoomed !== undefined ? 1 : state.sessions.filter((s) => !s.minimized).length;
  const sidebarSessions: SidebarSession[] = state.sessions.map((s) => ({
    key: s.key,
    kind: s.kind,
    name: s.name,
    projectId: s.projectId,
    minimized: s.minimized,
    live: liveKeys.has(s.key),
    attention: attention.has(s.key),
    branch: s.workspace
      ? shortBranch(workspaceById.get(s.workspace)?.branch ?? 'isolated')
      : undefined,
  }));
  const changesCount = changedFileCount(workspaces);
  const rows = Math.min(6, Math.max(1, message.split('\n').length));
  const multiFolder = projects.length > 1;

  return (
    <div id="terminal-workspace" className="flex h-full bg-[var(--ws-frame)]">
      {sidebar === 'on' && (
        <SessionSidebar
          projects={projects}
          activeProjectId={resolvedProjectId}
          onAddProject={projectsBridge() ? () => void handleAddProject() : undefined}
          onSelectProject={handleSelectProject}
          onRemoveProject={(id) => void handleRemoveProject(id)}
          sessions={sidebarSessions}
          focused={state.focused}
          showingRun={!terminals}
          onSelectSession={select}
          onRenameSession={(key, name) => dispatch({ type: 'rename', key, name })}
          onToggleMinimize={(key) => {
            const session = state.sessions.find((s) => s.key === key);
            if (session?.minimized) select(key);
            else dispatch({ type: 'minimize', key });
          }}
          onCloseSession={(key) => dispatch({ type: 'close', key })}
          onAdd={add}
          isolateOffered={gitChangesReady}
          isolate={isolate}
          onIsolate={setIsolate}
          creating={createWorkspace.isPending}
          addError={addError}
          runsOffered={offered}
          runs={runs}
          runId={shownRun?.id}
          onSelectRun={(id) => {
            setRunId(id);
            setView('run');
          }}
          onNewRun={(projectId) => {
            if (projectId) setRunProjectId(projectId);
            setChosenMode('orchestrate');
            setComposerOpen(true);
            setView('run');
            setTimeout(() => composer.current?.focus(), 20);
          }}
          changesOffered={
            Boolean(activeProject?.isGit) && (gitChangesReady || changesQuery.isError)
          }
          changesCount={changesCount}
          onShowChanges={() => (changesOpen ? setChangesOpen(false) : showChanges())}
          onOpenSettings={() => setSettingsOpen(true)}
          onCollapse={() => setSidebar('off')}
          installed={installed}
          defaultAgent={preferences.defaultAgent}
          yolo={preferences.yolo}
        />
      )}

      <div className="flex min-w-0 flex-1 flex-col bg-[var(--ws-canvas)]">
        <header className="flex h-11 shrink-0 items-center gap-2 border-b border-[var(--ws-border)] bg-[var(--ws-frame)] px-3 font-sans text-[12px]">
          {sidebar === 'off' && (
            <button
              type="button"
              aria-label="Show the sidebar"
              title="Show the sidebar (Ctrl+Shift+B)"
              onClick={() => setSidebar('on')}
              className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
            >
              <PanelLeftOpen aria-hidden className="size-3.5" />
            </button>
          )}
          <fieldset className="flex items-center rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] p-0.5">
            <legend className="sr-only">View</legend>
            <button
              type="button"
              aria-pressed={terminals}
              onClick={() => setView('terminals')}
              className={cn(
                'flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                terminals
                  ? 'bg-[var(--ws-elevated)] text-zinc-100'
                  : 'text-zinc-500 hover:text-zinc-200',
              )}
            >
              <TerminalSquare aria-hidden className="size-3.5" />
              Terminals
              <span className="font-mono text-[10px] tabular-nums text-zinc-500">
                {state.sessions.length}
              </span>
            </button>
            {offered && (
              <button
                type="button"
                aria-pressed={view === 'run'}
                onClick={() => setView('run')}
                title="Orchestrate multiple agents on one objective"
                className={cn(
                  'flex h-7 items-center gap-1.5 rounded-md px-2.5 text-[12px] font-medium transition-colors',
                  view === 'run'
                    ? 'bg-[var(--ws-elevated)] text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-200',
                )}
              >
                <Sparkles aria-hidden className="size-3.5" />
                Orchestrator
                {busyRun && (
                  <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-white" />
                )}
              </button>
            )}
          </fieldset>

          {terminals && state.zoomed !== undefined && (
            <button
              type="button"
              onClick={() =>
                state.zoomed !== undefined && dispatch({ type: 'zoom', key: state.zoomed })
              }
              className="rounded-md border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-[var(--ws-elevated)]"
            >
              Zoomed · show all {state.sessions.filter((s) => !s.minimized).length}
            </button>
          )}
          {!terminals && busyRun && shownRun && busyRun.id !== shownRun.id && (
            <button
              type="button"
              onClick={() => setRunId(busyRun.id)}
              className="rounded-md border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-2.5 py-1 text-[11px] font-medium text-zinc-200 hover:bg-[var(--ws-elevated)]"
            >
              Another run is active · view it
            </button>
          )}

          <span className="ml-auto flex items-center gap-1 text-zinc-400">
            {terminals && state.zoomed === undefined && shownCount > 1 && (
              <button
                type="button"
                aria-label="Even out the panes"
                title="Even out the panes"
                onClick={() => dispatch({ type: 'balance' })}
                className="rounded-md p-1.5 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
              >
                <Columns3 aria-hidden className="size-3.5" />
              </button>
            )}
            {Boolean(activeProject?.isGit) && (gitChangesReady || changesQuery.isError) && (
              <button
                type="button"
                aria-label={changesOpen ? 'Hide changes' : 'Review changes'}
                aria-expanded={changesOpen}
                aria-controls="changes-panel"
                title="Review git changes, commit, push and open a pull request"
                onClick={() => (changesOpen ? setChangesOpen(false) : showChanges())}
                className={cn(
                  'flex h-7 items-center gap-1.5 rounded-md px-2 text-[11px] transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100',
                  changesOpen && 'bg-[var(--ws-elevated)] text-zinc-100',
                )}
              >
                <GitCompareArrows aria-hidden className="size-3.5" />
                {changesCount > 0 && <span className="font-mono tabular-nums">{changesCount}</span>}
              </button>
            )}
            <button
              type="button"
              aria-label={composerOpen ? 'Collapse command bar' : 'Show command bar'}
              title={composerOpen ? 'Hide bottom composer' : 'Show orchestrator & prompt bar'}
              onClick={() => setComposerOpen((v) => !v)}
              className="rounded-md p-1.5 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
            >
              {composerOpen ? (
                <ChevronDown aria-hidden className="size-3.5" />
              ) : (
                <ChevronUp aria-hidden className="size-3.5" />
              )}
            </button>
          </span>
        </header>

        <div className="flex min-h-0 flex-1">
          <div className="relative min-h-0 min-w-0 flex-1">
            {/* The terminals stay mounted behind the orchestrator view: hiding must not kill them. */}
            <div
              ref={area}
              className={cn('absolute inset-1.5', !terminals && 'invisible')}
              aria-hidden={!terminals}
            >
              {state.sessions.map((session) => {
                const shown = isShown(state, session.key);
                const rect =
                  state.zoomed === session.key
                    ? { left: 0, top: 0, width: 1, height: 1 }
                    : rects.get(session.key);
                const paneFolder =
                  multiFolder && session.projectId
                    ? projectById.get(session.projectId)?.name
                    : multiFolder
                      ? activeProject?.name
                      : undefined;
                return (
                  <div
                    key={session.key}
                    className={cn('absolute p-1', (!shown || !rect) && 'hidden')}
                    style={
                      rect
                        ? {
                            left: `${rect.left * 100}%`,
                            top: `${rect.top * 100}%`,
                            width: `${rect.width * 100}%`,
                            height: `${rect.height * 100}%`,
                          }
                        : undefined
                    }
                  >
                    <Pane
                      session={session}
                      bridge={bridge}
                      visible={active && terminals && shown}
                      focused={session.key === state.focused}
                      zoomed={state.zoomed === session.key}
                      folderName={paneFolder}
                      workspace={
                        session.workspace ? workspaceById.get(session.workspace) : undefined
                      }
                      onFocus={() => dispatch({ type: 'focus', key: session.key })}
                      onClose={() => dispatch({ type: 'close', key: session.key })}
                      onRename={(name) => dispatch({ type: 'rename', key: session.key, name })}
                      onSplit={(direction) => split(session.key, direction)}
                      onMinimize={() => dispatch({ type: 'minimize', key: session.key })}
                      onZoom={() => dispatch({ type: 'zoom', key: session.key })}
                      onWriter={onWriter}
                      onLive={onLive}
                      onAttention={onAttention}
                      onShowChanges={() => {
                        if (session.projectId && session.projectId !== resolvedProjectId) {
                          handleSelectProject(session.projectId);
                        }
                        showChanges(session.workspace);
                      }}
                    />
                  </div>
                );
              })}
              {state.zoomed === undefined &&
                lines.map((divider) => (
                  <DividerHandle
                    key={`${divider.path.join('.')}:${divider.index}`}
                    divider={divider}
                    layout={state.layout}
                    area={area}
                    onResize={(layout) => dispatch({ type: 'layout', layout })}
                    onReset={() => dispatch({ type: 'balance' })}
                  />
                ))}
              {shownCount === 0 && (
                <EmptyTerminals
                  minimized={state.sessions.length}
                  installed={installed}
                  onAdd={(kind) => add(kind, resolvedProjectId)}
                  onRestoreAll={() => {
                    for (const session of state.sessions) {
                      dispatch({ type: 'restore', key: session.key });
                    }
                  }}
                />
              )}
            </div>

            {view === 'run' && (
              <div className="absolute inset-0">
                {shownRun ? (
                  <RunThread
                    key={shownRun.id}
                    run={shownRun}
                    folderName={
                      shownRun.projectId
                        ? projectById.get(shownRun.projectId)?.name
                        : activeProject?.name
                    }
                    onOpenTerminals={() => setView('terminals')}
                    onOpenAgentTerminal={(agent, projectId) =>
                      add(agent, projectId ?? resolvedProjectId)
                    }
                  />
                ) : (
                  <EmptyOrchestrator />
                )}
              </div>
            )}
          </div>
          {changesOpen &&
            Boolean(activeProject?.isGit) &&
            (gitChangesReady || changesQuery.isError) && (
              <ChangesPanel
                workspaces={workspaces}
                error={changesQuery.isError ? errorMessage(changesQuery.error) : undefined}
                selectedId={changesId}
                onSelect={setChangesId}
                onClose={() => setChangesOpen(false)}
                agents={availableAgents(availability)}
                projectId={resolvedProjectId}
              />
            )}
        </div>

        {composerOpen && (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              send();
            }}
            className="shrink-0 border-t border-[var(--ws-border)] bg-[var(--ws-frame)] p-2.5"
          >
            <div className="mx-auto max-w-[1440px] rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] transition-colors focus-within:border-zinc-500">
              <div className="flex items-start gap-2.5 px-3.5 pt-2.5">
                <span aria-hidden className="pt-0.5 font-mono text-xs text-zinc-500">
                  ›
                </span>
                <textarea
                  ref={composer}
                  rows={rows}
                  aria-label={
                    mode === 'orchestrate'
                      ? 'Objective for the orchestrator'
                      : 'Message for the agent panes'
                  }
                  aria-describedby={startError ? 'composer-error' : undefined}
                  value={message}
                  onChange={(event) => {
                    setMessage(event.target.value);
                    setStartError(undefined);
                  }}
                  onKeyDown={(event) => {
                    if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing)
                      return;
                    event.preventDefault();
                    send();
                  }}
                  placeholder={
                    mode === 'orchestrate'
                      ? start.isPending
                        ? 'Starting run…'
                        : 'Describe what you want to build — DaveCode picks the right agents and runs directly in your folder.'
                      : recipients.length === 0
                        ? 'Open a session first'
                        : target === 'focused' && focusedSession
                          ? `Send to ${focusedSession.name}`
                          : agentSessions.length > 1
                            ? `Send to all ${agentSessions.length} agents`
                            : `Send to ${recipients[0]?.name ?? 'the pane'}`
                  }
                  className="min-w-0 flex-1 resize-none bg-transparent font-sans text-[13px] leading-relaxed text-zinc-100 outline-none placeholder:text-zinc-500"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2 px-2.5 py-2">
                {offered && <ModeSwitch mode={mode} onChange={setChosenMode} />}
                {mode === 'orchestrate' && multiFolder && (
                  <label className="flex h-6 items-center gap-1 rounded-md border border-[var(--ws-border)] bg-[var(--ws-frame)] px-2 text-[11px] text-zinc-300">
                    <Folder aria-hidden className="size-3 text-zinc-500" />
                    <select
                      aria-label="Target folder"
                      value={effectiveRunProjectId ?? ''}
                      onChange={(event) => setRunProjectId(event.target.value)}
                      className="bg-transparent text-[11px] text-zinc-200 outline-none"
                    >
                      {projects.map((p) => (
                        <option key={p.id} value={p.id} className="bg-zinc-900">
                          {p.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {mode === 'orchestrate' && availability && (
                  <>
                    <AgentRoutingMenu
                      agents={availability}
                      selection={selection}
                      planner={planner}
                      onToggle={(agent) => setChosenAgents(toggleAgent(selection, agent))}
                      onSelectAll={() => setChosenAgents(undefined)}
                      onPlannerChange={setPlanner}
                    />
                    <WorkspaceModePill
                      gitReady={runTargetGitReady}
                      mode={workspaceMode}
                      onChange={setWorkspaceMode}
                    />
                    <AccessToggle access={access} onChange={setAccess} />
                  </>
                )}
                {mode === 'broadcast' && (
                  <label className="flex items-center gap-1.5 text-[11px] text-zinc-400">
                    to
                    <select
                      aria-label="Who receives the message"
                      value={target}
                      onChange={(event) => setTarget(event.target.value as Target)}
                      className="h-6 max-w-48 rounded-md border border-[var(--ws-border)] bg-[var(--ws-frame)] px-1.5 text-[11px] text-zinc-200 outline-none"
                    >
                      <option value="agents">
                        {agentSessions.length > 0
                          ? `all agents (${agentSessions.length})`
                          : `every pane (${state.sessions.length})`}
                      </option>
                      {focusedSession && <option value="focused">{focusedSession.name}</option>}
                    </select>
                  </label>
                )}
                {startError && (
                  <p
                    id="composer-error"
                    role="alert"
                    title={startError}
                    className="min-w-0 flex-1 truncate text-[11px] text-red-400"
                  >
                    {startError}
                  </p>
                )}
                <button
                  type="submit"
                  disabled={
                    !message.trim() ||
                    start.isPending ||
                    (mode === 'orchestrate' && selection.length === 0) ||
                    (mode === 'broadcast' && recipients.length === 0)
                  }
                  aria-label={mode === 'orchestrate' ? 'Start the run' : 'Send'}
                  title="Enter to send, Shift+Enter for a new line"
                  className="ml-auto flex h-7 items-center gap-1.5 rounded-md bg-zinc-100 px-3 text-[11.5px] font-medium text-black transition-colors hover:bg-white disabled:bg-[var(--ws-elevated)] disabled:text-zinc-500"
                >
                  <SendHorizontal aria-hidden className="size-3" />
                  {mode === 'orchestrate' ? 'Run' : 'Send'}
                </button>
              </div>
            </div>
          </form>
        )}
      </div>

      {settingsOpen && <SettingsModal onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}

function EmptyTerminals({
  minimized,
  installed,
  onAdd,
  onRestoreAll,
}: {
  minimized: number;
  installed: Map<string, boolean> | undefined;
  onAdd: (kind: PaneKind) => void;
  onRestoreAll: () => void;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 font-sans text-xs text-zinc-400">
      <p className="text-sm text-zinc-300">
        {minimized > 0
          ? `${minimized === 1 ? '1 session is' : `${minimized} sessions are`} minimized and still running.`
          : 'Open an agent or terminal to get started.'}
      </p>
      {minimized > 0 && (
        <button
          type="button"
          onClick={onRestoreAll}
          className="rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] px-3.5 py-1.5 text-xs font-medium text-zinc-100 transition-colors hover:bg-[var(--ws-elevated)]"
        >
          Restore {minimized === 1 ? 'session' : 'all sessions'}
        </button>
      )}
      <div className="flex flex-wrap justify-center gap-1.5">
        {KINDS.filter(
          (k) => k.kind === 'shell' || installed === undefined || installed.get(k.kind),
        ).map(({ kind, label, accent }) => (
          <button
            key={kind}
            type="button"
            onClick={() => onAdd(kind)}
            className="flex h-8 items-center gap-2 rounded-lg border border-[var(--ws-border)] bg-[var(--ws-surface)] px-3 text-xs font-medium text-zinc-200 transition-colors hover:border-[var(--ws-border-strong)] hover:bg-[var(--ws-elevated)]"
          >
            <Plus aria-hidden className="size-3.5" style={{ color: accent }} />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function EmptyOrchestrator() {
  return (
    <div className="flex h-full items-center justify-center bg-[var(--ws-canvas)] p-6 font-sans text-xs text-zinc-400">
      <div className="max-w-md space-y-3 leading-relaxed">
        <p className="text-base font-medium tracking-tight text-zinc-100">
          One objective. DaveCode picks the right agents.
        </p>
        <p>
          Describe what you want to create below. DaveCode decides whether one agent or a team of
          Claude Code, Codex, and Antigravity fits best, and streams every step live.
        </p>
        <p className="text-zinc-500">
          Works in any folder — no git setup needed. When a folder uses Git, switch between Local
          and isolated Worktree right from the bar below.
        </p>
      </div>
    </div>
  );
}

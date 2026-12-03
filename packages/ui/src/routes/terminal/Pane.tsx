import '@xterm/xterm/css/xterm.css';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import { Columns2, Folder, GitBranch, Maximize2, Minimize2, Minus, Rows2, X } from 'lucide-react';
import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useEffect,
  useRef,
  useState,
} from 'react';
import { ActivityTracker, SignalScanner } from '../../lib/attention';
import { lineCounts, shortBranch } from '../../lib/changes';
import { cn } from '../../lib/cn';
import type { PaneKind, TerminalBridge } from '../../lib/desktop';
import type { SplitDirection } from '../../lib/layout';
import { getPreferences, useColorMode, usePreferences } from '../../lib/preferences';
import { isWorkspaceShortcut } from '../../lib/sessions';
import { terminalTheme } from '../../lib/terminal-themes';
import type { ChangesWorkspace } from '../../lib/types';
import { kindMeta } from './kinds';

export interface PaneSession {
  key: number;
  kind: PaneKind;
  name: string;
  /** Open folder id this pane runs in (multi-folder workspace). */
  projectId?: string;
  /** Isolated workspace (own worktree and branch) the pane runs in. */
  workspace?: string;
}

function isCopy(e: KeyboardEvent, selection: boolean): boolean {
  if (e.key.toLowerCase() !== 'c' || !(e.ctrlKey || e.metaKey)) return false;
  return e.shiftKey || selection;
}

function isPaste(e: KeyboardEvent): boolean {
  return e.key.toLowerCase() === 'v' && (e.ctrlKey || e.metaKey);
}

/** Why a pane wants the person: its work went quiet, or the terminal asked for them. */
export type PaneAttention = { kind: 'settled' } | { kind: 'signal'; message?: string | undefined };

/** How often a pane checks whether its work went quiet. */
const SETTLE_CHECK_MS = 1000;

function useTerminalColors() {
  const mode = useColorMode();
  const preferences = usePreferences();
  return terminalTheme(preferences.terminalTheme[mode], mode).colors;
}

/** The pane's name; double-click (or F2 on it) turns it into a field. */
export function EditableName({
  name,
  label,
  onRename,
  className,
}: {
  name: string;
  /** What the field is called for assistive technology. */
  label: string;
  onRename: (name: string) => void;
  className?: string;
}) {
  const [draft, setDraft] = useState<string>();
  const input = useRef<HTMLInputElement>(null);
  const editing = draft !== undefined;
  // Selects the name once, when the field appears; not on every keystroke.
  useEffect(() => {
    if (editing) input.current?.select();
  }, [editing]);

  if (draft === undefined) {
    return (
      <button
        type="button"
        title="Double-click to rename"
        onDoubleClick={() => setDraft(name)}
        onKeyDown={(event) => {
          if (event.key === 'F2') setDraft(name);
        }}
        className={cn('min-w-0 truncate text-left outline-none focus-visible:underline', className)}
      >
        {name}
      </button>
    );
  }
  const commit = () => {
    onRename(draft);
    setDraft(undefined);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === 'Enter') commit();
    if (event.key === 'Escape') setDraft(undefined);
  };
  return (
    <input
      ref={input}
      aria-label={label}
      value={draft}
      maxLength={40}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      onMouseDown={(event) => event.stopPropagation()}
      className={cn(
        'h-5 min-w-0 flex-1 rounded-sm border border-[var(--ws-border-strong)] bg-[var(--ws-frame)] px-1 text-zinc-100 outline-none',
        className,
      )}
    />
  );
}

function HeaderButton({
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
      onClick={onClick}
      // Keeps the click from first moving focus (and the terminal cursor) to this pane.
      onMouseDown={(event) => event.stopPropagation()}
      className="rounded p-1 text-zinc-500 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
    >
      {children}
    </button>
  );
}

export function Pane({
  session,
  bridge,
  visible,
  focused,
  zoomed,
  folderName,
  workspace,
  onFocus,
  onClose,
  onRename,
  onSplit,
  onMinimize,
  onZoom,
  onWriter,
  onLive,
  onAttention,
  onShowChanges,
}: {
  session: PaneSession;
  bridge: TerminalBridge;
  /** Shown on screen right now (not minimized, not behind a zoomed pane or another view). */
  visible: boolean;
  focused: boolean;
  zoomed: boolean;
  /** Folder badge shown when working across multiple folders simultaneously. */
  folderName?: string | undefined;
  /** Live state of the pane's isolated workspace, once known. */
  workspace: ChangesWorkspace | undefined;
  onFocus: () => void;
  onClose: () => void;
  onRename: (name: string) => void;
  onSplit: (direction: SplitDirection) => void;
  onMinimize: () => void;
  onZoom: () => void;
  onWriter: (key: number, writer: ((data: string) => void) | undefined) => void;
  onLive: (key: number, live: boolean) => void;
  onAttention: (key: number, attention: PaneAttention) => void;
  onShowChanges: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const terminal = useRef<Terminal | undefined>(undefined);
  const refit = useRef<() => void>(() => {});
  const activityRef = useRef<ActivityTracker | undefined>(undefined);
  const [live, setLive] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [menu, setMenu] = useState<{ x: number; y: number }>();
  const meta = kindMeta(session.kind);
  const colors = useTerminalColors();
  const initialColors = useRef(colors);

  // Auto-reset the close confirmation pill after 3.5s if not confirmed.
  useEffect(() => {
    if (!confirmClose) return;
    const timer = window.setTimeout(() => setConfirmClose(false), 3500);
    return () => window.clearTimeout(timer);
  }, [confirmClose]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: one terminal per pane for its lifetime
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    const term = new Terminal({
      allowProposedApi: false,
      cursorBlink: true,
      fontFamily: "'Geist Mono Variable', Consolas, 'Courier New', monospace",
      fontSize: 13,
      lineHeight: 1.25,
      scrollback: 10_000,
      theme: initialColors.current,
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    term.open(element);
    terminal.current = term;
    term.attachCustomKeyEventHandler((event) => {
      // Workspace shortcuts (split, minimize…) belong to the window, not to the shell.
      if (isWorkspaceShortcut(event)) return false;
      if (event.type !== 'keydown') return true;
      if (isCopy(event, term.hasSelection())) {
        event.preventDefault();
        void bridge.copy(term.getSelection());
        term.clearSelection();
        return false;
      }
      // Returning false lets the browser fire the paste event that xterm listens for.
      return !isPaste(event);
    });

    let id: string | undefined;
    let disposed = false;
    let starting = true;
    const alive = (value: boolean) => {
      setLive(value);
      onLive(session.key, value);
    };

    const activity = new ActivityTracker();
    activityRef.current = activity;
    const scanner = new SignalScanner();

    const received = (data: string) => {
      term.write(data);
      const now = Date.now();
      activity.output(data, now);
      for (const signal of scanner.scan(data)) {
        onAttention(session.key, { kind: 'signal', message: signal.message });
      }
    };
    const settleTimer = window.setInterval(() => {
      if (activity.settled(Date.now())) onAttention(session.key, { kind: 'settled' });
    }, SETTLE_CHECK_MS);

    // Output can arrive before `open` resolves, so nothing is matched to this pane yet.
    const early: [string, string][] = [];
    const offData = bridge.onData((from, data) => {
      if (starting) early.push([from, data]);
      else if (from === id) received(data);
    });
    const offExit = bridge.onExit((from, code) => {
      if (from !== id) return;
      id = undefined;
      alive(false);
      onWriter(session.key, undefined);
      term.write(`\r\n\x1b[90m[process exited with code ${code}]\x1b[0m\r\n`);
    });
    const typed = term.onData((data) => {
      if (data.includes('\r') || data.includes('\n')) activity.submit(Date.now());
      if (id !== undefined) void bridge.write({ id, data });
    });

    let frame = 0;
    refit.current = () => {
      if (element.clientWidth === 0 || element.clientHeight === 0) return;
      fit.fit();
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        if (disposed || element.clientWidth === 0 || element.clientHeight === 0) return;
        fit.fit();
        if (id !== undefined) {
          activity.resize(Date.now());
          void bridge.resize({ id, cols: term.cols, rows: term.rows });
        }
      });
    };
    const observer = new ResizeObserver(() => refit.current());
    observer.observe(element);
    refit.current();

    bridge
      .open({
        kind: session.kind,
        cols: term.cols,
        rows: term.rows,
        ...(session.projectId ? { projectId: session.projectId } : {}),
        ...(session.workspace ? { workspace: session.workspace } : {}),
      })
      .then((opened) => {
        if (disposed) {
          void bridge.close(opened);
          return;
        }
        id = opened;
        starting = false;
        for (const [from, data] of early) if (from === opened) received(data);
        early.length = 0;
        alive(true);
        onWriter(session.key, (data) => {
          if (data.includes('\r') || data.includes('\n')) activity.submit(Date.now());
          void bridge.write({ id: opened, data });
        });
        term.focus();
      })
      .catch(() => {
        starting = false;
        early.length = 0;
        term.write('\x1b[31mCould not start this terminal.\x1b[0m\r\n');
      });

    return () => {
      disposed = true;
      window.clearInterval(settleTimer);
      cancelAnimationFrame(frame);
      observer.disconnect();
      offData();
      offExit();
      typed.dispose();
      onWriter(session.key, undefined);
      if (id !== undefined) void bridge.close(id);
      term.dispose();
    };
  }, []);

  // A new theme or color mode repaints the terminal in place.
  useEffect(() => {
    if (terminal.current) terminal.current.options.theme = colors;
  }, [colors]);

  const copySelection = () => {
    const term = terminal.current;
    if (!term?.hasSelection()) return false;
    void bridge.copy(term.getSelection());
    term.clearSelection();
    return true;
  };
  const paste = async () => {
    const text = (await bridge.readClipboard?.()) ?? '';
    if (text) {
      if (text.includes('\r') || text.includes('\n')) activityRef.current?.submit(Date.now());
      terminal.current?.paste(text);
    }
    terminal.current?.focus();
  };
  const onContextMenu = (event: React.MouseEvent) => {
    event.preventDefault();
    if (getPreferences().rightClick === 'paste' && !event.ctrlKey) {
      if (!copySelection()) void paste();
      return;
    }
    const bounds = event.currentTarget.getBoundingClientRect();
    setMenu({ x: event.clientX - bounds.left, y: event.clientY - bounds.top });
  };

  // A hidden pane has no size; fit again when it comes back.
  useEffect(() => {
    if (visible) refit.current();
    if (visible && focused) terminal.current?.focus();
  }, [visible, focused]);

  const requestClose = () => {
    // Protect live agent sessions from accidental single-click close misclicks.
    if (live && session.kind !== 'shell' && !confirmClose) {
      setConfirmClose(true);
      return;
    }
    setConfirmClose(false);
    onClose();
  };

  return (
    <section
      data-pane-live={live}
      data-pane-key={session.key}
      aria-label={session.name}
      onMouseDown={onFocus}
      className={cn(
        'flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-lg border bg-[var(--ws-surface)] transition-colors',
        focused ? 'border-[var(--ws-border-strong)]' : 'border-[var(--ws-border)]',
      )}
    >
      <header className="flex h-8 shrink-0 items-center gap-2 border-b border-[var(--ws-border)] bg-[var(--ws-surface)] px-2.5 font-sans text-[12px] text-zinc-400">
        <span
          aria-hidden
          className="size-2 shrink-0 rounded-full"
          style={{ background: live ? meta.accent : '#52525b' }}
        />
        <EditableName
          name={session.name}
          label={`Name of the ${meta.label} pane`}
          onRename={onRename}
          className="max-w-[40%] font-medium text-zinc-200"
        />
        {folderName && (
          <span
            title={`Folder: ${folderName}`}
            className="flex min-w-0 max-w-[30%] shrink items-center gap-1 rounded bg-[var(--ws-elevated)] px-1.5 py-0.5 font-mono text-[10px] text-zinc-400"
          >
            <Folder aria-hidden className="size-2.5 shrink-0 text-zinc-500" />
            <span className="truncate">{folderName}</span>
          </span>
        )}
        {session.workspace && (
          <button
            type="button"
            onClick={onShowChanges}
            title={
              workspace?.branch
                ? `Isolated on ${workspace.branch}: review its changes`
                : 'Isolated workspace'
            }
            className="flex min-w-0 items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] text-zinc-400 hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
          >
            <GitBranch aria-hidden className="size-3 shrink-0" />
            <span className="truncate">
              {workspace ? shortBranch(workspace.branch) : 'isolated'}
            </span>
            {workspace && workspace.files.length > 0 && (
              <span className="shrink-0 tabular-nums text-zinc-300">{lineCounts(workspace)}</span>
            )}
          </button>
        )}
        {!live && <span className="shrink-0 font-mono text-[10px] text-zinc-500">exited</span>}
        {/* The empty part of the bar zooms on double-click, like a window's title bar. */}
        <button
          type="button"
          tabIndex={-1}
          aria-hidden
          onDoubleClick={onZoom}
          className="h-full min-w-2 flex-1 cursor-default"
        />
        <span className="flex shrink-0 items-center gap-0.5">
          {!zoomed && (
            <>
              <HeaderButton label="Split right (Ctrl+Shift+D)" onClick={() => onSplit('right')}>
                <Columns2 aria-hidden className="size-3.5" />
              </HeaderButton>
              <HeaderButton label="Split down (Ctrl+Shift+E)" onClick={() => onSplit('down')}>
                <Rows2 aria-hidden className="size-3.5" />
              </HeaderButton>
            </>
          )}
          <HeaderButton
            label="Minimize: keeps running in the sidebar (Ctrl+Shift+M)"
            onClick={onMinimize}
          >
            <Minus aria-hidden className="size-3.5" />
          </HeaderButton>
          <HeaderButton
            label={zoomed ? 'Restore size (Ctrl+Shift+Enter)' : 'Maximize (Ctrl+Shift+Enter)'}
            onClick={onZoom}
          >
            {zoomed ? (
              <Minimize2 aria-hidden className="size-3.5" />
            ) : (
              <Maximize2 aria-hidden className="size-3.5" />
            )}
          </HeaderButton>
          {confirmClose ? (
            <button
              type="button"
              onMouseDown={(event) => event.stopPropagation()}
              onClick={requestClose}
              onBlur={() => setConfirmClose(false)}
              className="rounded bg-red-500/20 px-1.5 py-0.5 text-[10px] font-medium text-red-400 hover:bg-red-500/30"
            >
              Close?
            </button>
          ) : (
            <HeaderButton label={`Close ${session.name} (Ctrl+Shift+W)`} onClick={requestClose}>
              <X aria-hidden className="size-3.5" />
            </HeaderButton>
          )}
        </span>
      </header>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the terminal inside takes the keyboard */}
      <div
        className="relative min-h-0 flex-1"
        style={{ background: colors.background }}
        onContextMenu={onContextMenu}
      >
        <div ref={host} className="h-full overflow-hidden p-2" />
        {menu && (
          <TerminalMenu
            at={menu}
            canCopy={Boolean(terminal.current?.hasSelection())}
            onClose={() => {
              setMenu(undefined);
              terminal.current?.focus();
            }}
            onCopy={copySelection}
            onPaste={() => void paste()}
            onSelectAll={() => terminal.current?.selectAll()}
            onClear={() => terminal.current?.clear()}
          />
        )}
      </div>
    </section>
  );
}

/** The right-click menu of a terminal pane. */
function TerminalMenu({
  at,
  canCopy,
  onClose,
  onCopy,
  onPaste,
  onSelectAll,
  onClear,
}: {
  at: { x: number; y: number };
  canCopy: boolean;
  onClose: () => void;
  onCopy: () => void;
  onPaste: () => void;
  onSelectAll: () => void;
  onClear: () => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    box.current?.querySelector<HTMLButtonElement>('button:not([disabled])')?.focus();
    const away = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) onClose();
    };
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', away);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('mousedown', away);
      window.removeEventListener('keydown', key);
    };
  }, [onClose]);
  const item = (label: string, run: () => void, disabled = false) => (
    <button
      type="button"
      role="menuitem"
      disabled={disabled}
      onClick={() => {
        run();
        onClose();
      }}
      className="flex h-7 w-full items-center rounded px-2.5 text-left text-[12px] hover:bg-[var(--ws-elevated)] disabled:text-zinc-600 disabled:hover:bg-transparent"
    >
      {label}
    </button>
  );
  return (
    <div
      ref={box}
      role="menu"
      aria-label="Terminal"
      className="absolute z-20 w-40 rounded-lg border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] p-1 font-sans text-zinc-200 shadow-xl"
      style={{ left: at.x, top: at.y }}
    >
      {item('Copy', onCopy, !canCopy)}
      {item('Paste', onPaste)}
      {item('Select all', onSelectAll)}
      {item('Clear', onClear)}
    </div>
  );
}

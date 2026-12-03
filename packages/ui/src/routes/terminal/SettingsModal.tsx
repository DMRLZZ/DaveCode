import { Bell, Cpu, Palette, Terminal, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { cn } from '../../lib/cn';
import { desktopPlatform } from '../../lib/desktop';
import { useInstalled } from '../../lib/installed';
import { usePreferences } from '../../lib/preferences';
import {
  AgentChoice,
  ColorModeChoice,
  NotificationChoice,
  RightClickChoice,
  SectionTitle,
  ShellChoice,
  TerminalThemeChoice,
  YoloChoice,
} from '../onboarding/choices';

type Tab = 'agents' | 'appearance' | 'terminal' | 'notifications';

/**
 * In-workspace Settings dialog: only the controls that matter for working with agents and
 * terminals (no gateway URL, bearer token, mock data, or legacy dashboard navigation).
 */
export function SettingsModal({ onClose }: { onClose: () => void }) {
  const preferences = usePreferences();
  const agents = useInstalled('agents');
  const shells = useInstalled('shells');
  const windows = desktopPlatform() === 'win32';
  const [tab, setTab] = useState<Tab>('agents');
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const previous = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const focusables = () =>
      [
        ...(dialogRef.current?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? []),
      ].filter((el) => el.offsetParent !== null);
    focusables()[0]?.focus();

    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onClose();
        return;
      }
      if (event.key === 'Tab') {
        const items = focusables();
        if (items.length === 0) return;
        const first = items[0]!;
        const last = items[items.length - 1]!;
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      previous?.focus();
    };
  }, [onClose]);

  const tabs: { id: Tab; label: string; icon: typeof Cpu }[] = [
    { id: 'agents', label: 'Agents', icon: Cpu },
    { id: 'appearance', label: 'Appearance', icon: Palette },
    { id: 'terminal', label: 'Terminal', icon: Terminal },
    { id: 'notifications', label: 'Notifications', icon: Bell },
  ];

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-modal-title"
      style={{ backgroundColor: 'rgb(0 0 0 / 0.58)' }}
      className="fixed inset-0 z-50 flex items-center justify-center p-4 backdrop-blur-[2px] animate-fade-in"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-xl border border-[var(--ws-border-strong)] bg-[var(--ws-surface)] text-zinc-100 shadow-2xl animate-pop-in">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--ws-border)] px-5">
          <h2
            id="settings-modal-title"
            className="text-sm font-medium tracking-tight text-zinc-100"
          >
            Settings
          </h2>
          <button
            type="button"
            aria-label="Close settings"
            onClick={onClose}
            className="rounded-md p-1.5 text-zinc-400 transition-colors hover:bg-[var(--ws-elevated)] hover:text-zinc-100"
          >
            <X aria-hidden className="size-4" />
          </button>
        </header>

        <div className="flex min-h-0 flex-1 flex-col sm:flex-row">
          <nav
            aria-label="Settings sections"
            className="flex shrink-0 gap-1 border-b border-[var(--ws-border)] p-2 sm:w-44 sm:flex-col sm:border-r sm:border-b-0 sm:p-3"
          >
            {tabs.map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={cn(
                  'flex h-8 items-center gap-2 rounded-md px-2.5 text-xs font-medium transition-colors',
                  tab === id
                    ? 'bg-[var(--ws-elevated)] text-zinc-100'
                    : 'text-zinc-400 hover:bg-[var(--ws-elevated)]/60 hover:text-zinc-200',
                )}
              >
                <Icon aria-hidden className="size-3.5 shrink-0" />
                {label}
              </button>
            ))}
          </nav>

          <div className="min-h-0 flex-1 overflow-y-auto p-5">
            {tab === 'agents' && (
              <div className="space-y-6">
                <section>
                  <SectionTitle hint="Used for quick launch (Ctrl+Shift+T) and as preferred orchestrator planner.">
                    Default agent
                  </SectionTitle>
                  <AgentChoice preferences={preferences} installed={agents} />
                </section>
                <section>
                  <YoloChoice preferences={preferences} />
                </section>
              </div>
            )}

            {tab === 'appearance' && (
              <div className="space-y-6">
                <section>
                  <SectionTitle>Color mode</SectionTitle>
                  <ColorModeChoice preferences={preferences} />
                </section>
                <section>
                  <SectionTitle hint="Applied immediately to all open terminals.">
                    Terminal theme
                  </SectionTitle>
                  <TerminalThemeChoice preferences={preferences} />
                </section>
              </div>
            )}

            {tab === 'terminal' && (
              <div className="space-y-6">
                {windows && (
                  <section>
                    <SectionTitle hint="Shell used for new panes on Windows.">
                      Default shell
                    </SectionTitle>
                    <ShellChoice preferences={preferences} installed={shells} />
                  </section>
                )}
                <section>
                  <SectionTitle>Right click in a terminal</SectionTitle>
                  <RightClickChoice preferences={preferences} />
                </section>
              </div>
            )}

            {tab === 'notifications' && (
              <section>
                <SectionTitle hint="Only notifies after you submit a prompt and sustained output finishes, or when an agent sends an explicit notification.">
                  Notifications
                </SectionTitle>
                <NotificationChoice preferences={preferences} />
              </section>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

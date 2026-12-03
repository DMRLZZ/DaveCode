import { lazy, Suspense, useEffect, useState } from 'react';
import { BrandMark } from '../../components/shell/Sidebar';
import { cn } from '../../lib/cn';
import { terminalBridge } from '../../lib/desktop';
import { Link } from '../../lib/router';

const Panes = lazy(() => import('./Panes').then((m) => ({ default: m.Panes })));

/** Mounted for the whole session once visited, so running terminals stay alive. */
export function TerminalWorkspace({ active }: { active: boolean }) {
  const [visited, setVisited] = useState(active);
  useEffect(() => {
    if (active) setVisited(true);
  }, [active]);
  if (!visited) return null;
  const bridge = terminalBridge();
  return (
    <div
      className={cn(
        'ws-invert fixed inset-0 z-20 bg-[var(--ws-frame)] font-sans text-zinc-100',
        !active && 'hidden',
      )}
    >
      {bridge ? (
        <Suspense fallback={<div className="h-full bg-[var(--ws-frame)]" />}>
          <Panes bridge={bridge} active={active} />
        </Suspense>
      ) : (
        <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
          <BrandMark className="size-10" />
          <p className="text-sm text-zinc-200">Terminal panes run in the DaveCode desktop app.</p>
          <Link to="/" className="text-xs text-zinc-400 underline">
            Back to the workspace
          </Link>
        </div>
      )}
    </div>
  );
}

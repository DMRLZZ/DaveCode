import { describe, expect, it } from 'vitest';
import {
  ActivityTracker,
  IDLE_MS,
  MIN_BUSY_MS,
  RESIZE_QUIET_MS,
  SignalScanner,
  scanSignals,
  stripAnsi,
} from './attention';

describe('SignalScanner', () => {
  it('finds OSC 9 and OSC 777 notifications, including across split PTY chunks', () => {
    expect(scanSignals('before\x1b]9;Codex is done\x07after')).toEqual([
      { message: 'Codex is done' },
    ]);
    expect(scanSignals('\x1b]9;Waiting\x1b\\')).toEqual([{ message: 'Waiting' }]);
    expect(scanSignals('\x1b]777;notify;Claude;Needs input\x07')).toEqual([
      { message: 'Claude: Needs input' },
    ]);

    const scanner = new SignalScanner();
    expect(scanner.scan('work\x1b]9;Build ')).toEqual([]);
    expect(scanner.scan('complete\x07next')).toEqual([{ message: 'Build complete' }]);

    // Split right between ESC and ']'.
    const splitEsc = new SignalScanner();
    expect(splitEsc.scan('work\x1b')).toEqual([]);
    expect(splitEsc.scan(']9;Split ESC\x07')).toEqual([{ message: 'Split ESC' }]);
  });

  it('never fires false alerts on split window titles or bare readline bells', () => {
    const scanner = new SignalScanner();
    expect(scanner.scan('\x1b]0;Claude')).toEqual([]);
    expect(scanner.scan(' Code — ~/app\x07')).toEqual([]);
    expect(scanner.scan('backspace\x07')).toEqual([]);
    expect(scanner.scan('\x1b]9;4;1;50\x07')).toEqual([]);
    expect(scanner.scan('\x1b]777;preexec\x07')).toEqual([]);
    expect(scanner.scan('\x1b[31mred\x1b[0m')).toEqual([]);
  });
});

describe('stripAnsi', () => {
  it('removes CSI, OSC and control characters while keeping visible text', () => {
    expect(stripAnsi('\x1b[?25l\x1b]0;title\x07\x1b[32mOK\x1b[0m\r\n')).toBe('OK');
  });
});

describe('ActivityTracker', () => {
  const feed = (
    tracker: ActivityTracker,
    from: number,
    to: number,
    chunk = 'output-line ',
    every = 500,
  ) => {
    for (let t = from; t <= to; t += every) tracker.output(chunk, t);
  };

  it('never fires on startup banners or spontaneous output before user submission', () => {
    const tracker = new ActivityTracker();
    feed(tracker, 0, MIN_BUSY_MS + 2000, 'Welcome to Claude Code v1.0.0\r\n');
    expect(tracker.settled(MIN_BUSY_MS + 2000 + IDLE_MS)).toBe(false);
  });

  it('fires once after a user submission produces sustained visible output and settles', () => {
    const tracker = new ActivityTracker();
    tracker.submit(0);
    feed(tracker, 100, MIN_BUSY_MS + 1000, 'Implementing changes in src/index.ts\r\n');
    const last = MIN_BUSY_MS + 1000;
    expect(tracker.settled(last + 500)).toBe(false);
    expect(tracker.settled(last + IDLE_MS)).toBe(true);
    // Disarmed until the next submission.
    expect(tracker.settled(last + IDLE_MS + 5000)).toBe(false);
    feed(tracker, last + IDLE_MS + 6000, last + IDLE_MS + 6000 + MIN_BUSY_MS + 1000);
    expect(tracker.settled(last + IDLE_MS + 6000 + MIN_BUSY_MS + 1000 + IDLE_MS)).toBe(false);
  });

  it('ignores ANSI-only cursor/status redraws and tiny prompt echoes', () => {
    const tracker = new ActivityTracker();
    tracker.submit(0);
    feed(tracker, 100, MIN_BUSY_MS + 2000, '\x1b[?25l\x1b[1;1H\x1b[?25h');
    expect(tracker.settled(MIN_BUSY_MS + 2000 + IDLE_MS)).toBe(false);

    // Tiny output (< MIN_VISIBLE_CHARS) never notifies.
    const short = new ActivityTracker();
    short.submit(0);
    short.output('ok', 100);
    short.output('done', MIN_BUSY_MS + 500);
    expect(short.settled(MIN_BUSY_MS + 500 + IDLE_MS)).toBe(false);
  });

  it('suppresses output bursts caused by resizing a pane', () => {
    const tracker = new ActivityTracker();
    tracker.submit(0);
    tracker.resize(100);
    feed(tracker, 200, RESIZE_QUIET_MS, 'full-screen TUI redraw line '.repeat(5));
    expect(tracker.settled(RESIZE_QUIET_MS + IDLE_MS + MIN_BUSY_MS)).toBe(false);
  });

  it('arms again cleanly on the next user submission', () => {
    const tracker = new ActivityTracker();
    tracker.submit(0);
    feed(tracker, 100, MIN_BUSY_MS + 500);
    expect(tracker.settled(MIN_BUSY_MS + 500 + IDLE_MS)).toBe(true);

    const next = MIN_BUSY_MS + 500 + IDLE_MS + 10_000;
    tracker.submit(next);
    feed(tracker, next + 100, next + MIN_BUSY_MS + 500);
    expect(tracker.settled(next + MIN_BUSY_MS + 500 + IDLE_MS)).toBe(true);
  });

  it('disarms after a short command settles so unrelated later output never fires a false alert', () => {
    const tracker = new ActivityTracker();
    tracker.submit(0);
    tracker.output('file1.ts file2.ts', 100);
    expect(tracker.settled(100 + IDLE_MS)).toBe(false);

    // Later spontaneous status output without a new submission must not trigger a notification.
    const later = 60_000;
    feed(tracker, later, later + 1000, 'spontaneous background log line '.repeat(4));
    expect(tracker.settled(later + 1000 + IDLE_MS)).toBe(false);
  });

  it('ignores split OSC/CSI escape sequences across chunks when counting visible output', () => {
    const tracker = new ActivityTracker();
    tracker.submit(0);
    for (let t = 100; t <= MIN_BUSY_MS + 1000; t += 500) {
      tracker.output('\x1b]0;Claude Code ', t);
      tracker.output('— thinking about project status\x07', t + 50);
    }
    expect(tracker.settled(MIN_BUSY_MS + 1050 + IDLE_MS)).toBe(false);
  });
});

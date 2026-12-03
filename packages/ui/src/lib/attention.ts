/**
 * Exact terminal attention detection: notifies only when a terminal emits an explicit
 * notification escape sequence (OSC 9 / OSC 777), or when real visible output after an
 * explicit user submission runs long enough and settles quietly.
 *
 * Pure, so every false-positive guard (startup banners, split window-title sequences,
 * readline bells, window/pane resizes, cursor/status ANSI redraws) is unit-tested.
 */

/** Silence after real visible output that counts as the work having stopped. */
export const IDLE_MS = 3500;
/** Only work that went on at least this long is worth a notification when it stops. */
export const MIN_BUSY_MS = 6000;
/** Output immediately following a terminal resize is redraw noise, not agent work. */
export const RESIZE_QUIET_MS = 1500;
/** Minimum non-whitespace visible characters before a run counts as substantial output. */
export const MIN_VISIBLE_CHARS = 60;

/** A message a terminal explicitly asked to show (OSC 9 or OSC 777). */
export interface TerminalSignal {
  message?: string | undefined;
}

const MAX_OSC_CARRY = 4096;

// biome-ignore lint/suspicious/noControlCharactersInRegex: terminal escape sequences are control characters
const OSC_COMPLETE = /\x1b\]([^\x07\x1b]*)(?:\x07|\x1b\\)/g;
const ANSI_PATTERN =
  // biome-ignore lint/suspicious/noControlCharactersInRegex: stripping ANSI escape sequences
  /\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)|\x1b\[[0-?]*[ -/]*[@-~]|\x1b[P^_][\s\S]*?\x1b\\|\x1b[@-Z\\-_]|[\x00-\x1f\x7f]/g;

/** Removes terminal escape sequences and control characters so only visible text remains. */
export function stripAnsi(data: string): string {
  return data.replace(ANSI_PATTERN, '');
}

function parseOscPayload(payload: string): TerminalSignal | undefined {
  const sep = payload.indexOf(';');
  if (sep === -1) return undefined;
  const code = payload.slice(0, sep);
  const body = payload.slice(sep + 1);
  if (code === '9') {
    // `OSC 9;4;…` and numeric ConEmu sub-codes are progress/state reports, not user alerts.
    if (/^\d+(?:;|$)/.test(body)) return undefined;
    const text = body.trim();
    return text ? { message: text } : {};
  }
  if (code === '777') {
    const [kind, title = '', ...rest] = body.split(';');
    if (kind !== 'notify') return undefined;
    const message = [title, rest.join(';')]
      .map((part) => part.trim())
      .filter(Boolean)
      .join(': ');
    return message ? { message } : {};
  }
  return undefined;
}

/**
 * Stateful OSC scanner per terminal pane. Carries incomplete `\x1b]...` sequences across PTY
 * chunk boundaries so split window-title updates never leak a stray BEL (`\x07`), and ignores
 * noisy bare bells emitted by shells on backspace/tab completion.
 */
export class SignalScanner {
  private carry = '';

  scan(chunk: string): TerminalSignal[] {
    if (!chunk) return [];
    const combined = this.carry + chunk;
    this.carry = '';

    // Check for an unclosed OSC sequence (or trailing lone ESC) at the tail so the next chunk can complete it.
    let processable = combined;
    const lastOsc = combined.lastIndexOf('\x1b]');
    if (lastOsc !== -1) {
      const tail = combined.slice(lastOsc + 2);
      const closed = tail.includes('\x07') || tail.includes('\x1b\\');
      if (!closed) {
        processable = combined.slice(0, lastOsc);
        if (combined.length - lastOsc <= MAX_OSC_CARRY) {
          this.carry = combined.slice(lastOsc);
        }
      }
    }
    if (!this.carry && processable.endsWith('\x1b')) {
      processable = processable.slice(0, -1);
      this.carry = '\x1b';
    }

    const signals: TerminalSignal[] = [];
    for (const match of processable.matchAll(OSC_COMPLETE)) {
      const parsed = parseOscPayload(match[1] ?? '');
      if (parsed) signals.push(parsed);
    }
    return signals;
  }
}

/** Single-chunk helper for stateless callers and tests. */
export function scanSignals(data: string): TerminalSignal[] {
  return new SignalScanner().scan(data);
}

/**
 * Tracks one terminal's output and reports at most once per user submission when a sustained
 * stretch of real visible work goes quiet.
 */
export class ActivityTracker {
  private armed = false;
  private burstStart: number | undefined;
  private lastOutput: number | undefined;
  private resizedAt: number | undefined;
  private visibleChars = 0;
  private reported = false;
  private ansiCarry = '';

  /** Arms tracking only when the user actually submits a command or prompt (Enter / newline). */
  submit(_now?: number): void {
    this.armed = true;
    this.burstStart = undefined;
    this.lastOutput = undefined;
    this.visibleChars = 0;
    this.reported = false;
    this.ansiCarry = '';
  }

  /** Suppresses redraw bursts emitted right after a pane/window resize. */
  resize(now: number): void {
    this.resizedAt = now;
  }

  /** Feeds PTY output. Ignored until armed, during post-resize redraws, or if ANSI-only. */
  output(data: string, now: number): void {
    if (!this.armed) return;
    if (this.resizedAt !== undefined && now - this.resizedAt < RESIZE_QUIET_MS) return;
    const combined = this.ansiCarry + data;
    this.ansiCarry = '';
    let processable = combined;
    // Hold an unclosed ESC / OSC / CSI sequence across chunk boundaries so it cannot leak into visibleChars.
    const lastEsc = combined.lastIndexOf('\x1b');
    if (lastEsc !== -1) {
      const tail = combined.slice(lastEsc);
      const incompleteOsc =
        tail.startsWith('\x1b]') && !tail.includes('\x07') && !tail.includes('\x1b\\');
      // biome-ignore lint/suspicious/noControlCharactersInRegex: CSI sequence tail check
      const incompleteCsi = tail.startsWith('\x1b[') && !/^\x1b\[[0-?]*[ -/]*[@-~]/.test(tail);
      const trailingEsc = tail === '\x1b';
      if (incompleteOsc || incompleteCsi || trailingEsc) {
        processable = combined.slice(0, lastEsc);
        if (tail.length <= MAX_OSC_CARRY) this.ansiCarry = tail;
      }
    }
    const visible = stripAnsi(processable).replace(/\s+/g, '').length;
    if (visible === 0) return;
    if (this.burstStart === undefined) this.burstStart = now;
    this.visibleChars += visible;
    this.lastOutput = now;
  }

  /** True at most once per submission after sustained visible work has gone quiet. */
  settled(now: number): boolean {
    if (
      !this.armed ||
      this.reported ||
      this.burstStart === undefined ||
      this.lastOutput === undefined
    ) {
      return false;
    }
    if (now - this.lastOutput < IDLE_MS) return false;
    const sustained =
      this.lastOutput - this.burstStart >= MIN_BUSY_MS && this.visibleChars >= MIN_VISIBLE_CHARS;
    // Once a burst has gone quiet, disarm even if it was too short (e.g. `ls`) so stale state
    // cannot combine with unrelated output minutes later to trigger a false positive.
    this.armed = false;
    this.burstStart = undefined;
    this.lastOutput = undefined;
    this.visibleChars = 0;
    this.ansiCarry = '';
    if (!sustained) return false;
    this.reported = true;
    return true;
  }
}

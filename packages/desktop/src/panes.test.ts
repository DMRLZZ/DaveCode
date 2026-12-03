import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { paneWorkspacePath, projectKeyDir } from '@davecode/core';
import { describe, expect, it } from 'vitest';
import { openSchema, paneEnv, paneWorkspaceDir, writeSchema } from './panes';

describe('openSchema', () => {
  it('refuses a kind outside the allow-list', () => {
    expect(openSchema.safeParse({ kind: 'rm -rf /', cols: 80, rows: 24 }).success).toBe(false);
    expect(openSchema.safeParse({ kind: 'agy', cols: 80, rows: 24 }).success).toBe(true);
  });

  it('refuses nonsensical sizes', () => {
    expect(openSchema.safeParse({ kind: 'shell', cols: 0, rows: 24 }).success).toBe(false);
  });

  it('accepts a 16-hex projectId and rejects paths or invalid ids', () => {
    expect(
      openSchema.parse({ kind: 'shell', cols: 80, rows: 24, projectId: '0123456789abcdef' })
        .projectId,
    ).toBe('0123456789abcdef');
    for (const projectId of ['../escape', 'C:\\repo', '0123456789ABCDEF', 'short', '']) {
      expect(openSchema.safeParse({ kind: 'shell', cols: 80, rows: 24, projectId }).success).toBe(
        false,
      );
    }
  });
});

describe('writeSchema', () => {
  it('bounds a single write', () => {
    expect(writeSchema.safeParse({ id: 'a', data: 'x'.repeat(1_000_001) }).success).toBe(false);
  });
});

describe('paneEnv', () => {
  it('drops Electron and DaveCode runtime variables and sets the terminal type', () => {
    const env = paneEnv({
      PATH: '/bin',
      ELECTRON_RUN_AS_NODE: '1',
      DAVECODE_DESKTOP_SMOKE_DIR: '/tmp/x',
      MISSING: undefined,
    });
    expect(env).toEqual({
      PATH: '/bin',
      TERM: 'xterm-256color',
      COLORTERM: 'truecolor',
      TERM_PROGRAM: 'DaveCode',
    });
  });
});

describe('isolated panes', () => {
  it('accepts a workspace id and nothing that could be a path', () => {
    expect(
      openSchema.parse({ kind: 'claude', cols: 80, rows: 24, workspace: 'ab12cd' }).workspace,
    ).toBe('ab12cd');
    for (const workspace of ['../x', 'C:\\x', 'AB12CD', 'abc', '', 'a/b1c2']) {
      expect(openSchema.safeParse({ kind: 'claude', cols: 80, rows: 24, workspace }).success).toBe(
        false,
      );
    }
  });

  it('finds the same worktree as the gateway', () => {
    const home = '/home/u/.davecode';
    const project = '/work/my project';
    expect(paneWorkspaceDir(home, project, 'ab12cd')).toBe(
      paneWorkspacePath(home, project, 'ab12cd'),
    );
    expect(paneWorkspaceDir(home, project, '../x')).toBeUndefined();
  });

  it('agrees with the gateway on Windows, including folders made by 0.9.0 and older', () => {
    const home = mkdtempSync(join(tmpdir(), 'davecode-panes-'));
    try {
      const project = resolve(tmpdir(), 'Mixed', 'CaseRepo');
      const parent = join(home, 'panes');
      const fresh = paneWorkspaceDir(home, project, 'ab12cd', 'win32');
      expect(fresh).toBe(join(projectKeyDir(parent, project, 'win32'), 'ab12cd'));
      // A case-preserving folder left by an older release is still found.
      const legacy = projectKeyDir(parent, project, 'linux');
      mkdirSync(legacy, { recursive: true });
      expect(paneWorkspaceDir(home, project, 'ab12cd', 'win32')).toBe(join(legacy, 'ab12cd'));
      expect(projectKeyDir(parent, project, 'win32')).toBe(legacy);
    } finally {
      rmSync(home, { recursive: true, force: true });
    }
  });
});

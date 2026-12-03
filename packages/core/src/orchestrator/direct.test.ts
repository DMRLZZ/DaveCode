import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { diffProjectSnapshots, snapshotProjectFiles } from './direct';

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'davecode-direct-'));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('direct folder snapshots', () => {
  it('detects added, modified and deleted files while ignoring git and build directories', async () => {
    mkdirSync(join(dir, 'src'), { recursive: true });
    mkdirSync(join(dir, 'node_modules', 'pkg'), { recursive: true });
    mkdirSync(join(dir, '.davecode'), { recursive: true });
    writeFileSync(join(dir, 'src', 'index.ts'), 'export const a = 1;\n');
    writeFileSync(join(dir, 'README.md'), '# hello\n');
    writeFileSync(join(dir, 'node_modules', 'pkg', 'index.js'), 'module.exports = 1;\n');
    writeFileSync(join(dir, '.davecode', 'STATE.md'), 'internal\n');

    const before = await snapshotProjectFiles(dir);
    expect([...before.keys()].sort()).toEqual(['README.md', 'src/index.ts']);

    writeFileSync(join(dir, 'src', 'index.ts'), 'export const a = 2;\n');
    writeFileSync(join(dir, 'src', 'extra.ts'), 'export const b = 3;\n');
    rmSync(join(dir, 'README.md'));
    writeFileSync(join(dir, 'node_modules', 'pkg', 'index.js'), 'changed\n');

    const after = await snapshotProjectFiles(dir);
    expect(diffProjectSnapshots(before, after)).toEqual([
      'README.md',
      'src/extra.ts',
      'src/index.ts',
    ]);
  });

  it('returns an empty map for a missing folder without throwing', async () => {
    const missing = join(dir, 'does-not-exist');
    const snap = await snapshotProjectFiles(missing);
    expect(snap.size).toBe(0);
  });

  it('tracks binary files, nested POSIX paths and ignores case-insensitive build dirs', async () => {
    mkdirSync(join(dir, 'a', 'b', 'c'), { recursive: true });
    mkdirSync(join(dir, 'Node_Modules', 'x'), { recursive: true });
    mkdirSync(join(dir, 'DIST'), { recursive: true });
    writeFileSync(join(dir, 'a', 'b', 'c', 'bin.dat'), Buffer.from([0, 1, 2, 255, 0]));
    writeFileSync(join(dir, 'Node_Modules', 'x', 'ignored.js'), 'ignored');
    writeFileSync(join(dir, 'DIST', 'out.js'), 'ignored');

    const before = await snapshotProjectFiles(dir);
    expect([...before.keys()]).toEqual(['a/b/c/bin.dat']);
    expect(diffProjectSnapshots(before, before)).toEqual([]);

    writeFileSync(join(dir, 'a', 'b', 'c', 'bin.dat'), Buffer.from([0, 1, 3, 255, 0]));
    const after = await snapshotProjectFiles(dir);
    expect(diffProjectSnapshots(before, after)).toEqual(['a/b/c/bin.dat']);
  });
});

import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { projectKeyDir } from './paths';

const key = (p: string) => createHash('sha256').update(p).digest('hex').slice(0, 16);

describe('projectKeyDir', () => {
  let parent: string;
  // Mixed case so the Windows rule changes the key on every platform.
  const project = resolve(tmpdir(), 'Some', 'MixedCase-Repo');

  beforeEach(() => {
    parent = mkdtempSync(join(tmpdir(), 'davecode-keydir-'));
  });
  afterEach(() => {
    rmSync(parent, { recursive: true, force: true });
  });

  it('keys by the case-preserving path outside Windows', () => {
    expect(projectKeyDir(parent, project, 'linux')).toBe(join(parent, key(project)));
  });

  it('lower-cases the path on Windows so differently cased spellings share a folder', () => {
    const lower = join(parent, key(project.toLowerCase()));
    expect(projectKeyDir(parent, project, 'win32')).toBe(lower);
    expect(projectKeyDir(parent, project.toUpperCase(), 'win32')).toBe(
      projectKeyDir(parent, project.toLowerCase(), 'win32'),
    );
  });

  it('keeps using a folder created by 0.9.0 and older on Windows', () => {
    const legacy = join(parent, key(project));
    mkdirSync(legacy);
    expect(projectKeyDir(parent, project, 'win32')).toBe(legacy);
  });

  it('prefers the current folder once it exists', () => {
    const current = join(parent, key(project.toLowerCase()));
    mkdirSync(join(parent, key(project)));
    mkdirSync(current);
    expect(projectKeyDir(parent, project, 'win32')).toBe(current);
  });
});

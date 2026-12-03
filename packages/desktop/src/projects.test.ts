import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { legacyLastProjectFile, ProjectsStore, projectKey } from './projects';

let dir: string;
let folderA: string;
let folderB: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'davecode-projects-'));
  folderA = join(dir, 'app-a');
  folderB = join(dir, 'app-b');
  mkdirSync(join(folderA, '.git'), { recursive: true });
  mkdirSync(folderB, { recursive: true });
});

afterEach(() => {
  rmSync(dir, { recursive: true, force: true });
});

describe('ProjectsStore', () => {
  it('migrates legacy last-project.json on first load', () => {
    const userData = join(dir, 'user');
    mkdirSync(userData, { recursive: true });
    writeFileSync(legacyLastProjectFile(userData), JSON.stringify(folderA));

    const store = new ProjectsStore(userData);
    const snap = store.snapshot();
    expect(snap.projects).toHaveLength(1);
    expect(snap.projects[0]).toMatchObject({
      id: projectKey(folderA),
      name: 'app-a',
      isGit: true,
    });
    expect(snap.activeId).toBe(projectKey(folderA));
  });

  it('adds, switches, persists and removes multiple folders', () => {
    const userData = join(dir, 'user');
    const store = new ProjectsStore(userData);
    expect(store.snapshot().projects).toEqual([]);

    const a = store.add(folderA);
    const b = store.add(folderB);
    expect(b.snapshot.projects.map((p) => p.name)).toEqual(['app-a', 'app-b']);
    expect(b.snapshot.projects.map((p) => p.isGit)).toEqual([true, false]);
    expect(b.snapshot.activeId).toBe(b.entry.id);
    expect(store.pathFor(a.entry.id)).toBe(folderA);
    expect(store.pathFor(b.entry.id)).toBe(folderB);

    store.select(a.entry.id);
    const reloaded = new ProjectsStore(userData);
    expect(reloaded.snapshot().activeId).toBe(a.entry.id);
    expect(reloaded.snapshot().projects).toHaveLength(2);

    reloaded.remove(a.entry.id);
    expect(reloaded.snapshot().projects.map((p) => p.name)).toEqual(['app-b']);
    expect(reloaded.snapshot().activeId).toBe(b.entry.id);
  });
});

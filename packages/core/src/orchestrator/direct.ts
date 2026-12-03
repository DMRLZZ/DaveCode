/**
 * File snapshot helpers for direct (no-git) orchestrator runs: records a fast content digest
 * of files inside a project folder before and after a task so changed files are reported
 * accurately without requiring `git`.
 */
import { createHash } from 'node:crypto';
import type { Dirent } from 'node:fs';
import { lstat, readdir, readFile } from 'node:fs/promises';
import path from 'node:path';

const IGNORED_DIRS = new Set([
  '.git',
  'node_modules',
  '.davecode',
  'dist',
  'build',
  '.next',
  '.nuxt',
  '.turbo',
  '.svelte-kit',
  '.cache',
  '.vite',
  '.output',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '.gradle',
  'coverage',
  'release',
  '.stage',
  '.venv',
  'venv',
  '__pycache__',
  'target',
  'vendor',
  'pods',
]);

/** Skip large binary/media assets when hashing so snapshots stay fast on any folder. */
const MAX_SNAPSHOT_FILE_BYTES = 5 * 1024 * 1024;
/** Cap total files visited so pointing at a massive tree never stalls a run. */
const MAX_SNAPSHOT_FILES = 15_000;

/**
 * Walks `root` and returns a map of POSIX relative paths to SHA-256 hex digests.
 * Missing or unreadable entries are skipped without throwing.
 */
export async function snapshotProjectFiles(root: string): Promise<Map<string, string>> {
  const result = new Map<string, string>();
  const base = path.resolve(root);
  let visited = 0;

  async function walk(dir: string, prefix: string): Promise<void> {
    if (visited >= MAX_SNAPSHOT_FILES) return;
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      if (visited >= MAX_SNAPSHOT_FILES) return;
      if (entry.isSymbolicLink()) continue;
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      let isDir = entry.isDirectory();
      let isFile = entry.isFile();
      if (!isDir && !isFile) {
        // Fallback for filesystems returning DT_UNKNOWN (never follow symlinks).
        try {
          const unknownInfo = await lstat(full);
          if (unknownInfo.isSymbolicLink()) continue;
          isDir = unknownInfo.isDirectory();
          isFile = unknownInfo.isFile();
        } catch {
          continue;
        }
      }
      if (isDir) {
        if (IGNORED_DIRS.has(entry.name.toLowerCase())) continue;
        await walk(full, rel);
        continue;
      }
      if (!isFile) continue;
      visited += 1;
      try {
        const info = await lstat(full);
        if (info.isSymbolicLink() || !info.isFile()) continue;
        if (info.size > MAX_SNAPSHOT_FILE_BYTES) {
          result.set(rel, `size:${info.size}:${Math.trunc(info.mtimeMs)}`);
          continue;
        }
        const bytes = await readFile(full);
        const hash = createHash('sha256').update(bytes).digest('hex');
        result.set(rel, hash);
      } catch {
        // File vanished or became unreadable mid-walk.
      }
    }
  }

  await walk(base, '');
  return result;
}

/** Sorted POSIX relative paths added, modified, or deleted between two snapshots. */
export function diffProjectSnapshots(
  before: ReadonlyMap<string, string>,
  after: ReadonlyMap<string, string>,
): string[] {
  const changed = new Set<string>();
  for (const [file, hash] of after) {
    if (before.get(file) !== hash) changed.add(file);
  }
  for (const file of before.keys()) {
    if (!after.has(file)) changed.add(file);
  }
  return [...changed].sort();
}

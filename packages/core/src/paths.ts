import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

/** Root of the global user brain and runtime state. Override with DAVECODE_HOME. */
export function davecodeHome(env: NodeJS.ProcessEnv = process.env): string {
  return env.DAVECODE_HOME ?? join(homedir(), '.davecode');
}

export interface GlobalPaths {
  home: string;
  config: string;
  database: string;
  /** Encryption master key for the keyring (created with 0600 permissions). */
  masterKey: string;
  brain: string;
  sandboxes: string;
  profiles: string;
  logs: string;
}

export function globalPaths(home = davecodeHome()): GlobalPaths {
  return {
    home,
    config: join(home, 'config.json'),
    database: join(home, 'state.db'),
    masterKey: join(home, 'master.key'),
    brain: join(home, 'brain'),
    sandboxes: join(home, 'sandboxes'),
    profiles: join(home, 'profiles'),
    logs: join(home, 'logs'),
  };
}

export interface ProjectPaths {
  root: string;
  dir: string;
  config: string;
  state: string;
  architecture: string;
  taskGraph: string;
}

/** Local project brain inside a repository (`<repo>/.davecode`). */
export function projectPaths(root: string): ProjectPaths {
  const dir = join(root, '.davecode');
  return {
    root,
    dir,
    config: join(dir, 'config.json'),
    state: join(dir, 'STATE.md'),
    architecture: join(dir, 'ARCHITECTURE.md'),
    taskGraph: join(dir, 'TASK_GRAPH.json'),
  };
}

const projectKey = (projectPath: string) =>
  createHash('sha256').update(projectPath).digest('hex').slice(0, 16);

/**
 * Per-project state folder under `parent`, named by the first 16 hex digits of the project
 * path's SHA-256. On Windows the path is lower-cased first, so `C:\Repo` and `c:\repo` share
 * one folder. Folders created before that rule (0.9.0 and older) keep working: when only the
 * case-preserving folder exists, it is returned instead.
 */
export function projectKeyDir(
  parent: string,
  projectDir: string,
  platform: NodeJS.Platform = process.platform,
): string {
  const resolved = resolve(projectDir);
  if (platform !== 'win32') return join(parent, projectKey(resolved));
  const current = join(parent, projectKey(resolved.toLowerCase()));
  const legacy = join(parent, projectKey(resolved));
  return !existsSync(current) && existsSync(legacy) ? legacy : current;
}

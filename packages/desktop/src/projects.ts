import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { z } from 'zod';

function isExistingDir(folder: string): boolean {
  try {
    return statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

/** Stable 16-hex identifier for a folder path (lowercased on Windows). */
export function projectKey(folder: string): string {
  let normalized = resolve(folder);
  if (process.platform === 'win32') normalized = normalized.toLowerCase();
  return createHash('sha256').update(normalized).digest('hex').slice(0, 16);
}

export const PROJECT_ID_PATTERN = /^[a-f0-9]{16}$/;
const MAX_PROJECTS = 24;

export interface ProjectEntry {
  id: string;
  name: string;
  path: string;
  isGit: boolean;
}

export interface ProjectsSnapshot {
  projects: ProjectEntry[];
  activeId?: string | undefined;
}

const persistedSchema = z.object({
  version: z.literal(1),
  folders: z.array(z.string().min(1)).max(MAX_PROJECTS),
  activeId: z.string().regex(PROJECT_ID_PATTERN).optional(),
});

export const projectsFile = (userData: string) => join(userData, 'projects.json');
export const legacyLastProjectFile = (userData: string) => join(userData, 'last-project.json');

/**
 * Multi-folder project list owned by the desktop main process. The renderer never supplies
 * arbitrary filesystem paths to spawn processes; it only selects among folders approved here
 * by their opaque 16-hex `id`.
 */
export class ProjectsStore {
  private folders: string[] = [];
  private activeId: string | undefined;

  constructor(private readonly userData: string) {
    this.load();
  }

  private load(): void {
    const file = projectsFile(this.userData);
    let loaded = false;
    try {
      const parsed = persistedSchema.safeParse(JSON.parse(readFileSync(file, 'utf8')));
      if (parsed.success) {
        loaded = true;
        this.setFolders(parsed.data.folders, parsed.data.activeId);
      }
    } catch {
      /* Missing or unreadable: fall back to migrating last-project.json. */
    }
    if (!loaded) {
      try {
        const legacy: unknown = JSON.parse(
          readFileSync(legacyLastProjectFile(this.userData), 'utf8'),
        );
        if (typeof legacy === 'string' && isExistingDir(legacy)) {
          this.setFolders([legacy], projectKey(legacy));
          this.save();
        }
      } catch {
        /* Fresh profile. */
      }
    }
  }

  private setFolders(raw: string[], preferredActive?: string): void {
    const seen = new Set<string>();
    const kept: string[] = [];
    for (const candidate of raw) {
      const full = resolve(candidate);
      const id = projectKey(full);
      if (seen.has(id) || !isExistingDir(full)) continue;
      seen.add(id);
      kept.push(full);
      if (kept.length >= MAX_PROJECTS) break;
    }
    this.folders = kept;
    this.activeId =
      preferredActive && seen.has(preferredActive)
        ? preferredActive
        : kept[0]
          ? projectKey(kept[0])
          : undefined;
  }

  private save(): void {
    try {
      const file = projectsFile(this.userData);
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(
        file,
        JSON.stringify({
          version: 1,
          folders: this.folders,
          ...(this.activeId ? { activeId: this.activeId } : {}),
        }),
      );
    } catch {
      /* Best-effort persistence. */
    }
  }

  private toEntry(folder: string): ProjectEntry {
    const full = resolve(folder);
    const label = basename(full) || full;
    return {
      id: projectKey(full),
      name: label,
      path: full,
      isGit: existsSync(join(full, '.git')),
    };
  }

  snapshot(): ProjectsSnapshot {
    // Re-filter deleted folders lazily on snapshot without throwing.
    this.folders = this.folders.filter((f) => isExistingDir(f));
    const projects = this.folders.map((f) => this.toEntry(f));
    if (this.activeId && !projects.some((p) => p.id === this.activeId)) {
      this.activeId = projects[0]?.id;
    }
    return { projects, ...(this.activeId ? { activeId: this.activeId } : {}) };
  }

  paths(): string[] {
    return this.folders.filter((f) => isExistingDir(f));
  }

  activePath(): string | undefined {
    return this.pathFor(this.activeId);
  }

  pathFor(id?: string): string | undefined {
    const target = id ?? this.activeId;
    if (!target) return this.paths()[0];
    const match = this.folders.find((f) => projectKey(f) === target);
    return match && isExistingDir(match) ? match : undefined;
  }

  add(folder: string): { entry: ProjectEntry; snapshot: ProjectsSnapshot } {
    const full = resolve(folder);
    if (!isExistingDir(full)) throw new Error('not_a_directory');
    const id = projectKey(full);
    if (!this.folders.some((f) => projectKey(f) === id)) {
      this.folders = [...this.folders.slice(-(MAX_PROJECTS - 1)), full];
    }
    this.activeId = id;
    this.save();
    return { entry: this.toEntry(full), snapshot: this.snapshot() };
  }

  remove(id: string): ProjectsSnapshot {
    this.folders = this.folders.filter((f) => projectKey(f) !== id);
    if (this.activeId === id) {
      this.activeId = this.folders[0] ? projectKey(this.folders[0]) : undefined;
    }
    this.save();
    return this.snapshot();
  }

  select(id: string): ProjectsSnapshot {
    if (this.folders.some((f) => projectKey(f) === id)) {
      this.activeId = id;
      this.save();
    }
    return this.snapshot();
  }
}

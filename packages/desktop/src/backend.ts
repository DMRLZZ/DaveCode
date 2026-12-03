import { statSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  type ChangesService,
  createChangesService,
  createCliAgentRunner,
  type OrchestratorService,
} from '@davecode/core';
import {
  createProjectOrchestrator,
  launchLoginTerminal,
  type Runtime,
  startRuntime,
} from '@dmrlzz/davecode/runtime';
import { projectsUpdateSchema, startSchema } from './policy';
import { projectKey } from './projects';
import { safeErrorCode } from './startup';

interface ProjectServices {
  folder: string;
  orchestrator: OrchestratorService;
  changes: ChangesService;
}

let runtime: Runtime | undefined;
let started = false;
let stopping = false;
let homeDir = '';
let activeProjectId: string | undefined;
const approvedFolders = new Map<string, string>();
const projectServices = new Map<string, ProjectServices>();

/** Resolves once the message has left, so exiting right after it cannot lose the reason. */
function report(code: string): Promise<void> {
  return new Promise((resolveDone) => {
    if (!process.send) {
      resolveDone();
      return;
    }
    process.send({ type: 'error', code }, undefined, undefined, () => resolveDone());
  });
}

function isExistingDir(folder: string): boolean {
  try {
    return statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

function registerFolders(folders: string[], active?: string): void {
  const next = new Map<string, string>();
  for (const raw of folders) {
    const full = resolve(raw);
    if (!isExistingDir(full)) continue;
    next.set(projectKey(full), full);
  }
  approvedFolders.clear();
  for (const [id, folder] of next) approvedFolders.set(id, folder);
  for (const [id, svc] of projectServices) {
    if (approvedFolders.get(id) !== svc.folder) {
      projectServices.delete(id);
      void svc.orchestrator.close().catch(() => undefined);
    }
  }
  if (active) {
    const id = projectKey(resolve(active));
    if (approvedFolders.has(id)) activeProjectId = id;
  }
  if (!activeProjectId || !approvedFolders.has(activeProjectId)) {
    activeProjectId = approvedFolders.keys().next().value;
  }
}

function ensureServices(projectId?: string): ProjectServices | undefined {
  if (!runtime) return undefined;
  const id = projectId ?? activeProjectId;
  if (!id) return undefined;
  const folder = approvedFolders.get(id);
  if (!folder || !isExistingDir(folder)) return undefined;
  const existing = projectServices.get(id);
  if (existing && existing.folder === folder) return existing;
  const env = process.env;
  const orchestrator = createProjectOrchestrator({
    projectDir: folder,
    projectId: id,
    home: homeDir,
    env,
    events: runtime.engine.events,
  });
  const changes = createChangesService({
    projectDir: folder,
    home: homeDir,
    env,
    writer: createCliAgentRunner({ env }),
  });
  const created: ProjectServices = { folder, orchestrator, changes };
  projectServices.set(id, created);
  return created;
}

function resolveOrchestrator(projectId?: string, runId?: string): OrchestratorService | undefined {
  if (projectId) return ensureServices(projectId)?.orchestrator;
  if (runId) {
    for (const svc of projectServices.values()) {
      if (svc.orchestrator.get(runId)) return svc.orchestrator;
    }
    for (const id of approvedFolders.keys()) {
      const svc = ensureServices(id);
      if (svc?.orchestrator.get(runId)) return svc.orchestrator;
    }
  }
  return ensureServices(activeProjectId)?.orchestrator;
}

function resolveChanges(projectId?: string): ChangesService | undefined {
  return ensureServices(projectId ?? activeProjectId)?.changes;
}

async function stop() {
  if (stopping) return;
  stopping = true;
  for (const svc of projectServices.values()) {
    await svc.orchestrator.close().catch(() => undefined);
  }
  projectServices.clear();
  await runtime?.close();
  process.exit(0);
}

process.on('message', (message) => {
  if (
    typeof message === 'object' &&
    message !== null &&
    'type' in message &&
    message.type === 'stop'
  ) {
    void stop();
    return;
  }
  const updated = projectsUpdateSchema.safeParse(message);
  if (updated.success) {
    registerFolders(updated.data.projects, updated.data.active);
    return;
  }
  if (started) return;
  const parsed = startSchema.safeParse(message);
  if (!parsed.success) {
    process.send?.({ type: 'error' });
    process.exitCode = 1;
    process.disconnect?.();
    return;
  }
  started = true;
  const input = parsed.data;
  homeDir = input.home;
  const initialFolders = input.projects ?? [input.project];
  registerFolders(initialFolders, initialFolders.length > 0 ? input.project : undefined);

  void (async () => {
    runtime = await startRuntime({
      home: input.home,
      cwd: input.project,
      projectDir: input.project,
      env: { ...process.env, DAVECODE_DASHBOARD_DIR: input.dashboard },
      host: '127.0.0.1',
      port: 0,
      orchestrator: false,
      changes: false,
      chat: false,
      resolveOrchestrator,
      resolveChanges,
      config: { server: { host: '127.0.0.1', authToken: input.token, dashboard: true } },
      loginLauncher: {
        async launch(account) {
          // The bundled CLI owns the official vendor login flow. No shell or credentials
          // are passed from the renderer, and the Node runtime ships with the desktop app.
          return {
            launched: await launchLoginTerminal(account.id, {
              argv: [process.execPath, input.cli],
              env: { ...process.env, DAVECODE_HOME: input.home },
            }),
          };
        },
      },
    });
    process.send?.({ type: 'ready', url: runtime.url });
  })().catch(async (error: unknown) => {
    // Provider/config failures may contain secrets, so only a short code crosses the IPC.
    await report(safeErrorCode(error));
    await runtime?.close();
    process.exit(1);
  });
});
process.on('disconnect', () => void stop());
process.on('SIGTERM', () => void stop());
process.on('SIGINT', () => void stop());

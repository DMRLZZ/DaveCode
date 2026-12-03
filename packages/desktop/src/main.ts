import { type ChildProcess, fork, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  type IpcMainInvokeEvent,
  ipcMain,
  Menu,
  Notification,
  shell,
} from 'electron';
import { z } from 'zod';
import { detectAgents } from './agents';
import { openSchema, paneWorkspaceDir, resizeSchema, writeSchema } from './panes';
import { backendErrorSchema, externalUrl, readySchema, sameOrigin } from './policy';
import {
  DEFAULT_PREFERENCES,
  type Preferences,
  preferencesFile,
  readPreferences,
  writePreferences,
} from './preferences';
import { PROJECT_ID_PATTERN, ProjectsStore } from './projects';
import { SHELL_IDS } from './shells';
import { verifyWindow } from './smoke';
import {
  appendStartupLog,
  asStartupError,
  STARTUP_TIMEOUT_MS,
  StartupError,
  safeErrorCode,
  startupMessage,
  withRetry,
} from './startup';
import { Terminals } from './terminals';
import {
  globalWorkspaceFile,
  readWorkspaceState,
  workspaceStateFile,
  writeWorkspaceState,
} from './workspace-state';

let window: BrowserWindow | undefined;
let backend: ChildProcess | undefined;
let gateway: string | undefined;
let projectsStore: ProjectsStore | undefined;
let closeConfirmed = false;
let shuttingDown = false;
let confirmingClose = false;
const token = randomBytes(32).toString('hex');
const bundle = app.isPackaged ? process.resourcesPath : join(__dirname, '..', '.stage');
const runtimeDir = join(bundle, 'runtime');
const nodeBinary = join(bundle, 'node', process.platform === 'win32' ? 'node.exe' : 'node');
const home = process.env.DAVECODE_HOME ?? join(homedir(), '.davecode');
const smokeOutput = process.env.DAVECODE_DESKTOP_SMOKE_DIR;
let preferences: Preferences | undefined;

/** Read once, then kept in step with every save. An acceptance run always uses the defaults. */
function currentPreferences(): Preferences {
  preferences ??= smokeOutput
    ? structuredClone(DEFAULT_PREFERENCES)
    : readPreferences(preferencesFile(app.getPath('userData')));
  return preferences;
}

function isExistingDir(folder: string): boolean {
  try {
    return statSync(folder).isDirectory();
  } catch {
    return false;
  }
}

function sendToWindow(channel: string, ...args: unknown[]): void {
  if (window && !window.isDestroyed()) {
    window.webContents.send(channel, ...args);
  }
}

const terminals = new Terminals(
  runtimeDir,
  {
    data: (id, data) => sendToWindow('terminal:data', id, data),
    exit: (id, code) => sendToWindow('terminal:exit', id, code),
  },
  () => {
    const { shell: userShell, yolo } = currentPreferences();
    return { shell: userShell, yolo };
  },
);

const notificationSchema = z.object({
  title: z.string().min(1).max(120),
  body: z.string().max(300),
  /** What a click on the notification should bring up in the workspace. */
  target: z
    .union([
      z.object({ kind: z.literal('pane'), key: z.number().int().min(1).max(1_000_000) }),
      z.object({
        kind: z.enum(['run', 'chat']),
        id: z.string().regex(/^[A-Za-z0-9_-]{1,64}$/),
      }),
    ])
    .optional(),
});

const projectIdSchema = z.string().regex(PROJECT_ID_PATTERN);

/** Shown notifications, kept so a click still reaches its handler after garbage collection. */
const shownNotifications = new Set<Notification>();
const startupLogFile = () => join(app.getPath('userData'), 'logs', 'startup.log');

function logStartup(line: string): void {
  appendStartupLog(startupLogFile(), `${app.getVersion()} ${line}`);
}

function checkpoint(stage: string) {
  if (!smokeOutput) return;
  mkdirSync(smokeOutput, { recursive: true });
  writeFileSync(
    join(smokeOutput, 'startup.json'),
    JSON.stringify({ stage, packaged: app.isPackaged }),
  );
  console.log(`Desktop startup: ${stage}`);
}

app.setName('DaveCode');
checkpoint('main-loaded');
if (process.env.DAVECODE_DESKTOP_SMOKE_DIR) {
  const profile = join(process.env.DAVECODE_DESKTOP_SMOKE_DIR, 'profile');
  mkdirSync(profile, { recursive: true });
  app.setPath('userData', profile);
}

function getProjects(): ProjectsStore {
  projectsStore ??= new ProjectsStore(app.getPath('userData'));
  return projectsStore;
}

function syncBackendProjects(): void {
  const store = getProjects();
  const paths = store.paths();
  const active = store.activePath() ?? paths[0];
  if (backend?.connected) {
    backend.send({
      type: 'projects',
      projects: paths,
      ...(active ? { active } : {}),
    });
  }
}

async function stopBackend(): Promise<void> {
  terminals.closeAll();
  gateway = undefined;
  const child = backend;
  backend = undefined;
  if (!child || child.exitCode !== null) return;
  await new Promise<void>((resolveStop) => {
    const timeout = setTimeout(() => {
      if (child.pid && process.platform === 'win32') {
        spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true });
      } else child.kill('SIGKILL');
      resolveStop();
    }, 15_000);
    child.once('exit', () => {
      clearTimeout(timeout);
      resolveStop();
    });
    if (child.connected) child.send({ type: 'stop' });
    else child.kill();
  });
}

/** Forks the local service and waits for its address. */
function startBackend(
  primaryFolder: string,
  allFolders: string[],
): Promise<{ child: ChildProcess; url: string }> {
  const child = fork(join(runtimeDir, 'backend.mjs'), [], {
    execPath: nodeBinary,
    execArgv: [],
    cwd: primaryFolder,
    env: {
      ...process.env,
      DAVECODE_HOME: home,
      PATH: `${dirname(nodeBinary)}${delimiter}${process.env.PATH ?? ''}`,
    },
    stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
    windowsHide: true,
  });
  backend = child;
  return new Promise((resolveStart, reject) => {
    const fail = (failure: StartupError) => {
      clearTimeout(timeout);
      reject(failure);
    };
    const timeout = setTimeout(() => fail(new StartupError('timeout')), STARTUP_TIMEOUT_MS);
    child.once('error', (error) => fail(new StartupError('backend', safeErrorCode(error))));
    child.once('exit', (code, signal) =>
      fail(new StartupError('backend', signal ?? `exit-${code}`)),
    );
    child.on('message', (message) => {
      const ready = readySchema.safeParse(message);
      if (ready.success) {
        clearTimeout(timeout);
        resolveStart({ child, url: ready.data.url });
        return;
      }
      const reported = backendErrorSchema.safeParse(message);
      fail(new StartupError('backend', reported.success ? reported.data.code : 'bad-message'));
    });
    child.send({
      type: 'start',
      project: primaryFolder,
      projects: allFolders,
      home,
      token,
      cli: join(runtimeDir, 'cli', 'bin', 'davecode.js'),
      dashboard: join(runtimeDir, 'cli', 'dist', 'dashboard'),
    });
  });
}

/** Starts the persistent backend and loads the workspace directly — never showing welcome.html. */
async function startWorkspace(): Promise<ChildProcess | undefined> {
  await stopBackend();
  const store = getProjects();
  const folders = store.paths();
  const primary = store.activePath() ?? folders[0] ?? homedir();
  checkpoint('starting-backend');
  const { child, url } = await startBackend(primary, folders);
  if (shuttingDown || !window || window.isDestroyed()) return undefined;
  gateway = new URL(url).origin;
  checkpoint('backend-ready');
  try {
    await window.loadURL(`${url}/#/terminal`);
    // Clear history so mouse back / keyboard back can never leave the workspace.
    window.webContents.navigationHistory.clear();
  } catch (error) {
    throw new StartupError('page', safeErrorCode(error));
  }
  checkpoint('workspace-loaded');
  return child;
}

/** Adds another folder to the workspace without restarting the backend or killing open terminals. */
async function addProjectDialog() {
  if (!window) return undefined;
  const selection = await dialog.showOpenDialog(window, {
    title: 'Add folder to workspace',
    properties: ['openDirectory', 'createDirectory'],
  });
  const folder = selection.filePaths[0];
  if (selection.canceled || !folder || !isExistingDir(folder)) return undefined;
  const { entry, snapshot } = getProjects().add(folder);
  syncBackendProjects();
  sendToWindow('projects:changed', snapshot);
  return { added: entry, ...snapshot };
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  void app.whenReady().then(async () => {
    checkpoint('app-ready');
    app.setAppUserModelId('app.davecode.desktop');

    const requested = process.argv
      .find((value) => value.startsWith('--project='))
      ?.slice('--project='.length);
    if (requested) {
      const full = resolve(requested);
      if (isExistingDir(full)) getProjects().add(full);
    }

    window = new BrowserWindow({
      width: 1320,
      height: 860,
      minWidth: 940,
      minHeight: 660,
      title: 'DaveCode',
      icon: join(__dirname, 'icon.png'),
      backgroundColor: '#09090b',
      show: false,
      webPreferences: {
        preload: join(__dirname, 'preload.cjs'),
        sandbox: true,
        contextIsolation: true,
        nodeIntegration: false,
      },
    });

    // Block mouse Back / Forward buttons, trackpad swipes, and browser-back shortcuts from leaving the workspace.
    window.on('app-command', (event, command) => {
      if (command === 'browser-backward' || command === 'browser-forward') {
        event.preventDefault();
      }
    });
    window.on('swipe', (event) => {
      event.preventDefault();
    });
    window.webContents.on('before-input-event', (event, input) => {
      const isBackForwardKey = input.key === 'BrowserBack' || input.key === 'BrowserForward';
      const isWinLinuxNav =
        process.platform !== 'darwin' &&
        input.alt &&
        !input.control &&
        !input.meta &&
        (input.key === 'ArrowLeft' || input.key === 'ArrowRight');
      const isMacNav =
        process.platform === 'darwin' &&
        input.meta &&
        !input.control &&
        !input.alt &&
        (input.key === '[' ||
          input.key === ']' ||
          input.key === 'ArrowLeft' ||
          input.key === 'ArrowRight');
      if (isBackForwardKey || isWinLinuxNav || isMacNav) {
        event.preventDefault();
      }
    });
    window.webContents.on('did-start-navigation', (_event, _url, isInPlace, isMainFrame) => {
      if (isMainFrame && !isInPlace) terminals.closeAll();
    });
    window.webContents.on('render-process-gone', () => {
      terminals.closeAll();
    });

    const promptActiveClose = () => {
      if (confirmingClose || !window || window.isDestroyed()) return;
      confirmingClose = true;
      const count = terminals.size;
      void dialog
        .showMessageBox(window, {
          type: 'warning',
          buttons: ['Close DaveCode', 'Keep working'],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
          title: 'Close DaveCode?',
          message: 'Active sessions are still running.',
          detail: `${count} terminal ${count === 1 ? 'session is' : 'sessions are'} running. Closing DaveCode will stop all running processes.`,
        })
        .then(({ response }) => {
          confirmingClose = false;
          if (response === 0) {
            closeConfirmed = true;
            shuttingDown = true;
            void stopBackend().finally(() => app.exit(0));
          }
        })
        .catch(() => {
          confirmingClose = false;
        });
    };

    // Confirm before closing the window when terminal sessions are actively running.
    window.on('close', (event) => {
      if (closeConfirmed || shuttingDown || smokeOutput || terminals.size === 0) return;
      event.preventDefault();
      promptActiveClose();
    });

    window.on('closed', () => {
      window = undefined;
      app.quit();
    });

    const session = window.webContents.session;
    window.webContents.on('did-finish-load', () => {
      if (smokeOutput && window) {
        void window.webContents
          .capturePage()
          .then((image) => writeFileSync(join(smokeOutput, 'startup.png'), image.toPNG()))
          // A hidden window cannot always be captured; the screenshot is diagnostic only.
          .catch(() => {});
      }
    });
    session.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.setPermissionCheckHandler(() => false);
    session.webRequest.onBeforeSendHeaders((details, callback) => {
      // A per-launch credential stays in the main process. It never enters a URL, preload,
      // localStorage or renderer JavaScript and is only attached to this gateway's requests.
      if (sameOrigin(details.url, gateway))
        details.requestHeaders.Authorization = `Bearer ${token}`;
      callback({ requestHeaders: details.requestHeaders });
    });
    session.webRequest.onHeadersReceived((details, callback) => {
      const headers = details.responseHeaders ?? {};
      if (sameOrigin(details.url, gateway)) {
        headers['Content-Security-Policy'] = [
          "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data:; connect-src 'self'; frame-src 'none'; object-src 'none'; base-uri 'none'",
        ];
      }
      callback({ responseHeaders: headers });
    });
    window.webContents.on('will-navigate', (event, url) => {
      if (sameOrigin(url, gateway)) return;
      event.preventDefault();
      if (externalUrl(url)) void shell.openExternal(url);
    });
    window.webContents.on('will-redirect', (event, url) => {
      if (!sameOrigin(url, gateway)) event.preventDefault();
    });
    window.webContents.setWindowOpenHandler(({ url }) => {
      if (externalUrl(url)) void shell.openExternal(url);
      return { action: 'deny' };
    });

    const fromMainFrame = (event: IpcMainInvokeEvent) => {
      const current = window;
      return (
        Boolean(current) &&
        event.sender === current?.webContents &&
        event.senderFrame === current.webContents.mainFrame
      );
    };
    const fromGateway = (event: IpcMainInvokeEvent) =>
      fromMainFrame(event) && sameOrigin(event.senderFrame?.url ?? '', gateway);

    ipcMain.handle('projects:list', (event) =>
      fromGateway(event) ? getProjects().snapshot() : { projects: [] },
    );
    ipcMain.handle('projects:add', async (event) => {
      if (!fromGateway(event)) return undefined;
      return addProjectDialog();
    });
    ipcMain.handle('projects:remove', (event, id: unknown) => {
      if (!fromGateway(event)) return undefined;
      const parsed = projectIdSchema.safeParse(id);
      if (!parsed.success) return undefined;
      terminals.closeByProject(parsed.data);
      const snapshot = getProjects().remove(parsed.data);
      syncBackendProjects();
      sendToWindow('projects:changed', snapshot);
      return snapshot;
    });
    ipcMain.handle('projects:select', (event, id: unknown) => {
      if (!fromGateway(event)) return undefined;
      const parsed = projectIdSchema.safeParse(id);
      if (!parsed.success) return undefined;
      const snapshot = getProjects().select(parsed.data);
      syncBackendProjects();
      sendToWindow('projects:changed', snapshot);
      return snapshot;
    });

    ipcMain.handle('terminal:open', (event, request: unknown) => {
      if (!fromGateway(event)) throw new Error('no_project');
      const { kind, cols, rows, projectId, workspace } = openSchema.parse(request);
      const store = getProjects();
      let folder: string;
      let ownerProjectId: string | undefined;
      if (projectId !== undefined) {
        const resolved = store.pathFor(projectId);
        if (!resolved) throw new Error('unknown_project');
        folder = resolved;
        ownerProjectId = projectId;
      } else {
        const active = store.activePath();
        if (active) {
          folder = active;
          ownerProjectId = store.snapshot().activeId;
        } else {
          folder = homedir();
          ownerProjectId = undefined;
        }
      }
      // An isolated pane runs in its own worktree, which the gateway created under the home.
      const cwd = workspace ? paneWorkspaceDir(home, folder, workspace) : folder;
      if (!cwd || !existsSync(cwd)) throw new Error('no_workspace');
      try {
        return terminals.open(kind, cwd, cols, rows, ownerProjectId);
      } catch (error) {
        console.error('Terminal failed to start:', error instanceof Error ? error.message : error);
        throw new Error('terminal_failed');
      }
    });
    ipcMain.handle('terminal:write', (event, request: unknown) => {
      if (!fromGateway(event)) return;
      const { id, data } = writeSchema.parse(request);
      terminals.write(id, data);
    });
    ipcMain.handle('terminal:resize', (event, request: unknown) => {
      if (!fromGateway(event)) return;
      const { id, cols, rows } = resizeSchema.parse(request);
      terminals.resize(id, cols, rows);
    });
    ipcMain.handle('terminal:close', (event, id: unknown) => {
      if (fromGateway(event) && typeof id === 'string') terminals.close(id);
    });
    ipcMain.handle('terminal:copy', (event, text: unknown) => {
      if (fromGateway(event) && typeof text === 'string') clipboard.writeText(text);
    });
    // Right-click paste reads the clipboard here; the page itself has no clipboard permission.
    ipcMain.handle('terminal:read-clipboard', (event) =>
      fromGateway(event) ? clipboard.readText() : '',
    );
    ipcMain.handle('preferences:load', (event) =>
      fromGateway(event) ? currentPreferences() : undefined,
    );
    ipcMain.handle('preferences:save', (event, value: unknown) => {
      if (!fromGateway(event)) return undefined;
      if (smokeOutput) return currentPreferences();
      const saved = writePreferences(preferencesFile(app.getPath('userData')), value);
      if (saved) preferences = saved;
      return saved;
    });
    ipcMain.handle('agents:detect', (event) => (fromGateway(event) ? detectAgents() : []));
    ipcMain.handle('shells:detect', (event) => {
      if (!fromGateway(event) || process.platform !== 'win32') return [];
      const found = terminals.shells();
      return SHELL_IDS.filter((id) => id !== 'auto').map((id) => ({
        id,
        installed: Boolean(found[id]),
      }));
    });
    ipcMain.handle('desktop:notify', (event, request: unknown) => {
      if (!fromGateway(event) || !Notification.isSupported()) return false;
      const parsed = notificationSchema.safeParse(request);
      if (!parsed.success) return false;
      const { title, body, target } = parsed.data;
      // The page plays the chosen sound itself, so the system one stays off.
      const notification = new Notification({ title, body, silent: true });
      shownNotifications.add(notification);
      const forget = () => shownNotifications.delete(notification);
      notification.on('click', () => {
        forget();
        if (!window) return;
        if (window.isMinimized()) window.restore();
        window.show();
        window.focus();
        if (target) window.webContents.send('notification:click', target);
      });
      notification.on('close', forget);
      notification.show();
      if (!window?.isFocused()) window?.flashFrame(true);
      return true;
    });

    // Unified workspace state across open folders, migrating legacy per-project files on first read.
    ipcMain.handle('workspace:load', (event) => {
      if (!fromGateway(event)) return undefined;
      const userData = app.getPath('userData');
      const unified = readWorkspaceState(globalWorkspaceFile(userData));
      if (unified) return unified;
      const activeFolder = getProjects().activePath();
      if (!activeFolder) return undefined;
      return readWorkspaceState(workspaceStateFile(userData, activeFolder));
    });
    ipcMain.handle('workspace:save', (event, state: unknown) => {
      // An acceptance run must leave nothing behind in its profile.
      if (!fromGateway(event) || smokeOutput) return false;
      return writeWorkspaceState(globalWorkspaceFile(app.getPath('userData')), state);
    });

    Menu.setApplicationMenu(
      Menu.buildFromTemplate([
        {
          label: 'File',
          submenu: [
            {
              label: 'Add folder…',
              accelerator: 'CmdOrCtrl+O',
              click: () => void addProjectDialog(),
            },
            { type: 'separator' },
            { role: 'quit' },
          ],
        },
        { role: 'editMenu' },
        {
          label: 'View',
          submenu: [
            { role: 'reload' },
            { role: 'resetZoom' },
            { role: 'zoomIn' },
            { role: 'zoomOut' },
            { role: 'togglefullscreen' },
          ],
        },
        {
          label: 'Help',
          submenu: [
            {
              label: 'DaveCode on GitHub',
              click: () => void shell.openExternal('https://github.com/DMRLZZ/DaveCode'),
            },
          ],
        },
      ]),
    );
    window.on('focus', () => window?.flashFrame(false));
    window.once('ready-to-show', () => {
      if (!smokeOutput) window?.show();
    });

    try {
      const child = await withRetry(
        () => startWorkspace(),
        (failure) => logStartup(`retrying after ${failure.message}`),
      );
      if (child) {
        child.once('exit', () => {
          if (backend !== child || shuttingDown) return;
          backend = undefined;
          gateway = undefined;
          dialog.showErrorBox(
            'Workspace stopped',
            'The local service stopped unexpectedly. Restart DaveCode to resume.',
          );
        });
      }
      if (!smokeOutput && window && !window.isVisible()) window.show();
    } catch (error) {
      const failure = asStartupError(error, 'backend');
      logStartup(`failed: ${failure.message}`);
      checkpoint('project-start-failed');
      await stopBackend();
      if (smokeOutput) {
        console.error(`Desktop startup failed: ${failure.message}`);
        app.exit(1);
        return;
      }
      dialog.showErrorBox('Could not start DaveCode', startupMessage(failure, startupLogFile()));
      app.exit(1);
      return;
    }

    const smoke = process.env.DAVECODE_DESKTOP_SMOKE_DIR;
    if (smoke) {
      try {
        if (!gateway || !window) throw new Error('no_gateway');
        await verifyWindow(window, gateway, token, smoke);
        await stopBackend();
        app.exit(0);
      } catch (error) {
        console.error(
          'Desktop acceptance failed:',
          error instanceof Error ? error.message : 'unknown',
        );
        await stopBackend();
        app.exit(1);
      }
      return;
    }
  });

  app.on('before-quit', (event) => {
    if (shuttingDown) return;
    event.preventDefault();
    if (!closeConfirmed && !smokeOutput && terminals.size > 0 && window && !window.isDestroyed()) {
      // Trigger the same confirmation flow as clicking the window close button.
      window.close();
      return;
    }
    shuttingDown = true;
    void stopBackend().finally(() => app.exit(0));
  });
}

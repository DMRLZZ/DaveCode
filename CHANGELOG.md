# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project adheres to
[Semantic Versioning](https://semver.org/).

## [Unreleased]

## [0.10.0] - 2026-12-02

This release turns the desktop app into a focused studio: it opens straight on your folders,
works in any folder with or without git, lets the lead agent pick the right agent for each part
of an objective, and makes it hard to lose a running session by accident.

### Added

- **Orchestrate without git.** A new `direct` workspace mode runs tasks one after another inside
  the project folder and records the files each one changed from a content snapshot; no
  `git init`, branch or commit needed. `auto` (the default) uses worktrees in a git repository
  with at least one commit and falls back to `direct` everywhere else. In a git repository the
  bar switches between **Local** and **Worktree**.
- **Automatic agent choice.** The planner knows what Claude Code, Codex and Antigravity are each
  good at, decides on its own whether an objective needs one task or several, and every task
  card shows why that agent got it, with a button to open that agent in an interactive
  terminal.
- **Several folders at once.** Open two or more projects with **+** or `Ctrl+O` without
  restarting the backend or closing a terminal. `/api/orchestrator/*` and `/api/changes/*` take
  `?project=<id>`.
- **Back where you left.** The app reopens on your folders, sessions and splits, with no welcome
  page, `.davecode/` prompt or sign-in screen.
- **Settings in the workspace**, in a modal, and one **+** menu per folder for every session kind.

### Changed

- The desktop app no longer shows the dashboard pages, Connections, the Chats tab, the first-run
  setup or the large **New Claude Code** button. The terminal version and `davecode app` are
  unchanged.
- New desktop workspaces start orchestrator runs in **Local** mode (agents edit the folder
  directly) with **Full access** (agents may run builds, installs and tests with your
  permissions). Switch to **Worktree** and **Edit only** in the bar; the choice is remembered.
- Notifications fire only after you send something to a pane (Enter) and the agent then works
  for a while: start-up banners, resizes, readline bells and window titles split across output
  chunks no longer raise false alarms.

### Fixed

- Mouse Back/Forward buttons, trackpad swipes and back shortcuts could navigate away from the
  workspace and kill every terminal.
- Closing the window with sessions running now asks first, and a pane with a live agent needs a
  second click (**Close?**) to close.
- Pane and orchestrator worktree folders are keyed case-insensitively on Windows; folders made
  by 0.9.0 and older are still found, so unmerged isolated panes survive the upgrade.
- Direct runs keep the list of files a failed or cancelled task had already changed; a removed
  folder releases its services; a terminal for an unknown project id is refused.

## [0.9.0] - 2026-11-17

This release adds a first-run setup, every major CLI agent, a chat mode with diffs, and the
comfort of a terminal app: themes, light mode, your shell, right-click paste and notifications.

### Added

- **First-run setup** in five steps: terminal or chat, default agent and YOLO mode, color mode
  and terminal theme, the Windows shell and right click, notifications and their sound. All of
  it lives in **Settings → Workspace** too. Finishing opens the chosen agent.
- **Every CLI agent.** Besides Claude Code, Codex and Antigravity: OpenCode, Gemini CLI, GitHub
  Copilot, Qwen Code, Cursor CLI, Amp, Aider and Crush. The ones installed are found on PATH and
  listed first.
- **YOLO mode**: agents start with their own flag to work without asking, checked against each
  CLI's help. Shown as a YOLO tag in the sidebar.
- **Chats**: a conversation with Claude Code, Codex or Antigravity that continues the agent's own
  session, with each step, the reply and the exact diff of what every turn changed.
  `/api/chat/*`, `chat.*` events.
- **Thirteen terminal themes** (one for dark mode, one for light mode) and a **light mode** for
  the whole workspace.
- **Shell choice on Windows**: Windows PowerShell, PowerShell 7, Command Prompt, Git Bash or WSL.
- **Right click** copies or pastes like Windows Terminal, or opens a menu.
- **Notifications** with a choice of sound when an agent finishes or asks for you, a chat answers
  or an orchestrator run ends. A finished session also gets a dot in the sidebar.

### Fixed

- The desktop app forgot every page preference on each launch, including **Continue on this
  device**: without a DaveCode account it asked to sign in every time.
- CI never ran the UI's own tests; the root test command now does.

## [0.8.0] - 2026-11-16

This release rebuilds the desktop workspace around a sidebar of sessions and panes you can
split, rename, maximize and minimize, and turns the orchestrator from a side panel into a thread
where every agent's work is on screen.

### Added

- **Session sidebar.** The project, every session with its state, and every orchestrator run.
  Rename a session by double-clicking its name (or F2), minimize it (it keeps running) and
  close it from there. Hide the sidebar with `Ctrl+Shift+B`.
- **Tiling panes.** Split any pane to the right or downwards without resizing the others, drag
  any border, maximize one pane and swap which one is maximized, even them out. Shortcuts:
  `Ctrl+Shift+D` and `Ctrl+Shift+E` split, `Ctrl+Shift+Enter` maximizes, `Ctrl+Shift+M`
  minimizes, `Ctrl+Shift+W` closes. A split opens a shell in the same folder, also inside an
  isolated worktree.
- **Orchestrator thread.** A run shows your objective, the plan as a list of tasks and one live
  card per agent, all visible at once, each with what the agent reads, edits and runs, its
  summary, changed files and branch. The view no longer hides the terminals: both keep running.
- **Kept transcripts.** What each agent printed is stored with its run and served by
  `GET /api/orchestrator/runs/:id/output`, so a run opened later, or after restarting the app,
  still shows what happened. `orchestrator.output` events carry a `seq` to line up with it.
- **Access for a run** (`access`, `--full-access`, the **edits only / runs commands** button).
  With **runs commands**, Claude Code may run shell commands such as your tests, and Codex gets
  network access in its sandbox, both with your own permissions. The default stays **edits
  only**.
- **The workspace comes back.** Each project reopens with its sessions, their names, the pane
  layout and sizes, what was minimized, the sidebar and the access choice. The terminals start
  fresh; nothing typed in them is stored.
- **Send to one pane.** "Send to panes" can target only the pane you are in. The message box
  takes several lines (`Shift+Enter`).
- **Signing, when certificates exist.** The installers are signed and the macOS app notarized
  when CI has the certificates; without them the build is unchanged.
  [docs/SIGNING.md](docs/SIGNING.md) explains the download warning and what removes it.

### Fixed

- An agent that was cut off at the end of its task (a dropped connection, a CLI that died) lost
  all its work and the task failed. It is now started once more in the same worktree, which
  still holds what it wrote. Signed-out agents, quota and rate limits are not retried.
- With **edits only**, Claude Code kept retrying shell commands that are always refused in a
  headless run, wasting minutes per task. It is now told up front and names the command to
  verify with instead.
- Codex's activity showed the shell it used (`"C:\…\powershell.exe" -Command 'npm test'`)
  instead of the command (`npm test`).
- Agents' replies were full of links and paths into their temporary worktree. They are now
  relative to the task's folder.
- The planner's card showed its raw JSON reply; it shows the list of tasks.

### Changed

- The orchestrator's side panel and its History list are gone; runs live in the sidebar.
- The fixed pane grid is gone: new panes still land where the grid would have put them, but
  every border can be moved.

## [0.7.1] - 2026-11-09

### Fixed

- The DaveCode chat no longer prints a long reply over and over while it streams. A reply taller
  than the terminal or pane is shown by its last lines until it finishes, then in full.
- The chat knows what DaveCode is. It used to send no context at all, so asked "how does
  DaveCode work?" the model said it had no documentation and guessed.
- Chat replies through Claude Code cost far fewer tokens. Claude Code ran with all its tools and
  MCP servers, which the chat never used: a one-word reply read about 34k tokens of context,
  and now about 3k. Set `nativeTools: true` on a `claude-cli` account to keep them.

### Added

- [A user guide](docs/GUIDE.md): the workspace, Orchestrate, isolated panes and the Changes
  panel, the chat, terminal commands, what each part costs, and troubleshooting.

## [0.7.0] - 2026-11-08

This release adds isolated panes and a changes review, so you can run several agents on the
same project and ship their work without leaving DaveCode.

### Added

- **Isolated panes.** Turn on **Isolated** in the workspace bar and every new pane gets its own
  copy of the repository (a git worktree) on its own branch. Claude Code, Codex and Antigravity
  can work side by side without touching each other's files. The pane header shows its branch
  and how many lines it changed.
- **Changes panel.** The new button in the bottom bar opens a review of the project and of every
  isolated pane: changed files, a line-numbered diff, and one button to **Commit**, **Commit &
  push** or **Commit, push & open a pull request** (draft optional). A pull request from `main`
  first moves the work to a new branch named after it.
- **Commit messages written for you.** DaveCode suggests a Conventional Commits message and pull
  request text from the changed files, or asks Claude Code, Codex or Antigravity to write them
  from the diff, using your own subscription.
- **Merge a pane back.** Merge an isolated pane's branch into your checkout with one click; a
  conflicting merge is cancelled and the files are named. Removing a pane's workspace keeps its
  branch.
- `/api/changes/*` routes for all of the above.

## [0.6.1] - 2026-11-07

### Fixed

- macOS no longer reports the downloaded app as damaged. The app was published without a valid
  signature; it is now signed ad hoc, so the first launch only asks you to confirm it under
  **System Settings → Privacy & Security → Open Anyway**. CI checks the signature of the app
  inside the DMG.

## [0.6.0] - 2026-11-07

This release adds the DaveCode orchestrator.

### Added

- **Orchestrator.** Type one objective in the workspace bar and DaveCode splits it across the
  agents you already use: Claude Code, Codex and Antigravity. A lead agent you choose plans the
  work, each task runs in its own copy of the repository (a git worktree) at the same time as the
  others, and the results are merged into a `davecode/run-<id>` branch. Your files do not change
  until you press **Apply**. It uses your own subscriptions; DaveCode adds no model of its own.
- The orchestrator panel shows the plan, each task's live activity, the changed files and the
  outcome, with Cancel, Apply and a history of runs.
- `davecode orchestrate "<objective>"` does the same from the terminal, with `--planner`,
  `--agents`, `--max-tasks`, `--apply`, `--list` and `--apply-run`.
- `/api/orchestrator/*` routes and `orchestrator.run` / `orchestrator.output` live events.

### Changed

- The desktop installer writes 335 files instead of 9,292, so installing and the first launch are
  much faster. The local service and the CLI are now bundled.

## [0.5.3] - 2026-11-06

### Fixed

- When a project cannot open, the desktop app now retries once and then says what failed. The
  dialog shows the reason and where the log is, instead of always blaming folder permissions.
- The desktop app waits up to two minutes for the workspace to start, so a slow first launch no
  longer fails after 30 seconds.
- A startup failure can no longer lose its reason when the local service exits right after it.

## [0.5.2] - 2026-11-06

This release makes signing in work in the desktop app.

### Fixed

- Signing in works in the desktop app, `davecode app` and the local dashboard. Google, GitHub and
  email now use your DaveCode account in the browser, the same one as `davecode login`. Before,
  those buttons could only reply that sign-in was not enabled.
- If you are already signed in with `davecode login`, the desktop app opens straight on your
  terminals instead of asking again on every launch.

### Added

- `/api/account` routes on loopback gateways, plus a sign-out button for the account.

## [0.5.1] - 2026-11-05

Upgrade from 0.5.0 as soon as you can: this release contains security fixes.

### Fixed

- Signing up again with an email you have not confirmed yet no longer swaps its password: each
  confirmation link carries the password chosen with it, and only the newest link works.
- Signing in with Google or GitHub to an email that was registered but never confirmed now
  removes that unconfirmed password, so only the provider can sign in. Confirmed email accounts
  keep their password.
- The hosted email sign-in and sign-up form works in Chrome again, including the final redirect
  back to the terminal.
- Two `davecode` processes refreshing the account session at the same time no longer sign you
  out. A short lock and a 30-second grace period handle the overlap, and a rate-limited or
  failing refresh keeps you signed in.
- Unfinished gateway sign-ins can no longer fill the pending list and block the owner from
  signing in.
- The gateway now decides whether a request needs the token from the route that matched, so
  every spelling of a path (encoded characters, doubled slashes, other letter case, trailing
  slashes) is treated the same. Only the sign-in routes and the dashboard's files are public.
- The gateway checks the `Host` header on loopback and rejects `/api` writes that come from an
  unexpected `Origin`. All `POST /api` requests must now send `Content-Type: application/json`
  (the dashboard and CLI already do).
- The Vite dev server origin is trusted only in dev mode instead of by default.

### Security

- A repository's `.davecode/config.json` can no longer set the server address, port or auth
  token, `experimental.*` opt-ins, the judge endpoint, or the runner's allowed commands and Claude
  Code tools. These keys are now ignored with a warning (behaviour change: a project config that
  set them no longer has any effect; put them in `~/.davecode/config.json` or use `DAVECODE_*`
  variables). See docs/CONFIG.md.
- The HTTP API only accepts a short list of account `config` keys per provider (`baseUrl`,
  `models`, `defaultModel`, `includeUsage`). `binaryPath` and `binaryArgs` can no longer be set
  through the API (behaviour change: the dashboard no longer has a CLI binary field; use
  `davecode accounts add --binary-path`, which writes to the local database).
- Changing or removing the `baseUrl` of an account that already stores a secret now requires
  sending the secret again in the same request, so a saved key is never sent to a different
  address.

### Deploy notes

- Run `packages/auth-worker/migrations/0001_verification_password.sql` on the accounts database
  before deploying the auth worker.

## [0.5.0] - 2026-11-04

### Added

- Desktop terminal panes: real terminals running a shell, Claude Code, Codex, Antigravity or
  DaveCode in the project, side by side, using the logins those CLIs already have. One bar sends
  a message to every agent. The panes keep running on other pages.

### Changed

- The desktop app opens on its terminals and reopens the last project on launch.
- The desktop acceptance test types a command and requires its output on screen.

## [0.4.0] - 2026-10-29

### Added

- Desktop installers for Windows (NSIS `.exe`, Start menu and desktop shortcuts), macOS
  (Apple silicon `.dmg`) and Linux (x64 AppImage), each built and acceptance-tested on its own
  platform, with stable names under `releases/latest/download/`. Unsigned preview builds.
- `/connect` in the chat: pick Claude Code, Codex or Antigravity and run its official login
  (the chat closes for it and reopens), then choose a model. `/model` opens a picker (arrows or
  a number). `/status` shows the model and whether each agent is ready or needs to sign in.
- The website at davecode.app: monochrome, the bird mark, download buttons for the visitor's
  system, served from Cloudflare.
- First-run setup when `davecode` starts: the wordmark, a theme choice (dark, light or
  match the terminal), sign-in to a DaveCode account, then the first agent (Claude Code, Codex
  or Antigravity) with its official login and a model. Later runs only ask to sign in again.
- DaveCode accounts: `davecode login|logout|account` and `/login`, `/logout`, `/account` in the
  chat. Sign-in happens in the browser on the hosted page at auth.davecode.app (Google, GitHub
  or email, including account creation); the CLI only listens on 127.0.0.1 for the final
  PKCE redirect; the session is stored encrypted with the
  keyring master key and refreshed before it expires. The service is
  `packages/auth-worker`, a Cloudflare Worker with D1 at `auth.davecode.app`
  (override with `DAVECODE_ACCOUNT_URL`). The sign-in page only offers enabled methods.
- Antigravity (`antigravity-cli`): drives Google Antigravity's `agy` headless mode. First run
  offers Claude Code, Codex and Antigravity, with Antigravity's models read from `agy models`.
- The bird logo in the terminal, the sign-in page, the dashboard, favicons and desktop icons,
  from masters in `assets/brand/`. The UI is monochrome: no orange accent.
- Numbered menus: pressing an option's number picks it.
- First npm publication: `@dmrlzz/davecode@0.3.0`.
  Install with `npm install -g @dmrlzz/davecode`. The command remains
  `davecode`; npm rejected the unscoped package name for similarity to an existing package.
- Goal mode: `davecode goal "<objective>"` (`--dry-run`, `--max-rounds`, `--max-tasks`,
  `--max-tokens`), `davecode goals list|show|cancel`, `GET/POST /api/goals`,
  `GET /api/goals/:id`, `POST /api/goals/:id/cancel`, `goal.updated` / `goal.log` events and a
  Goals view in the dashboard with a live agent log (simulated in mock mode). A planner turns the
  objective into role-based tasks (zod-validated JSON), `artifact` tasks write markdown to
  `.davecode/goals/<goal-id>/`, `code` tasks run through the autonomous runner, and a reviewer
  re-plans. Bounded by `goal.maxRounds`, `maxTasks`, `maxTokens` and `maxTaskAttempts`.
  Outbound actions (email, posting, payments, sign-ups, deployments) are always turned into
  drafts for a human.
- Workspace lock shared by the runner and goal mode so they never edit the tree at the same time.
- Subscription details per account (`Account.subscription`: plan, price, paid and renewal dates),
  entered by hand with `davecode accounts plan <id>` or the dashboard; DaveCode never reads billing
  pages.
- Provider-reported limits: rate-limit headers and "usage limit reached… resets at" errors are
  captured, and accounts reported as exhausted are skipped until the reset time.
- Budget: `GET /api/budget`, `davecode budget [--context]` and a dashboard budget panel showing
  the remaining share of each account's tightest limit, renewal countdowns and availability. The
  compact budget summary is added to runner and goal agent prompts.
- `gemini-cli` provider: the official Gemini CLI with "Login with Google", isolated per account
  through `GEMINI_CLI_HOME`.
- Connect subscription: `davecode accounts connect <id> [--check]`,
  `GET /api/accounts/:id/connection`, `POST /api/accounts/:id/connect` and a connection panel
  with a **Connect subscription** button in the dashboard's account sheet. It runs the vendor's
  official sign-in (`claude auth login`, `codex login`, Gemini CLI) inside the account sandbox;
  DaveCode never sees the password or the tokens. On a loopback gateway the button opens a
  terminal on that machine (`davecode accounts login <id> --hold`); otherwise it shows the command.
  Connection status comes from the vendor CLI's status command and never includes credentials.
- `davecode doctor` checks for the Gemini CLI.

### Changed

- `davecode accounts login` runs `claude auth login` for Claude Code accounts (was the
  interactive `claude` session) and prints the connection status afterwards.
- Chat TUI: `/` opens a command menu navigated with ↑/↓ (Enter runs, Tab fills, Esc closes).
  The banner shows only the version and project folder; the status line no longer prints the
  gateway URL, port or a zero failover count, and reports the connection only when unhealthy.
- The terminal theme is monochrome: emphasis is bold text instead of a teal accent.

### Fixed

- A CLI agent whose login expired now says how to sign in again (`/connect`, or
  `davecode accounts login <id>`) instead of repeating the vendor's "Run /login", and
  "No available account" is replaced by that instruction. Claude Code reporting only a global
  login no longer counts as connected, so setup signs it in for DaveCode.
- The Windows installer shipped the bundled gateway without its `node_modules`
  (electron-builder drops them from `extraResources`), so opening a project failed. They are
  now copied in after packing, and the packaged acceptance check covers it.

- Gemini CLI eligibility failures (`IneligibleTierError` / `UNSUPPORTED_CLIENT`) now map to
  an actionable `auth` provider error. Live Codex and Claude adapter verification is recorded
  in `docs/PROVIDER-VERIFICATION.md`; Gemini's backend rejected CLI 0.65.0 after Google login.
- The dashboard's add-account sheet stored the CLI binary override as `config.binary`; it now
  uses `config.binaryPath`, which the adapters read.

### Known limitations

- Claude Code on Windows and Linux can fall back to the global `~/.claude` login, so those
  accounts are not isolated; the connection check reports it.
- Gemini CLI 0.65.0 was tested against a real install. Google sign-in succeeded, but the
  backend rejected it with `UNSUPPORTED_CLIENT`; successful live completion remains pending.

## [0.2.0] - 2026-10-06

First version validated end to end against a real (local, free) model: the autonomous runner
implemented, tested and merged a task on its own with `qwen3:8b` through Ollama.

### Added

- `davecode` is a standalone npm package: `@davecode/core` and `@davecode/server` are bundled in
  and the dashboard ships inside `dist/dashboard`.

- Dashboard: New task and edit sheets (dependency multi-select that cannot pick the task itself or
  create a cycle), status actions (Start, Mark done, Mark failed, Reopen), Run now, confirmed delete,
  and a Routes editor (add, remove, rename, reorder targets, pin accounts, default route). Both work
  in mock mode.
- `PUT /api/routes`: replace the route list and default route. Persisted to the global
  `config.json` (other keys preserved, atomic, locked) and applied to the live engine config
  immediately (`Engine.updateRouting`, `writeGlobalRouting`).
- Task graph editing: `POST /api/tasks`, `PATCH /api/tasks/:id` and `DELETE /api/tasks/:id`
  through `ProjectBrain` (lock, validation, cycle paths in the `cycle` error, status
  transitions, `has_dependents` refusal), the `task.removed` event, optional write methods on
  `BrainSource` (`501 brain_read_only` without them) and `ProjectBrain.createTask/removeTask`.
- Targeted runs: `runOnce({ taskId })` and `start({ taskId })` on the autonomous runner,
  `davecode run --task <id>` (replacing the "can only confirm the runner's pick" check) and an
  optional `{ "taskId" }` body on `POST /api/runner/start`. A task that cannot run is refused with
  `task_not_found` (404), `task_not_runnable` or `task_blocked` (409, naming the dependencies).

### Fixed

- Client cancellations (closed connection, Esc in the TUI) no longer put the account in cooldown;
  they are recorded with the new `cancelled` usage status.
- The builtin executor rejects a `finish` without any file written (once per pass) and logs why
  a tool call failed.
- `run_command` accepts a whole command line such as `node --test` in `command`.
- `write_file`/`edit_file` repair double-escaped newlines sent by small models.
- `/api/runner/*` forwards `RunnerError` codes in 409 responses.

## [0.1.0] - 2026-10-06

First release: every phase of the [specification](docs/SPEC.md) is implemented.

### Added

- pnpm monorepo with `core`, `server` and `cli` packages, strict TypeScript, Biome and Vitest.
- Shared domain contracts, `ProviderError` failover classification and the typed `EventBus`.
- zod configuration schema with ToS-sensitive features disabled by default.
- Architecture, HTTP API and specification documents.
- Dual-brain context system: task graph DAG resolver with cycle paths and status transitions,
  `ProjectBrain` (STATE.md section helpers, atomic writes, lock file, `task.updated` events),
  `GlobalBrain` markdown notes, `buildTaskContext` with budgeted truncation and the master
  `DAVECODE_SYSTEM_PROMPT`.
- Provider adapters in `@davecode/core`: `openai`, `openai-compatible`, `anthropic`, `gemini`,
  `claude-cli` (per-account `CLAUDE_CONFIG_DIR`), `codex-cli` (per-account `CODEX_HOME`) and an
  experimental driver-injected `gemini-web`, all translating to the OpenAI wire format with
  uniform `ProviderError` mapping, plus the `createProviders()` registry.
- MIT license, contributing guide, code of conduct, security policy and CI.
- Layered config loader (defaults, global, project, `DAVECODE_*` env) with file-specific errors.
- SQLite storage (WAL, versioned migrations) with account, usage and audit repositories.
- AES-256-GCM keyring for account secrets with a per-install master key.
- Per-account sandboxes for CLI providers (`CLAUDE_CONFIG_DIR`, `CODEX_HOME`) and isolated
  Chromium profiles for experimental browser providers (`playwright-core` optional).
- Token estimation with `js-tiktoken` (`o200k_base`) and a chars/4 fallback.
- Sliding-window quota engine (1 m, 5 h, 24 h) and a SQLite-backed usage tracker.
- Router with quota-aware weighted balancing, backpressure, 5 h quota shift, per-account
  circuit breaker and hot failover (streams fail over only before the first chunk).
- `createEngine()` composition root wiring config, storage, identity, quotas and the router.
- Fastify gateway: OpenAI-compatible `/v1` (JSON + SSE), the full `/api` surface, live
  `/api/events`, bearer auth, CORS for the Vite dev server and optional dashboard hosting.
- `@davecode/ui` web dashboard (Vite, React 19, Tailwind CSS v4): overview with live token burn
  and quota pressure, accounts (add/edit with write-only secrets, gemini-web Terms-of-Service
  gate), traffic with inline failover chains, routes, task graph DAG/board/list with the project
  brain, runner control with a live log console, settings, command palette and keyboard
  shortcuts. Dark by default with a light theme.
- Typed client for every `/api` endpoint plus an `/api/events` stream with backoff reconnects,
  and a realistic in-browser mock mode (`?mock=1`, `VITE_DAVECODE_MOCK=1`, or automatic when the
  gateway is unreachable).
- Autonomous runner (`AutonomousRunner`, `createRunner`): selects the next ready task, works on
  an isolated `davecode/task-<id>` branch, validates with the configured lint/typecheck/test
  commands, self-repairs up to `runner.maxRepairCycles` with the exact failure output, runs an
  optional judge, then commits (Conventional Commits) and merges `--no-ff` or opens a PR with
  `gh`, updating TASK_GRAPH.json and STATE.md. 24/7 mode with idle polling or `runOnce()`;
  refuses a dirty tree; pause/stop at step boundaries with `AbortSignal` cancellation.
- Executors: the default `builtin` OpenAI tool-calling loop over the router (`list_dir`,
  `read_file`, `write_file`, `edit_file`, `search`, `run_command`, `finish`) with repo path
  confinement and a command allow-list, and opt-in `claude-cli` delegation using the account's
  sandboxed `CLAUDE_CONFIG_DIR`.
- Judges: `none` (default), TypeSafe Jev via the OpenRouter Decisions API (key from
  `OPENROUTER_API_KEY` / `JEV_API_KEY`) and `llm` over your own routes with a zod-validated
  verdict.
- `ProjectBrainSource` adapter for the gateway; `pnpm dev` exposes the project brain and runner.
- `runner.*` config: `executor`, `pullRequests`, `commitBrain`, `commandTimeoutMs`,
  `idlePollMs`, `maxIterations`, `maxTaskTokens`, `allowedCommands` and `claudeCli`.
- `davecode` CLI (commander, lazy-loaded commands): `start` (gateway, dashboard, project brain
  and autonomous runner, with a compact banner, live activity log and clean SIGINT/SIGTERM
  shutdown), `status` (live from `/api/*` or local state, 1m/5h/24h quota bars), `accounts
  list|add|remove|enable|disable|login` plus `add-account` (interactive Ink prompts with masked
  secrets or a flag form for scripts; gemini-web and multi-account rotation gated behind their
  experimental flags with the ToS warning; `login` runs the real `claude`/`codex` in the
  account's isolated config dir), `init` (brain scaffold and `runner.validate` detected from
  package.json), `tasks list|next|add|status`, `config path|show|get` (secrets redacted),
  `doctor` (environment checks with fixes) and `run [--once] [--task <id>]`. Global `--home`,
  `--json`, `--no-color`/`NO_COLOR` and `--version`.
- Chat TUI (`davecode chat`, or bare `davecode` in a terminal) built with Ink 8: streaming
  replies over SSE, multiline input, slash commands (`/model`, `/route`, `/accounts`, `/tasks`,
  `/status`, `/clear`, `/help`, `/exit`), Esc to cancel, Ctrl+C twice to exit and a status line
  with the serving account, failovers, tokens and 5 h quota; starts an in-process gateway when
  none is running.
- Live runner view for `davecode run`: state-machine position, current task, repair cycle
  x/max and a log tail, fed by the in-process event bus or a running gateway's `/api/events`.

[Unreleased]: https://github.com/DMRLZZ/DaveCode/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/DMRLZZ/DaveCode/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/DMRLZZ/DaveCode/releases/tag/v0.1.0

# DaveCode: project state

_Last updated: 2026-12-02_

## Current focus

**v0.10.0 (studio workspace)**: the desktop app opens straight on its folders and panes (no
sign-in, setup, welcome page or `.davecode/` prompt), several folders at once, orchestrator
`direct`/`auto`/`isolated` modes with automatic agent choice and a per-task `rationale`,
navigation and close guards, and notifications armed only by the user's own submission.

## In progress

- Code-signing certificates for the Windows and macOS installers. The build signs and notarizes
  when CI has them (`docs/SIGNING.md`); none exists yet, so downloads are still warned about.
  That path has never run with a real certificate.
- Orchestrator follow-ups: API-model leads through the router, and running a task in a visible
  terminal pane instead of headlessly.

## Done

- **Foundation** (#1): pnpm monorepo, strict TypeScript, Biome, Vitest, tsup, CI on
  Linux/macOS/Windows, shared contracts, config schema, OSS docs.
- **Phase 1** (#9): layered config loader, SQLite (WAL) storage, AES-256-GCM keyring,
  per-account sandboxes, Chromium profiles.
- **Phase 2** (#7, #10): provider adapters, sliding-window quota engine, hot-failover
  router with circuit breaker, OpenAI-compatible gateway with dashboard API and SSE.
- **Phase 3** (#6): task graph DAG resolver, project and global brains, task context builder.
- **Phase 4** (#13): autonomous runner with builtin and claude-cli executors, validator,
  repair cycles, git flow and optional judge (none / TypeSafe Jev / LLM).
- **Phase 5** (#11, #14): web dashboard and the `davecode` CLI with the chat TUI and runner view.
- **Contract hardening** (#12): SSE ids with `Last-Event-ID` resume, `Account.hasSecret`.
- **v0.2.0** (#16–#18): standalone package, task/route editing, targeted runs, and fixes found by
  running against real local models (cancellations, empty finishes, double-escaped edits).
- **v0.3.0 / Workspace Preview**: goal mode, per-account subscription plans and budget,
  `ConnectionChecker` and official vendor CLI login flows, conversational workspace UI, and
  first npm publication (`@dmrlzz/davecode`).
- **v0.4.0** (#35–#46): bird logo and monochrome design system across terminal, web and desktop;
  Antigravity (`antigravity-cli` via `agy`) adapter and first-run onboarding; DaveCode accounts
  on Cloudflare Workers + D1 (`packages/auth-worker`); `/connect`, `/model` and `/status` pickers
  in the chat TUI; Windows, macOS and Linux desktop installers in GitHub Releases; npm Trusted
  Publishing; and `davecode.app` hosted on Cloudflare Workers (`site/`).

- **Desktop sign-in**: the app uses the DaveCode account from `davecode login` through
  `/api/account`, and the packaged smoke test requires the sign-in screen to be on offer.
- **Orchestrator** (v0.6.0): `packages/core/src/orchestrator/` (planner, scheduler, headless
  runners, git worktree workspace), `/api/orchestrator/*`, `davecode orchestrate` and the
  workspace panel. Verified live with Claude Code and Codex in the packaged app.
- **Changes review** (v0.7.0): `packages/core/src/changes/` (worktrees under
  `<home>/panes/<key>/<id>`, status, patch, suggestion, ship = branch → commit → push → `gh pr
  create`, merge, remove), `/api/changes/*`, the **Isolated** toggle and the Changes panel in the
  desktop workspace. Verified live in the dev desktop app via CDP (isolated shell pane, diff,
  Claude Code writing the message, merge, push).
- **Workspace** (v0.8.0): `packages/ui/src/lib/layout.ts` (tree of splits), `workspace.ts`
  (sessions reducer), `SessionSidebar`, `Pane`, `RunThread`. Orchestrator runs have an `access`
  (`edit` or `full`), retry a cut-off task once, and keep a transcript per run
  (`/api/orchestrator/runs/:id/output`). Verified live in the dev desktop app via CDP: splits,
  border drag, rename, minimize, maximize, send to panes, and a 3-agent run (3 of 3 tasks) whose
  output survived a restart.
- **Setup and chats** (v0.9.0): `packages/desktop/src/{preferences,agents,shells}.ts` (app-kept
  preferences, agent registry with YOLO flags, Windows shells), `packages/ui/src/routes/onboarding/`,
  `packages/core/src/chat/` (headless turns that resume the agent's own session; per-turn diff from
  `git stash create`), `/api/chat/*`. Verified live: the setup end to end (Codex with YOLO in Git
  Bash, light mode, GitHub Light theme), right-click paste, a pane notification, a restart that
  remembered everything, and a Claude Code chat that created a file, showed its diff and remembered
  it in a follow-up.
- **Studio workspace** (v0.10.0): `packages/core/src/orchestrator/direct.ts` (content
  snapshots for runs without git), planner agent profiles, `packages/desktop/src/projects.ts`
  (persistent multi-folder list, `?project=<id>` on `/api/orchestrator/*` and `/api/changes/*`),
  `SettingsModal`, and `projectKeyDir` in `packages/core/src/paths.ts` (Windows folder keys are
  lower-cased; 0.9.0 folders are still found). The desktop no longer mounts the dashboard,
  onboarding or Chats (`Onboarding.tsx` and `ChatView.tsx` are unused). Audited by three QA
  agents (core, desktop/server, UI) before release.
- **Desktop terminals**: real PTY panes (`@lydell/node-pty` + xterm.js) for a shell, Claude Code,
  Codex, Antigravity and DaveCode; the desktop opens on them and reopens the last project.

## Blockers

None.

## Known limitations

- Desktop panes use the vendor CLIs' global logins, not DaveCode's per-account sandboxes.

- npm installation uses `npm install -g @dmrlzz/davecode`; the unscoped name is unavailable.
- Desktop installers are not vendor-signed (Windows SmartScreen asks to confirm; the macOS app is
  signed ad hoc, so Gatekeeper asks for Open Anyway in Privacy & Security on first launch). Only
  certificates remove this: Apple Developer Program for macOS; SignPath Foundation, Azure
  Artifact Signing or a CA certificate for Windows.
- With `access: edit` Claude Code runs no shell command in orchestrator tasks; `full` (the
  desktop default since 0.10.0) lets it, with the user's own permissions and no sandbox.
- Restored sessions start fresh: the app brings back their names, panes and folders, not what
  ran in them (an agent starts a new conversation).
- Codex CLI, Claude Code and Antigravity (`agy`) passed live adapter completion checks on Windows.
- Gemini CLI 0.65.0 completed official Google OAuth in an isolated home, but Code Assist rejected
  the client with `UNSUPPORTED_CLIENT`. Use `antigravity-cli` (`agy`) or a Gemini API key instead.
- Claude Code on Windows and Linux can fall back to the global `~/.claude` login even with
  `CLAUDE_CONFIG_DIR` set; the connection check reports that case.
- The dashboard's Connect button can only open a terminal when the gateway is bound to loopback;
  remote gateways get the command to run instead.

- Remote control from a phone or browser (T3 Code has it) is not built yet.

## Decisions log

| Date | Decision |
| :--- | :------- |
| 2026-10-06 | Node ≥ 22.12 + pnpm monorepo; `better-sqlite3`; Fastify; Ink TUI + Vite/React dashboard |
| 2026-10-06 | ToS-sensitive features (`gemini-web`, multi-account rotation) ship behind `experimental.*` flags, off by default |
| 2026-10-06 | Judge defaults to deterministic checks (free). TypeSafe Jev is optional and paid |
| 2026-10-06 | MIT license; English for code, docs and commits |
| 2026-10-06 | Stay on TypeScript 5.x: TS 7 (native port) lacks the compiler API used by tsup's dts build |
| 2026-10-06 | `context_length` errors fail over without cooling the account down (the prompt is at fault) |
| 2026-10-15 | Goal mode never performs outbound actions; such tasks become draft artifacts (deterministic guard) |
| 2026-10-15 | Subscription details are entered by hand; DaveCode never scrapes billing pages |
| 2026-10-15 | Subscriptions connect only through the vendor CLI's official login; no passwords, no token reuse, no Antigravity |
| 2026-10-15 | The gateway's Connect endpoint delegates to an injected launcher, only on loopback binds |
| 2026-11-08 | T3 Code (MIT) is a reference for concepts only; DaveCode writes its own code and keeps real terminal panes |
| 2026-11-08 | Shipping never force-pushes; a failed step is reported in `steps`, not as an HTTP error |
| 2026-11-16 | Orchestrator runs default to `access: edit`; running commands unsandboxed (`full`) is the user's explicit choice per run |
| 2026-11-16 | A split opens a shell in the pane's folder; other session kinds are opened from the sidebar |
| 2026-11-16 | Signing is driven only by CI secrets; a build without them is identical to the unsigned build |
| 2026-11-17 | Preferences live in the desktop app's data folder: the page's own storage changes origin every launch |
| 2026-11-17 | YOLO flags come only from the app's registry, checked against each CLI's help; agents without one keep their settings |
| 2026-12-02 | Desktop runs default to `direct` mode and `full` access; worktrees and edit-only are one click away and remembered |
| 2026-12-02 | The desktop app needs no DaveCode account; the terminal version keeps sign-in |
| 2026-11-17 | Chats run in the project checkout, not a worktree; each turn's diff is computed from a `git stash create` snapshot |

## Activity log

- 2026-10-06: v0.1.0 release prepared; task graph updated through `davecode tasks status`.
- 2026-10-06: v0.1.0 tagged and published as a GitHub release.
- 2026-10-06: first autonomous success on a free local model (qwen3:8b); v0.2.0 released.
- 2026-10-15: goal mode, plans/budget and Connect subscription implemented on
  `feat/goal-mode-subscriptions` (not merged).
- 2026-10-22: workspace preview published from main; landing active at `davecode.app`,
  preview tarball installation verified, and release CI passed on Linux, macOS and Windows.
- 2026-10-29: v0.4.0 released (`@dmrlzz/davecode@0.4.0` on npm, desktop installers on GitHub
  Releases, `davecode-auth` and `davecode-site` deployed on Cloudflare Workers).
- 2026-11-05: v0.5.1 prepared with the security fixes from #53–#56; the `davecode-auth` migration
  and worker went live first.
- 2026-11-06: v0.5.2 prepared with the desktop sign-in fix from #58; the hosted account service
  did not change.
- 2026-11-06: v0.5.3 prepared: the desktop app explains startup failures, retries once and keeps
  a log. The cause of one failed launch on 0.5.2 is still unknown.
- 2026-11-07: v0.6.0 prepared: orchestrator, a runtime bundled into 335 files (#61), and `main`
  protected (pull requests and the four CI checks required, also for admins).
- 2026-11-07: v0.6.1 prepared: the macOS app is signed ad hoc; unsigned, a downloaded copy was
  reported as damaged.
- 2026-11-08: v0.7.0 prepared: isolated panes and the Changes panel.
- 2026-11-09: v0.7.1 prepared: the chat no longer reprints streaming replies, knows what DaveCode
  is, and runs Claude Code without tools or MCP (about 3k context tokens a reply, not 34k);
  docs/GUIDE.md added.
- 2026-11-16: v0.8.0 prepared: session sidebar, tiling panes, orchestrator thread, run access,
  one retry for cut-off tasks, kept transcripts, and signing that turns on when CI has
  certificates. A live run before the change finished 2 of 3 tasks (Antigravity lost its work to
  a dropped connection; Claude Code was refused `npm test` five times); after it, 3 of 3.
- 2026-11-17: v0.8.0 released (GitHub and npm). v0.9.0 prepared: first-run setup, twelve agents,
  YOLO mode, chats with diffs, themes and light mode, Windows shell choice, right click,
  notifications.
- 2026-11-17: v0.9.0 released (GitHub and npm).
- 2026-12-02: v0.10.0 prepared: studio workspace, orchestration without git, automatic agent
  choice, several folders, navigation and close guards, exact notifications.

# DaveCode guide

DaveCode runs the coding agents you already pay for (Claude Code, Codex and Antigravity) side by
side, on your machine, and coordinates them. It adds no model of its own: every reply and every
change comes from your own subscriptions or API keys.

This guide covers what you can do with it and what each part costs. For the HTTP API see
[API.md](API.md); for the internals, [ARCHITECTURE.md](ARCHITECTURE.md).

## Contents

- [Install](#install)
- [The desktop workspace](#the-desktop-workspace)
- [Settings](#settings)
- [Orchestrate: one objective, several agents](#orchestrate-one-objective-several-agents)
- [Isolated panes and the Changes panel](#isolated-panes-and-the-changes-panel)
- [The DaveCode chat](#the-davecode-chat)
- [Terminal commands](#terminal-commands)
- [What it costs](#what-it-costs)
- [Troubleshooting](#troubleshooting)

## Install

1. Download the desktop app from [davecode.app](https://davecode.app) or the
   [latest release](https://github.com/DMRLZZ/DaveCode/releases/latest), or install the terminal
   version with `npm install -g @dmrlzz/davecode`.
2. Install the agent CLIs you want to use and sign in to each with its own login, once, in any
   terminal: `claude` for Claude Code, `codex` for Codex, `agy` for Antigravity.
   `davecode doctor` shows what is installed and what is missing.
3. The desktop app needs no DaveCode account. The terminal version asks you to sign in to one
   (Google, GitHub or email) the first time; the account only identifies you, and your agent
   logins, keys and code stay on your machine.

Windows and macOS warn about the installers because they are not signed with a vendor
certificate yet; nothing is wrong with the download. On Windows choose **More info → Run
anyway**. On macOS open the app once, then choose **Open Anyway** in **System Settings → Privacy
& Security**. [SIGNING.md](SIGNING.md) explains the warning and what removes it. The macOS build
is for Apple silicon only.

## The desktop workspace

The app opens straight on terminals: there is no sign-in, setup or welcome page. The first time
it opens a shell in your home folder; add the folders you work in with **Add folder** in the
sidebar, or `Ctrl+O`. Several folders can be open at once, and adding or removing one never
restarts the others' terminals.

The workspace has two views, switched at the top: **Terminals** and **Orchestrator**. Whatever
runs in one keeps running while you look at the other.

**The sidebar** (left; hide it with `Ctrl+Shift+B`) lists:

- **Folders**, each with its sessions underneath. The **+** on a folder opens a **Shell** or any
  agent installed on your computer (Claude Code, Codex, Antigravity, OpenCode, Gemini CLI,
  GitHub Copilot, Qwen Code, Cursor CLI, Amp, Aider, Crush, DaveCode); your default agent comes
  first. Each agent session starts that agent's own CLI, with its own login and its normal
  interface. Click a session to go to it, double-click its name (or press F2) to rename it, and
  hover for **minimize** and **close**. With more than one folder, hover a folder for the **×**
  that removes it from the workspace (its terminals close; the folder is untouched).
- **Orchestrator.** Every run, newest first; **local** marks runs that worked in the folder
  directly. Click one to open its thread.
- **Changes** (git folders only) and **Settings**.

**Terminals** are real terminals, arranged like a tiling terminal:

| Do this                                | With                                                                                                                                |
| :------------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------- |
| Open your default agent                | `Ctrl+Shift+T`, in the active folder.                                                                                               |
| Split a pane to the right or downwards | The two split buttons in its bar, `Ctrl+Shift+D` / `Ctrl+Shift+E`. The new pane is a shell in the same folder.                      |
| Resize                                 | Drag any border. Double-click a border, or use the button at the top right, to even the panes out.                                  |
| Maximize one pane, and back            | The maximize button, a double-click on its bar, or `Ctrl+Shift+Enter`. While one is maximized, picking another session swaps it in. |
| Minimize                               | The **–** button or `Ctrl+Shift+M`. The session keeps running and stays in the sidebar; click it there to bring it back.            |
| Rename                                 | Double-click the name in the pane's bar or in the sidebar.                                                                          |
| Close                                  | The **×** button (twice for a running agent: it turns into **Close?**) or `Ctrl+Shift+W`. This ends the session.                    |

**Next time you open the app** it comes back as you left it: the same folders, the same
sessions with their names, the same panes and sizes, minimized ones still minimized, and the
sidebar and the orchestrator choices below. What ran inside them starts again fresh: a shell
opens a new prompt and an agent a new conversation.

**Running sessions are hard to lose.** The mouse's back and forward buttons, trackpad swipes and
back shortcuts do nothing, and closing the window while terminals run asks first
(**Close DaveCode** or **Keep working**).

**The message box** at the bottom takes one message, several lines if you like (`Shift+Enter`
for a new line, `Enter` to send). Choose what it does:

- **Orchestrate** hands an objective to your agents (next section). With several folders open,
  pick the target folder next to it.
- **Send to panes** types the same message into every agent pane you have open, or only into
  the pane you are in: pick the receiver next to **to**.

## Settings

**Settings**, at the bottom of the sidebar, has four tabs. Every choice applies at once.

- **Agents.** The **default agent** opens with `Ctrl+Shift+T` and is the preferred orchestrator
  lead. **YOLO mode** starts agents with their own flag to run commands and edit files without
  asking (for example `claude --dangerously-skip-permissions`,
  `codex --dangerously-bypass-approvals-and-sandbox`); agents without such a flag ask as usual.
  It applies to new sessions. Use it only on projects you trust.
- **Appearance.** System, dark or light mode, and a terminal theme for each mode.
- **Terminal.** On Windows, the shell new sessions open in: Windows PowerShell, PowerShell 7,
  Command Prompt, Git Bash or WSL (agents must then be installed inside WSL). And what a right
  click does: copy the selection or paste, or open a menu (`Ctrl` + right click always opens it).
- **Notifications.** A system notification, with a sound you choose, when an agent finishes or
  asks for you while you look elsewhere, and when an orchestrator run ends. It only fires after
  you sent something to that pane and the agent then worked for a while, so start-up banners and
  redraws stay quiet. Clicking it brings up that session; a session that finished also gets a
  dot in the sidebar.

## Orchestrate: one objective, several agents

Type an objective in the message box, for example _"Add a /health endpoint with tests and
document it in the README"_, and press Enter. The **Orchestrator** view opens on the run's
thread.

1. **The lead plans.** It reads the project without changing anything and decides whether the
   objective is one focused task or several (up to five), and which agent fits each: Claude Code
   for architecture, multi-file reasoning, refactors and root-cause fixes; Codex for fast
   surgical implementation, backend logic, scripts and tests; Antigravity for UI, visual layout,
   CSS and motion, and new frontends. Each task card shows in one line why that agent got it.
2. **The agents work.** Each task runs headlessly in that agent's CLI with your own login.
3. **You see everything.** The thread shows your objective, the plan, and one card per agent,
   all on screen at the same time. Each card shows live what that agent reads, edits and runs,
   then its summary, the files it changed and, in a worktree, its branch. The terminal button on
   a card opens that agent in an interactive pane in the same folder, to carry on by hand. Runs
   are kept: open an older one from the sidebar and its cards still show what each agent did.

**Choosing the agents.** The **Auto · N agents** button lets every installed agent take tasks and
lets DaveCode pick the lead (your default agent when it can). Open it to tick only some agents
or to pin the **Lead planner**; **Reset to Auto** goes back.

**Where the agents work.** The bar shows the mode for the next run:

- **Local** (the default, and the only mode in a folder without git): tasks run one after
  another directly in your folder, and DaveCode records which files each one changed. No
  `git init`, branch or commit is needed, and there is nothing to apply: the changes are already
  there.
- **Worktree** (git repositories with at least one commit): each task runs in its own copy of
  the repository (a git worktree) on its own branch, up to three at once, and the results are
  merged into a `davecode/run-<id>` branch. A task that conflicts with the others is marked
  **conflict** and left out, never forced. **Apply to `<branch>`** merges the result into the
  branch you started from; until then your files do not change, and DaveCode never pushes.

**What the agents may run.** The button next to the mode:

- **Full access** (the default): agents may run shell commands (your tests, builds, installs),
  and Codex gets network access in its sandbox. These commands run **with your own
  permissions**, the same as if you had typed them. Use it on projects you trust.
- **Edit only**: agents change files. Codex and Antigravity still run commands inside their own
  sandbox. Claude Code has no sandbox, so it runs no command at all and tells you which command
  to run to check its work.

If an agent is cut off mid-task (a dropped connection, a CLI that dies), DaveCode starts it once
more where its unfinished work still is. It does not retry an agent that is signed out, out of
quota or rate limited.

From the terminal:
`davecode orchestrate "<objective>" --planner codex --agents claude,codex [--full-access]`.

Notes:

- Antigravity has no safe read-only mode, so when it leads it plans without seeing the files.
- Worktrees do not have your installed dependencies (`node_modules` and similar), so a test
  that needs them fails until the agent installs them (it can, with **Full access**).

## Isolated panes and the Changes panel

- **Isolated worktree** (a checkbox in a git folder's **+** menu): when it is on, every new
  session gets its own worktree and branch (`davecode/pane-<id>`). Run several agents on the
  same project without them touching each other's files. The pane's bar and the sidebar show its
  branch; the bar also shows how many lines it changed. Splitting an isolated pane opens a shell
  in the same worktree, to look at what the agent is doing.
- **Changes panel** (the compare button at the top, or **Changes** in the sidebar): a review of
  the project and of every isolated pane, with a line-numbered diff. Commit, commit and push, or
  commit, push and open a pull request, and merge a pane's branch back into your checkout.
  DaveCode can write the commit message and pull request text for you.

## The DaveCode chat

The **DaveCode** pane, and `davecode` in any terminal, is a chat. It is good for questions,
including questions about DaveCode itself. It cannot see or change your files: for work on a
project, open an agent pane or use Orchestrate.

The chat sends your message to the route you picked with `/model` (by default `davecode/auto`:
Claude Code first, then Codex, then Antigravity, moving to the next when one hits its limit).
Type `/` for commands: `/connect`, `/model`, `/status`, `/route`, `/accounts`, `/login`,
`/account`, `/clear`, `/help`, `/exit`.

## Terminal commands

| Command                                | What it does                                                                                                    |
| :------------------------------------- | :-------------------------------------------------------------------------------------------------------------- |
| `davecode`                             | The chat                                                                                                        |
| `davecode orchestrate "<objective>"`   | Orchestrate from the terminal (`--planner`, `--agents`, `--max-tasks`, `--apply`, `--list`, `--apply-run <id>`) |
| `davecode app`                         | The workspace in a Chrome or Edge app window                                                                    |
| `davecode login`, `logout`, `account`  | Your DaveCode account                                                                                           |
| `davecode accounts …`                  | Agent and API accounts, their plans and logins                                                                  |
| `davecode doctor`                      | Check the setup                                                                                                 |
| `davecode init`                        | Set up a project's `.davecode/` folder                                                                          |
| `davecode goal "<objective>"`, `goals` | Goal mode: a planned objective with reviewed results                                                            |
| `davecode run`, `tasks …`              | The autonomous runner on the project's task graph                                                               |
| `davecode start`, `status`             | Run the local gateway (OpenAI-compatible `/v1`) and check it                                                    |

## What it costs

DaveCode itself is free. Every reply is paid by the subscription or key that served it, and the
token counts it shows are that provider's own.

- **The DaveCode chat** counts all the context the model reads for each message, not only what you typed.
  Each message resends the conversation so far. Since 0.7.1 the chat runs Claude Code without its
  tools and MCP servers, which the chat never used: a one-word reply reads about 3k tokens of
  context instead of about 34k (measured with Claude Code on 2026-11-09). Most of it is cached,
  which costs less of your quota than new input.
- **Agent panes** cost exactly what those CLIs cost when you use them yourself.
- **Orchestrate** runs one planning call plus one headless run per task, each with that agent's
  full tools. A two-task objective took about a minute in testing.

## Troubleshooting

- **macOS says the app is damaged.** Builds before 0.6.1 were not signed at all; download the
  current one. If an old copy is already installed, run
  `xattr -cr /Applications/DaveCode.app && codesign --force --deep --sign - /Applications/DaveCode.app`
  in Terminal.
- **"Could not open project".** The dialog shows the reason and the log file
  (`logs/startup.log` in the app's data folder). Right after installing, wait for the installer
  to finish before opening the app.
- **Orchestrate is missing from the bar.** None of Claude Code, Codex or Antigravity is
  installed. Run `davecode doctor`.
- **"Not a git repository".** Orchestrate works in any folder, but **Worktree** mode, isolated
  panes and the Changes panel need git: run `git init` and commit once.
- **An agent says it is not signed in.** Open that agent in a pane (or any terminal) and sign in
  with its own login.

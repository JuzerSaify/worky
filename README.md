<div align="center">

<img src="build/icon.png" width="88" alt="Worky" />

# Worky

**One desktop agent for code and everyday work, on DeepSeek.**
It reads, writes, runs, browses and works in your desktop apps, and checks its answers against what it actually found.

[![Latest release](https://img.shields.io/github/v/release/JuzerSaify/worky?label=release&color=111)](https://github.com/JuzerSaify/worky/releases/latest)
[![Build](https://github.com/JuzerSaify/worky/actions/workflows/build.yml/badge.svg?branch=main)](https://github.com/JuzerSaify/worky/actions/workflows/build.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-111)](LICENSE)

**[Download for Windows](https://github.com/JuzerSaify/worky/releases/latest)** · [What's new in 0.9.7](CHANGELOG.md#097) · [Build from source](#build-from-source)

</div>

![Worky home](docs/screenshots/home.png)

## What it does

- **One agent, its own tools.** Worky runs on DeepSeek with your API key. It reads, searches and edits files, runs commands, searches and reads the web, drives its own browser, works in your desktop apps, keeps a plan and remembers what matters. Independent reads run in parallel, and each step starts as soon as DeepSeek has written it.
- **One effort control.** Low, Medium, High, Extra high or Max, under the message box. Each level is a real DeepSeek setting: Low to High run `deepseek-flash` with thinking off, low or high; Extra high and Max run `deepseek-v4-pro` with thinking high or max. Change it mid-task and it applies from the next step, in the same conversation.
- **Live.** Press Ctrl+Alt+Space (⌥⇧Space on a Mac) in any app, or **Live** in the sidebar. A small bar opens over your apps: type or talk, and Worky works on your screen while you watch, answers in the bar and circles what you asked about. It waits for the next request with the screen still in view, so one session can take many requests. See [docs/live.md](docs/live.md).
- **Talk to it.** Press the mic in the message box or in Live and say what you want. Worky starts on your first sentence while you keep talking, takes what you say next into the task, and stops when you say "stop". DeepSeek's speech-to-text uses the same key. See [docs/voice.md](docs/voice.md).
- **Add to a task while it runs.** Press Enter while Worky works and your words go into the task before its next step. Nothing restarts.
- **Checks its own work.** In a code project Worky starts from a map of its folders, makes edits that survive small differences in spacing, and before it says it's done it runs the tests, type check or build and fixes what fails.
- **Review changes before they're made.** With **Review file changes first** on, each file change appears as a diff in the chat and is written only when you choose **Apply**. Skip one and say why, and Worky does that instead.
- **Finishes the job.** Worky decides each step from the goal and what it sees, and keeps its own to-do list. The goal, the list and its notes stay in view on every step, and older steps are folded into a summary, so long tasks don't lose the thread. If open items remain or a final check finds part of the request undone, it carries on instead of stopping.
- **Ask from anywhere.** Press Ctrl+Shift+Space in any app to open a quick-ask bar; Enter starts the task in Worky.
- **Office files.** Worky reads PDF, Word and Excel files, and writes Word documents, Excel workbooks (with formulas) and CSV files, offline.
- **Grounded answers.** Before a reply is shown, Worky checks its claims against the evidence its tools returned, and corrects anything unsupported. A failed step is never reported as done. Repeated calls are stopped, and long tasks are summarised instead of running out of room.
- **Computer use that checks every step.** Ask "open Notepad and write a to-do list" or "switch to Excel and sort column B". Worky reads the windows on screen as text through accessibility (UI Automation on Windows, System Events on macOS, AT-SPI on Linux) and clicks and fills in controls by id or by name. On Windows it also reads open menus and dropdown lists, which are windows of their own. After each action it waits only until the app reacts, checks the result, and tries another way if it didn't work. It keeps watching between steps. For what accessibility doesn't name (an icon in a custom-drawn app, a canvas, a game), it looks at a sharp picture of the screen and clicks the spot it sees, after checking the screen hasn't changed since. Move the mouse or type and it pauses; press Esc twice (or Ctrl+Alt+Esc, ⌘⇧Esc on macOS) to stop it. Before Send or Delete it shows what it's about to do for 4 seconds, and paying or ordering always waits for your OK.
- **A familiar, calm interface.** Plain-text replies, your messages in a soft bubble, chats grouped by project in a sidebar you can resize and pin chats to, and a step timeline that shows each step's state, how long it took and why it failed, with a button to open the file or page it touched. The side panel opens on an **Overview** of the task: the current step with a live timer and Stop, the plan, changed files, what was made and the tokens used. Tabs for the screen, files, browser and pages open and close as you need them; with **Follow** on, the Files tab opens each file as Worky changes it, and previews Word, Excel and PDF files. Every shortcut is one **Ctrl+/** away.
- **Bots and workflows.** A bot keeps a name, standing instructions, a project, one ongoing chat and an optional schedule. Start from a template like Morning brief or Code reviewer, turn any chat into a bot, or save a task that worked as a workflow and run it again on a schedule.
- **Connected apps.** Sign in to Linear, Notion, Jira, Sentry, GitHub, Vercel, Stripe and 50 more on their own pages. Tokens stay encrypted in your keychain, and Worky uses the apps' tools when a request names them.
- **Every change can be undone.** Worky snapshots your folder before each run, so you can review or undo what it changed.
- **Know what it costs.** Each reply shows its estimated cost; Settings → Usage shows your spend and takes an optional monthly budget.
- **Replies in your language**, or in the one you choose.
- **Report a problem in a minute.** Settings → About, the command palette or a failed reply opens a short report. You see exactly what's included (version, system, a few settings, recent errors, with your name, paths, keys and emails taken out) before it opens as a GitHub issue. After a crash, Worky offers a report once; you can turn that off.
- **Skills and memory.** Playbooks in a `SKILL.md` folder (Worky's own or another tool's) are read when a task matches. Say "remember…" and Worky keeps it for later chats.

<table>
<tr>
<td colspan="2"><img src="docs/screenshots/live.png" alt="Live: a session waiting for the next request, with Worky's last answer in the bar" /></td>
</tr>
<tr>
<td><img src="docs/screenshots/voice.png" alt="Voice mode: a spoken correction added to the running task" /></td>
<td><img src="docs/screenshots/chat.png" alt="Worky finds and fixes a flaky test, with each step it took" /></td>
</tr>
<tr>
<td><img src="docs/screenshots/screen.png" alt="Worky writes notes in Notepad, with the Overview panel open" /></td>
<td><img src="docs/screenshots/review.png" alt="A file change shown as a diff, waiting for Apply or Skip" /></td>
</tr>
<tr>
<td><img src="docs/screenshots/projects.png" alt="Chats grouped by project, with a pinned chat" /></td>
<td><img src="docs/screenshots/dark.png" alt="Dark mode" /></td>
</tr>
</table>

## Install

1. Download **Worky-Setup-x.y.z.exe** from [Releases](https://github.com/JuzerSaify/worky/releases/latest) (or the portable `.exe`).
2. Launch Worky. It walks you through DeepSeek in four steps: sign in at [platform.deepseek.com](https://platform.deepseek.com), add some credit, create an [API key](https://platform.deepseek.com/api_keys), and paste it. Copy the key and Worky offers to use it in one click, then shows your balance.
3. That's all: there's nothing else to install or sign in to.

Worky updates itself: when a new version is out, it offers to install it.

> The Windows build isn’t code-signed yet, so SmartScreen may warn on first run: choose **More info → Run anyway**. The release workflow is ready to sign it; see [docs/code-signing.md](docs/code-signing.md).

**Requirements:** Windows 10 or 11 (64-bit) and a DeepSeek API key. DeepSeek bills your account by usage; Settings → Usage shows what Worky used and spent. macOS and Linux run from source (see below); computer use on Linux needs `python3-gi` and AT-SPI.

## Privacy and security

- Your API key and connected-app tokens are sealed with your system keychain and never shown to the agent.
- Your messages and tool results go to the DeepSeek API. Web searches go to DuckDuckGo, update checks to GitHub. There's no telemetry.
- Chats, memory and settings stay on your computer. Private chats aren't saved.
- Crash and error notes stay on your computer too. A problem report leaves only when you open it on GitHub or copy it, after you've seen what's in it.
- Every tool call goes through your permission setting, and every run can be undone.

See [SECURITY.md](SECURITY.md) for details and how to report a problem privately.

## How it works

```
 You ─► Composer ─► planner (task type, difficulty, effort, tools)
                          │
                          ▼
                 agent loop (runEngine) ──► DeepSeek chat completions (stream, tools)
                          │                 deepseek-flash / deepseek-v4-pro, by effort level
          ┌───────────────┼──────────────────────────────┐
          ▼               ▼                              ▼
   native tools     Worky toolkit                 connected apps
   Read Write Edit  browser_* (built-in browser)  MCP over Streamable HTTP
   Bash Grep Glob   computer_* (accessibility)
   WebSearch/Fetch  worky_* (artifacts, memory, notify)
   WriteDocument
                          │
     evidence log ─► fact check ─► reply (or a correction) ─► chat UI
```

- **Planner** (`src/main/agent/router.ts`, `src/shared/models.ts`) — classifies the task and picks which tool groups it needs (browser, computer, connected apps); the effort level you chose maps to a DeepSeek model and thinking setting.
- **Task state** (`src/main/agent/taskstate.ts`) — the goal, the agent's to-do list, its notes and a summary of folded steps, shown with the newest message on every step; the final check that sends it back to work.
- **Agent loop** (`src/main/agent/engine.ts`, `src/main/agent/pipeline.ts`, `src/shared/agent.ts`) — streams from DeepSeek, starts each tool call as soon as it's written (read-only ones in parallel), repairs malformed JSON arguments, stops repeated calls, continues cut-off replies, compacts old steps past a token budget, retries busy responses, and fact-checks the final answer against an evidence log.
- **Tools** (`src/main/agent/native.ts`, `src/main/agent/toolkit.ts`) — files, shell, search and web tools built in, plus Worky's browser, computer and app tools. Step names for the work log come from `src/main/agent/naming.ts`.
- **Computer use** (`src/main/computer`, `src/shared/screen.ts`, `src/shared/live.ts`) — accessibility readers per platform (a C# UI Automation helper on Windows, JXA on macOS, a python3-gi AT-SPI script on Linux), stable element ids, a screen diff after every action, polling until the screen settles, recovery (press instead of click, type instead of set value, find a moved control), a watcher between steps, the pause when you use the mouse or keyboard, and the pause before Send or Delete.
- **Live** (`src/main/livebar.ts`, `src/shared/livebar.ts`, `src/renderer/src/features/live`) — the bar over your apps, a run that waits for its next request after each answer, the screen read fresh for each request, and marks drawn on screen.
- **Voice** (`src/main/voice.ts`, `src/shared/voice.ts`, `src/main/deepseek/asr.ts`, `src/renderer/src/lib/mic.ts`) — the microphone in 20 ms frames, a local voice detector that cuts each phrase at a pause, 16 kHz WAV to DeepSeek speech-to-text, and each phrase started as a task or added to the running one.
- **Artifacts** (`src/main/artifacts`, `src/artifact-runtime`) — the `worky_artifact` tool, a `worky-artifact://` protocol serving composed pages with a strict CSP, and a bundled runtime built by `npm run build:runtime`.
- **Checkpoints** (`src/main/checkpoints.ts`) — a git tree snapshot before and after each run, diffed for the change list; undo restores from the before snapshot.
- **Connectors** (`src/main/connectors`, `src/shared/connectors.ts`) — MCP authorization (discovery, dynamic client registration, PKCE, refresh), tokens sealed with Electron `safeStorage`.
- **Documents** (`src/main/agent/documents.ts`, `src/shared/documents.ts`) — PDF text via pdf.js (`unpdf`), Word via `mammoth` and `docx`, Excel reading via `read-excel-file` and a small built-in `.xlsx` writer.
- **Usage** (`src/main/usage.ts`, `src/shared/usage.ts`) — a 90-day ledger of runs, tokens, cache hits and estimated cost, by model, and the monthly budget.
- **Permissions** — Read-only, Ask me first or Full access, enforced on every tool call.

## Build from source

```bash
npm install
npm run dev        # run with hot reload
npm run typecheck
npm test           # agent loop, planner, screen and step tests
npm run test:live  # real DeepSeek calls; needs DEEPSEEK_API_KEY (docs/live-testing.md)
npm run dist:win   # Windows installer + portable exe in release/
```

Every push and pull request is typechecked, tested and built by GitHub Actions. A push to `main` (or a `v*` tag) also runs a few real calls against the DeepSeek API ([docs/live-testing.md](docs/live-testing.md)), then builds the Windows installer and publishes a release for the version in `package.json`, with notes from `CHANGELOG.md`. A separate job runs Worky's Windows screen reader against Notepad and File Explorer on a real Windows desktop (`tests/windows-desktop.test.ts`).

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, checks and where things live.

## Tech

Electron · React 19 · TypeScript · Tailwind CSS v4 · [shadcn/ui](https://ui.shadcn.com) (Radix) · Lucide icons · Zustand · electron-vite · electron-builder

## License

MIT

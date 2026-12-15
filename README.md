<div align="center">

<img src="build/icon.png" width="88" alt="Worky" />

# Worky

**One desktop agent for code and everyday work, on DeepSeek.**
It reads, writes, runs, browses and works in your desktop apps, and checks its answers against what it actually found.

[![Latest release](https://img.shields.io/github/v/release/JuzerSaify/worky?label=release&color=111)](https://github.com/JuzerSaify/worky/releases/latest)
[![Build](https://github.com/JuzerSaify/worky/actions/workflows/build.yml/badge.svg?branch=main)](https://github.com/JuzerSaify/worky/actions/workflows/build.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-111)](LICENSE)

**[Download for Windows](https://github.com/JuzerSaify/worky/releases/latest)** · [What's new in 0.9.4](CHANGELOG.md#094) · [Build from source](#build-from-source)

</div>

![Worky home](docs/screenshots/home.png)

## What it does

- **One agent, its own tools.** Worky runs on DeepSeek with your API key. It reads, searches and edits files, runs commands, searches and reads the web, drives its own browser, works in your desktop apps, keeps a plan and remembers what matters. Independent reads run in parallel.
- **Thinks as hard as the task needs.** Auto runs on `deepseek-flash`: simple questions get a quick answer with thinking off, and hard bugs, architecture and multi-step work get DeepSeek's thinking mode. Heavy switches to `deepseek-v4-pro` at full reasoning. Pick Fast, Thinking or Heavy from the **DeepSeek · Auto** chip in the message box, or pin one model.
- **Checks its own work.** In a code project Worky starts from a map of its folders, makes edits that survive small differences in spacing, and before it says it's done it runs the tests, type check or build and fixes what fails.
- **Review changes before they're made.** With **Review file changes first** on, each file change appears as a diff in the chat and is written only when you choose **Apply**. Skip one and say why, and Worky does that instead.
- **Plan first, then run.** For work on your files, apps and websites, Worky shows a short plan and waits for **Run this plan** before it changes anything.
- **Ask from anywhere.** Press Ctrl+Shift+Space in any app to open a quick-ask bar; Enter starts the task in Worky.
- **Office files.** Worky reads PDF, Word and Excel files, and writes Word documents, Excel workbooks (with formulas) and CSV files, offline.
- **Grounded answers.** Before a reply is shown, Worky checks its claims against the evidence its tools returned, and corrects anything unsupported. A failed step is never reported as done. Repeated calls are stopped, and long tasks are summarised instead of running out of room.
- **Computer use without screenshots.** Ask "open Notepad and write a to-do list" or "switch to Excel and sort column B". Worky reads the windows on screen as text through accessibility (UI Automation on Windows, System Events on macOS, AT-SPI on Linux), clicks and fills in controls by id, and sees what changed after every action. It asks once per chat, shows a glowing edge and a Stop button, stops on Ctrl+Alt+Esc (⌘⇧Esc on macOS), and waits for your OK before Buy, Pay, Send or Delete.
- **A familiar, calm interface.** Plain-text replies, your messages in a soft bubble, chats grouped by project in a sidebar you can resize and pin chats to, and a work log whose steps open the file or page they touched. The side panel opens on an **Overview** of the task: the current step with a live timer and Stop, the plan, changed files, what was made and the tokens used. Tabs for the screen, files, browser and pages open and close as you need them; with **Follow** on, the Files tab opens each file as Worky changes it, and previews Word, Excel and PDF files. Every shortcut is one **Ctrl+/** away.
- **Bots and workflows.** A bot keeps a name, standing instructions, a project, one ongoing chat and an optional schedule. Start from a template like Morning brief or Code reviewer, turn any chat into a bot, or save a task that worked as a workflow and run it again on a schedule.
- **Connected apps.** Sign in to Linear, Notion, Jira, Sentry, GitHub, Vercel, Stripe and 50 more on their own pages. Tokens stay encrypted in your keychain, and Worky uses the apps' tools when a request names them.
- **Every change can be undone.** Worky snapshots your folder before each run, so you can review or undo what it changed.
- **Know what it costs.** Each reply shows its estimated cost; Settings → Usage shows your spend and takes an optional monthly budget.
- **Replies in your language**, or in the one you choose.
- **Report a problem in a minute.** Settings → About, the command palette or a failed reply opens a short report. You see exactly what's included (version, system, a few settings, recent errors, with your name, paths, keys and emails taken out) before it opens as a GitHub issue. After a crash, Worky offers a report once; you can turn that off.
- **Skills and memory.** Playbooks in a `SKILL.md` folder (Worky's own or another tool's) are read when a task matches. Say "remember…" and Worky keeps it for later chats.

<table>
<tr>
<td><img src="docs/screenshots/chat.png" alt="Worky finds and fixes a flaky test, with each step it took" /></td>
<td><img src="docs/screenshots/screen.png" alt="Worky writes notes in Notepad, with the Overview panel open" /></td>
</tr>
<tr>
<td><img src="docs/screenshots/review.png" alt="A file change shown as a diff, waiting for Apply or Skip" /></td>
<td><img src="docs/screenshots/projects.png" alt="Chats grouped by project, with a pinned chat" /></td>
</tr>
<tr>
<td><img src="docs/screenshots/onboarding.png" alt="Getting started" /></td>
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
                          │                 deepseek-flash / deepseek-v4-pro, thinking on or off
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

- **Planner** (`src/main/agent/router.ts`) — classifies the task, scores its difficulty, picks the effort and which tool groups it needs (browser, computer, connected apps).
- **Agent loop** (`src/main/agent/engine.ts`, `src/shared/agent.ts`) — streams from DeepSeek, runs tool calls (read-only ones in parallel), repairs malformed JSON arguments, stops repeated calls, continues cut-off replies, compacts old steps past a token budget, retries busy responses, and fact-checks the final answer against an evidence log.
- **Tools** (`src/main/agent/native.ts`, `src/main/agent/toolkit.ts`) — files, shell, search and web tools built in, plus Worky's browser, computer and app tools. Step names for the work log come from `src/main/agent/naming.ts`.
- **Computer use** (`src/main/computer`, `src/shared/screen.ts`) — accessibility readers per platform (a C# UI Automation helper on Windows, JXA on macOS, a python3-gi AT-SPI script on Linux), stable element ids, and a screen diff after every action.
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

Every push and pull request is typechecked, tested and built by GitHub Actions. A push to `main` (or a `v*` tag) also runs a few real calls against the DeepSeek API ([docs/live-testing.md](docs/live-testing.md)), then builds the Windows installer and publishes a release for the version in `package.json`, with notes from `CHANGELOG.md`.

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers setup, checks and where things live.

## Tech

Electron · React 19 · TypeScript · Tailwind CSS v4 · [shadcn/ui](https://ui.shadcn.com) (Radix) · Lucide icons · Zustand · electron-vite · electron-builder

## License

MIT

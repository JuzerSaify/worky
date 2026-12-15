<div align="center">

<img src="build/icon.png" width="88" alt="Worky" />

# Worky

**One desktop super-agent for code and everything else.**
Powered by the Claude Code, Codex, Antigravity and OpenCode subscriptions you already pay for, plus DeepSeek with an API key.

[Download for Windows](https://github.com/JuzerSaify/worky/releases/latest) · [Build from source](#build-from-source)

</div>

![Worky home](docs/screenshots/home.png)

## What it does

- **Bots that keep working.** A bot is an agent that stays: a name and face, standing instructions, its agent and project, one ongoing chat, and an optional schedule (hourly, daily, weekdays or weekly). Start from a template like Morning brief or Code reviewer, make your own, or turn any chat into a bot.
- **See who's working.** Click a chat's name for its About panel: the bot or model, its status, plan, recent runs, the files it changed, the apps it used and what it cost.
- **A companion, not just a chat box.** Worky's mascot, a small ink character drawn in code, greets you, follows your pointer and shows what your agents are doing, and every bot gets its own version of it; the home screen suggests what's worth doing next, with a daily brief when DeepSeek is set up. Private chats aren't saved and never touch memory.
- **Computer use with live screen understanding.** Ask Worky to do something in a desktop app ("open Notepad and write a to-do list", "switch to Excel and sort column B") and an agent that can see takes over your screen: it looks, reads the window's controls, then clicks, types, scrolls, drags, presses shortcuts and opens apps. Screenshots are only sent when the screen has changed, `computer_zoom` reads small text at full resolution, and on Windows `computer_snapshot` lists the active window's controls (UI Automation) with exact positions. Worky asks once per chat, shows a glowing edge, the agent's cursor and a Stop button, stops on Ctrl+Alt+Esc (⌘⇧Esc on macOS), and pauses for your OK before a click on Buy, Pay, Send or Delete. Works on Windows, macOS (grant Accessibility and Screen Recording) and Linux X11 (needs `xdotool` and `wmctrl`).
- **The Screen tab.** Watch your screen live in the workspace panel, see the last frame the agent saw and every step it took, or share a screenshot into the chat with **Ask about my screen**.
- **A super-agent that routes every task.** Worky reads each request, works out what kind of task it is (coding, debugging, architecture, research, browser, writing, files) and how hard it is, then sends it to the best agent you have installed at the right reasoning effort. You can also pick a mode (Auto, Fast, Expert or Heavy) and an agent yourself in the composer.
- **Uses your existing plans.** Worky drives the official CLIs — `claude`, `codex`, `agy` and `opencode` — using the sessions you’re already signed in to. No API keys for them, no proxy, nothing leaves your machine except what those CLIs already send. DeepSeek is the one exception: it runs inside Worky with your own API key, kept encrypted in the system keychain.
- **Browser tasks that happen in the browser.** "Play lofi on YouTube", "order on Swiggy", "add the mug to my cart": Worky recognises them, gives them to an agent that can drive the Worky browser, and has it do every step there (Claude Code doesn't get WebFetch/WebSearch for these, so it can't quietly do the work off-screen). Codex runs Worky's tools instead of cancelling them (`codex exec` cancels MCP calls that would need an approval prompt it can't show). When a page needs a sign-in, a captcha or your details, the agent hands you the browser with a card in the chat and carries on when you press Continue; your sign-in stays in the Worky browser.
- **Images in the chat.** Paste a screenshot, drop images or pick them with +; they show as previews in the composer and as thumbnails on your message. Codex gets them as real image inputs (`--image`), OpenCode as attached files, and Claude Code opens them from disk.
- **Its own browser, with a live agent cursor.** When a task needs the web, the agent drives a built-in browser and you watch its cursor glide, click and type in the side panel. Sign-ins persist in an isolated profile.
- **Intelligent tools.** Agents get purpose-built MCP tools: `browser_search` (results in one step), `browser_read` (page → clean Markdown), `browser_find`, `browser_fill_form` (many fields in one call), `browser_select_option`, `browser_wait_for`, annotated screenshots, plus `worky_open_file` and `worky_notify`. Snapshots give stable element ids, real accessible labels, values and states, detect clickable `div`s, open dialogs and cookie banners, and clicks check for overlays first. Browser tools are only attached when a task needs the web, so coding runs stay lean.
- **Artifacts.** Agents publish deliverables that render live in the workspace panel: web pages, interactive React apps (Tailwind, lucide icons and Recharts built in), documents, Mermaid diagrams (zoom and pan), sortable tables, SVG images and highlighted code. Every version is kept, you can switch between preview and source, download, or hit **Fix** when one throws an error. Artifacts run in a sandboxed frame on their own origin with a strict content security policy, so they can't reach Worky or your files. Code blocks in replies and previewable files (`.html`, `.jsx`, `.md`, `.mmd`, `.svg`, `.csv`) open as artifacts too.
- **Projects, like ChatGPT and Claude Projects.** A project is a folder. Start a chat in one from New in the sidebar, or open Projects. Every chat runs in its project's folder; move a chat to another project (or out of one) from the header or the chat's menu. Each project can have instructions that every agent gets in every chat there ("use pnpm", "tests next to the file").
- **Agent workspace, as tabs.** The right-hand panel stays closed until you or an agent opens something: the Browser (titled with the page it shows), Files (the chat's project, previews and diffs) or Artifacts. Each is a tab with a close button, and + opens the others. The browser keeps its page and sign-ins even with its tab closed.
- **Edit and retry.** Hover your message to copy it or edit it; sending an edit reruns the chat from that point. Chats can be renamed, moved and exported as Markdown.
- **Approvals in the chat.** In Balanced mode, when Claude Code wants to do something outside the safe list (a `git push`, deleting files, a new website), it pauses and asks with a card in the chat: Allow, Deny, or “Always allow `git push` in this chat”. Remembered rules carry over to later turns in that chat. You get a desktop notification if Worky is in the background, and a chat waiting on you shows a dot in the sidebar.
- **Browser guardrails.** Whichever agent is driving the Worky browser, a click that would place an order, pay, send a message or delete something pauses for your OK, with the agent cursor pointing at the button. Sites you block in Settings → Browser can’t be opened by agents, by navigation, link or redirect.
- **Review and undo every run.** Worky snapshots the folder before each run, then lists exactly what changed (“3 files changed +5 −4”) under the reply. Open any file’s diff, revert one file, or undo the whole run. Files you edited yourself since the run are never overwritten without asking. Snapshots are git objects written through a separate index, so your own staging area, stash and branches are untouched; folders that aren’t repositories get a private shadow repository in Worky’s data folder.
- **Connectors: 59 apps, browser sign-in, no API keys.** Connect apps (beside your profile) shows a grid of 53 services, each with a details page, you sign in to on their own page (Linear, Notion, Jira & Confluence, Sentry, GitLab, Vercel, Supabase, Stripe, Zapier, Cloudflare and more) and 6 public references that need no sign-in (DeepWiki, Context7, Microsoft Learn, AWS Knowledge, Cloudflare Docs, Exa). Worky registers itself with each service (OAuth dynamic client registration with PKCE), keeps the tokens encrypted in the system keychain, refreshes them before they expire, and serves every connector to the agents through a local proxy, so tokens never appear in an agent's config. Claude Code, Codex and OpenCode get every connected app as an MCP server; a request that names one goes to an agent that can use it. Any other remote MCP server can be added by URL.
- **Usage per agent.** Settings → Usage shows each agent's plan limits as it reports them: Claude Code's 5-hour and weekly windows from its own run stream, Codex's from `account/rateLimits/read`, Antigravity's Gemini and Claude/GPT quotas from `/usage` (neither read spends quota). Alongside, Worky's own record of the runs it made: runs, time working, tokens, the share served from cache and any priced cost, per day. The agent menu shows each agent's tightest limit, and every reply shows its tokens and cost.
- **Efficient by default.** On Auto, Worky steers away from an agent at 90% of a plan limit so a long task doesn't stop halfway, and moves a chat to another agent (with the conversation) when its agent runs hot. Agents that load every tool up front get only the connected apps a chat is about once you have more than four; Claude Code, which loads tools on demand, gets them all. Connector steps show the app's own logo in the work log.
- **Memory that follows you between chats and agents.** Worky keeps two kinds of memory: about you (preferences like "use pnpm" or "keep replies short") and about each project (its conventions and decisions). Every agent starts each chat with it. Agents save lasting facts as they work through a `worky_remember` tool, and anything you say starting with "remember…" or "from now on…" is saved by Worky itself, whichever agent answers. Secrets are never saved. Settings → Memory lists everything with who saved it and when; edit, forget, or add memories there or in a project's dialog.
- **Context agents would otherwise go looking for.** Each run starts with today's date and your OS, the project's stack, package manager and scripts (`pnpm run dev`, `pnpm test`…), its git branch and uncommitted changes, and the notes files written for other agents (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`) that this agent doesn't read by itself.
- **Your agent skills, in every agent.** Worky finds the skills you wrote (folders with a `SKILL.md`) in `~/.claude/skills`, `~/.codex/skills`, `~/.agents/skills`, OpenCode's and Antigravity's skill folders, and the same folders in a project, and tells each agent about the ones it doesn't load natively, so a skill made for Claude Code works in Codex too. Settings → Skills lists them; turn sharing off for any skill.
- **Local models.** Run Claude Code, Codex and OpenCode on models from Ollama or LM Studio on your computer: free, private, no plan usage. Worky finds the running servers and their models (with size, quantization, context length, and whether they can call tools), and lists them under "On this computer" in each agent's model menu. OpenCode gets the server as an OpenAI-compatible provider, Codex runs in its open-source mode (`--oss --local-provider`), and Claude Code uses Ollama's Anthropic-compatible API (Ollama 0.14+). Local runs get a lean brief and only the tools they need. Optionally, quick questions on Auto can go to a local model of your choice; if its server isn't running, Worky uses the agent's own model instead.
- **Agents that don't lose the thread.**
  - Short follow-ups ("yes, do it", "now the second one") keep the previous turn's task type, effort and browser.
  - A chat whose agent session is gone starts a fresh session with the chat as context.
  - A Codex run that reconnects mid-stream isn't marked failed.
  - An agent that goes silent for 10 minutes (45 during a command) is stopped, and another agent continues from its progress. Runs waiting on you never time out.
- **Long runs that keep going.** The computer stays awake while an agent works, and a desktop notification says when a long run finishes in the background. When a chat moves to another agent (your pick, a usage limit, an error), the new agent gets the conversation so far and the stopped agent's progress, and continues instead of starting over.
- **Automatic fallback.** If an agent can’t start (not signed in, quota hit), Worky switches to the next best one and tells you why.
- **Updates that stay out of your way.** The installed app checks GitHub Releases in the background and downloads only the parts that changed.
  - *Small fix releases* (0.6.0 → 0.6.1) install silently: when you quit, or while you're away (locked, idle or minimized) and no agent is working or waiting on you. Worky then reopens in the background where it was.
  - *Bigger updates* show what's new and the download size. You choose "Restart to update", "Restart when done" (waits for running agents), or let them install when you quit. Afterwards "What's new" shows once.
  - Release notes come from `CHANGELOG.md`, so GitHub and the app say the same thing. Settings → About has the channel (Stable or Beta), automatic downloads and silent fixes. The portable exe doesn’t self-update.
- **Agent updates.** Settings → Agents shows when Claude Code, Codex or OpenCode has a newer version, and updates it with the CLI's own updater (`claude update`, `codex update`, `opencode upgrade`).
- **Everything that needs you, above the message box.** Approvals, browser hand-offs, the agent's to-do list with progress, and a queued follow-up sit on the same surface as the input. A quiet status line shows the project, its branch and how long the agent has been working. Beside +, the approval mode switches between asking first, approving everything and read only.
- **Preferences that fit how you work.** Send with Enter or Ctrl+Enter, normal or wide chat, interface size, usage under replies, a work log that stays open, notifications, open at sign-in, start with a new chat, and spell check.
- **A composer that keeps up.**
  - Type a follow-up while an agent works and it sends when the agent finishes.
  - `@` adds a project file, and `/` offers ready-made requests (review, test, fix, plan, explain, commit, docs, remember) plus your skills.
  - Regenerate replaces the reply, or asks another agent for a second opinion.
- **Connect apps** beside your profile opens the Connectors dialog. Apps connected in the agents themselves (claude.ai connectors, your own MCP servers) also show their logos in the work log.
- **A clear work log.** Each step reads in plain words, whatever the agent: "Read SKILL.md", "Ran pnpm test", "Searched for 'useAuth'". File names come first, with their folder beside them. While an agent works, the log shows what it's doing now; when it's done, one line sums it up ("Edited 3 files, created a file and ran 2 commands").
- **Built for first launch.** A guided onboarding detects your installed agents, shows install commands for the missing ones, and sets sensible defaults.

<table>
<tr>
<td><img src="docs/screenshots/chat.png" alt="A chat where an agent used the computer" /></td>
<td><img src="docs/screenshots/screen.png" alt="Screen tab" /></td>
</tr>
<tr>
<td><img src="docs/screenshots/browser.png" alt="Agent browser with live cursor" /></td>
<td><img src="docs/screenshots/files.png" alt="Files panel" /></td>
</tr>
<tr>
<td><img src="docs/screenshots/onboarding.png" alt="Onboarding" /></td>
<td><img src="docs/screenshots/dark.png" alt="Dark mode" /></td>
</tr>
</table>

## Install

1. Download **Worky-Setup-x.y.z.exe** from [Releases](https://github.com/JuzerSaify/worky/releases/latest) (or the portable `.exe`).
2. Install at least one agent CLI and sign in once in a terminal:

| Agent | Install | Sign in |
| --- | --- | --- |
| Claude Code | `irm https://claude.ai/install.ps1 \| iex` | run `claude` |
| Codex | `npm install -g @openai/codex` | `codex login` |
| Antigravity | `winget install Google.AntigravityCLI` | run `agy` |
| OpenCode | `npm install -g opencode-ai` | `opencode auth login` |

3. Launch Worky — onboarding finds the agents automatically.

> The Windows build isn’t code-signed yet, so SmartScreen may warn on first run: choose **More info → Run anyway**.

## How it works

```
 You ─► Composer ─► Super-agent router ──► claude -p --output-format stream-json --effort …
                     (task type + difficulty)  codex exec --json -c model_reasoning_effort=…
                                               agy --input-format stream-json --effort …
                                               opencode run --format json --variant …
                              │
           unified event stream (text, tool calls, sessions, usage) ─► chat UI
                              │
   Worky MCP server (stdio) ◄─┴─► loopback bridge ─► built-in browser + agent cursor
```

- **Router** (`src/main/agent/router.ts`) — classifies the task, scores difficulty, ranks agents per task type, keeps conversations on the same agent for context, and maps effort to what each CLI supports.
- **Adapters** (`src/main/providers/adapters.ts`) — build each CLI’s headless command and translate its JSON stream into one event format. Sessions are resumed per chat.
- **Browser tools** (`src/main/browser`, `resources/worky-mcp.cjs`) — an MCP server launched by the agent CLI (run by the Worky executable itself, so no Node install is needed). Real input events are dispatched with `sendInputEvent`; the cursor animates before each action.
- **Artifacts** (`src/main/artifacts`, `src/artifact-runtime`) — the `worky_artifact` tool, a `worky-artifact://` protocol serving composed pages with a strict CSP, sucrase-compiled React components and a bundled runtime built by `npm run build:runtime`.
- **Checkpoints** (`src/main/checkpoints.ts`) — a git tree snapshot before and after each run (`refs/worky/<run>/before|after`), diffed for the change list; undo restores from the before snapshot and checks the after snapshot for edits made since.
- **Connectors** (`src/main/connectors`, `src/shared/connectors.ts`) — MCP authorization (protected-resource and authorization-server discovery, dynamic client registration, PKCE, a one-shot loopback callback, refresh), tokens sealed with Electron `safeStorage`, and a loopback Streamable HTTP proxy that adds a fresh token to every request and refreshes on a 401 mid-run.
- **Usage** (`src/main/usage.ts`, `src/shared/usage.ts`) — a 90-day ledger of runs and the plan-limit windows each CLI last reported, with pure parsers for Claude's `rate_limit_event`, Codex's rate-limit snapshot and Antigravity's `/usage` JSON; the router reads the pressure from it.
- **Memory, skills and context** (`src/main/memory.ts`, `src/main/skills.ts`, `src/main/agent/context.ts`) — a memory store in Worky's data folder with duplicate detection and a secrets filter, skill discovery across every agent's skill folders, and per-run project facts, all added to each agent's instructions within a fixed budget.
- **Local models** (`src/main/local.ts`, `src/shared/local.ts`) — reads Ollama's `/api/tags`, `/api/version` and `/api/show` and LM Studio's model list, then points each agent at the local server for that run without touching its own session.
- **Permissions** — Read-only, Balanced (edits + common dev commands) or Full access, mapped to each CLI’s own permission/sandbox flags.

## Build from source

```bash
npm install
npm run dev        # run with hot reload
npm run typecheck
npm test           # adapter, router and usage-limit tests (replays tests/fixtures)
npm run dist:win   # Windows installer + portable exe in release/
```

To check an adapter against your own installed CLI, record a real session and add it to the tests:
`npm run record:session -- claude basic-real "List the files in this folder"` (see `tests/fixtures/README.md`).

Pushing a tag like `v0.1.0` runs the GitHub Actions workflow, which builds the Windows `.exe` files and attaches them to a GitHub Release.

## Tech

Electron · React 19 · TypeScript · Tailwind CSS v4 · [shadcn/ui](https://ui.shadcn.com) (Radix) · Lucide icons · Zustand · electron-vite · electron-builder

## License

MIT

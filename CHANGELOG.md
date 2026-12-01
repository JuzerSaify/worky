# Changelog

Worky's releases. Each section becomes that version's GitHub release notes and its "What's new" in the app.

## 0.6.1

### The composer, as one surface
- What needs you now sits right above the message box, on the same surface instead of in the chat. That covers approvals (Allow, Deny, Always allow), browser hand-offs (Continue), and a queued follow-up.
- The agent's to-do list shows there while it works: progress at a glance, and the whole list on a click.
- A quiet status line shows the project, its git branch, and how long the agent has been working or that it's waiting for you.
- An approval mode beside +: Ask me first, Approve for me, or Read only.
- A flatter, lighter look: one surface, plain-text model and effort, and a smaller send button.
- The work log keeps only the latest version of a plan, shown as a checklist rather than raw JSON.
- The @ and / lists open where there's room (below the box on the home screen) and are never cut off.

### Preferences
- A new Preferences page in Settings:
  - **Chat:** send with Enter or Ctrl+Enter, normal or wide chat, show or hide time, tokens and cost under replies, keep the work log open after a reply.
  - **Display:** interface size from 90% to 125%.
  - **Notifications:** when an agent finishes in the background, always, or never.
  - **Startup and system:** open Worky when you sign in, start with a new chat, check spelling.

### Connectors
- Connectors now show as a grid of app tiles. Click one for its details: what it does, how it signs in, its status, the tools agents get, and Connect, Check, Sign in again or Disconnect.

## 0.6.0

### Updates that stay out of your way
- **Fix releases install silently.** Small updates (like 0.6.1) download in the background and install while you're away or when you quit. Worky reopens in the background where you left it, never while an agent is working or waiting for you.
- **Bigger updates ask first.** They show what's new and how big the download is. You choose when to restart, or pick "Restart when done" to wait for running tasks. Afterwards Worky shows what changed, once.
- Only the changed parts of an update download. Checks back off and retry when you're offline, and run again after your computer wakes.
- A Beta channel in Settings → About, for new features first.
- **Agent updates.** Settings → Agents shows when Claude Code, Codex or OpenCode has a newer version, and updates it with the CLI's own updater in one click.

### A smarter composer
- **Queue a follow-up while an agent works.** It sends as soon as the agent finishes, and you can edit or drop it until then.
- **@ to add a project file**, found as you type (letters can be skipped: "lgnts" finds login.ts).
- **/ for ready-made requests:** review, test, fix, plan, explain, commit, docs and remember. Your own skills appear in the same list.
- **Regenerate** replaces the last reply, or asks another agent for a second opinion beside it.
- Chat titles read like a subject line ("Fix the login bug", not "hey can you fix the login bug please").

### Connectors
- **Connect apps** sits beside your profile and opens Connectors in a dialog of their own, with categories and search.
- Apps connected in the agents themselves now show their logos and names in the work log. That covers claude.ai connectors in Claude Code and MCP servers you added. 30 common apps are recognised, including Gmail, Google Drive, Slack, GitHub and Figma.

### Faster
- The interface code is now minified, and screens you don't open at launch load the first time you open them. The code Worky loads at startup is 60% smaller (2.2 MB to 0.86 MB).

### A clearer work log
- Every step reads in plain words, whichever agent did it: "Read SKILL.md", "Ran pnpm test", "Searched for 'setSessionCookie'". File names come first, with their folder shown quietly beside them.
- While an agent works you see what it's doing right now, with the latest steps under it. When it's done, one line sums it up ("Edited 3 files, created a file and ran 2 commands").
- Real icons for every step, a plain ring spinner, and no stray dots or colour.

### Stronger agents
- **Follow-ups keep their momentum.** "Yes, do it" after a big plan used to run at low effort, and a follow-up in a browser task lost the browser. Follow-ups now keep the previous turn's task, effort and tools.
- **Chats recover when an agent's session is gone.** This happens after a chat moves to another project, or the agent's history is cleared. Worky now starts a fresh session with the chat as context, instead of handing the chat to another agent every turn.
- **Codex runs no longer fail on a brief disconnect.** When Codex reconnected mid-run, the run used to be marked failed even though it finished.
- **Stuck agents are stopped.** An agent that produces nothing for 10 minutes (45 while a command runs) is stopped, and another agent continues from its progress. Runs waiting on you never time out.
- Resumed Codex, OpenCode and Antigravity sessions get the browser and connected-app rules for tools attached in that turn.
- Unsent messages are kept per chat, through restarts and chat switches.

## 0.5.0

### Memory
- Agents start every chat knowing your preferences and the project's conventions. They save lasting facts as they work, and anything you say starting with "remember…" or "from now on…" is saved. Settings → Memory lists, edits and forgets them.

### Context and skills
- Each run starts with today's date, your OS, the project's stack, scripts and git state, and notes files written for other agents.
- Your agent skills (folders with a SKILL.md) work in every agent. Settings → Skills lists them.

### Local models
- Run Claude Code, Codex and OpenCode on models from Ollama or LM Studio, listed under "On this computer" in each agent's menu. Quick questions on Auto can optionally go to a local model.

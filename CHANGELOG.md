# Changelog

Worky's releases. Each section becomes that version's GitHub release notes and its "What's new" in the app.

## 0.8.0

### Who you're talking to
- **About panel.** Click the name at the top of a chat to see who's working on it, like a contact's profile in a messenger. It shows their face and status ("Working…", "Needs your OK", "Next run tomorrow, 8:30 AM"), one-click actions, what the bot does, which model and project it uses, the agent's plan, its recent runs, the files it changed (click one to review it), the apps it used, and what the chat cost in time and tokens.
- **Chats no longer look like bots.** Only Worky and your bots are the mascot. A chat's face is the mark of the model that last answered.
- **Make it a bot.** Turn any chat into a bot from its menu or the About panel: the chat becomes the bot's own, its first request becomes the bot's task, and its model and project carry over.

### Models, by name
- The model menu lists models by name with their maker's mark (Claude Opus 5.5, GPT-6.2 Sol, Gemini, DeepSeek Chat and others), with the agent that runs each one as a quiet note. Replies are signed the same way.
- The menu now has two clear parts: **Thinking** (Auto, Fast, Expert, Heavy) and **Model**.

### A smarter Auto
- **Auto picks the model too.** Quick answers go to a light model and architecture or very hard work to the strongest one, unless you've chosen a model yourself. If your plan doesn't include that model, the run carries on with your default.
- **Reads your request better.** Refactoring one function is everyday code, not an architecture job, and "how does auth work in this repo?" is a code question, not small talk.
- **Images go to agents that can see them.**
- **Learns from failures.** An agent that just failed at a kind of work steps back for a while, and Auto says why it chose another.

### Polish
- No more stray dots beside the mascot on the sidebar's big tiles.
- Gentler focus rings, and no ring left on a header button after you click it.
- Chat previews show link text instead of raw file paths, and say "Failed" when a run failed.

## 0.7.0

### A new Worky
- **A cleaner app, from the ground up.** Worky now reads like a messenger for your agents. Neutral greys, near-black dark mode, and less chrome everywhere.
- **A sidebar of conversations.** Worky and your pinned bots sit at the top as big tiles. Below them is one list of your bots and chats, newest first, each with a preview of its last message, a blue dot when a bot has news, and a spinner while it works. Search and New are round buttons at the top. The sidebar folds into an icon rail.
- **Chats read like a conversation.** The chat's name sits in a chip at the top, your messages are dark bubbles on the right, and agents answer in soft grey bubbles on the left, with a time stamp when a conversation picks up again. While an agent thinks you see it typing. Its steps fold into one small card you can open.
- **Approvals in the chat.** When an agent needs you, a "Needs your OK" card appears right in the conversation with Allow, Always allow and Deny.
- **One pill-shaped message box**, with + on the left and a round send button. The project and how much the agent may do without asking sit quietly underneath.
- **Meet Worky, the mascot.** A small ink character drawn in code, with no emoji. Its eyes follow your pointer, it blinks, breathes and now and then hops, stretches or looks around. A coloured dot and its face show what your agents are doing: thinking, working, waiting for your OK, done or stuck. Hover and it waves; poke it for tips, and poke it a few times quickly to make it spin. It stays still if your system asks for reduced motion. Turn it off in Settings → Preferences.
- **Modes instead of pickers.** Auto, Fast, Expert or Heavy, plus which agent to use, all in one menu in the message box.
- **Quick starts** under the box: Research, Browse, Build, Review code and Write.
- **Private chat.** Turn on Private at the top of the home screen: the chat isn't saved, nothing is read from or written to memory, and it's gone when you leave it.

### Bots: agents that stay
- A chat is for one task; a **bot** keeps going. Each bot is its own mascot, in one of four shapes and six colours, with standing instructions, its agent and project, and one ongoing chat.
- **Bots run on a schedule** while Worky is open: hourly, daily, on weekdays or weekly, at the time you pick. A run missed while Worky was closed catches up when you open it.
- Start from a template (Morning brief, Code reviewer, Research scout, Inbox triage, Dependency watch) or make your own. Run any bot now from its card or its chat.
- Pin up to two bots to the top of the sidebar (from a bot's menu or its card); the rest sit in the list with your chats. Bots show up in search too.

### DeepSeek, built in
- **DeepSeek runs inside Worky with an API key** (Settings → Agents). It reads, searches and edits files, runs commands, uses the Worky browser and every connected app through MCP, and asks before risky steps, like the other agents.
- Auto sends quick everyday tasks to DeepSeek and harder coding work to your subscriptions. DeepSeek Reasoner is used for Expert and Heavy.
- The key is encrypted with the system keychain and never shared with other agents.

### Looks ahead for you
- **For you** on the home screen: chats waiting for your OK, runs that stopped, uncommitted changes to review, and, with a DeepSeek key, a short daily brief from your memory and recent chats.

### Removed
- Starred chats, the day-by-day chat history and the project tree in the sidebar: one list of conversations replaces them. Start a chat in a project from New, or open Projects.
- The status strip and approvals above the message box: approvals now appear in the chat itself.
- The separate model and effort pickers, replaced by the mode menu. Per-agent models stay in Settings → Agents.
- The suggestion cards on the home screen, replaced by quick starts and For you.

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

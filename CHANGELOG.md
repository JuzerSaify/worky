# Changelog

Worky's releases. Each section becomes that version's GitHub release notes and its "What's new" in the app.

## 0.9.7

### Simpler computer use that looks at your screen
- **Sees the screen like you do.** Every time Worky looks, it gets a sharp picture of the screen together with the list of buttons and fields. It works from what it sees, and clicks a button by its name, by its number in the list, or by the spot in the picture.
- **Fewer tools, shorter instructions.** Worky now has fewer screen tools: look, read, click, fill, type, keys, scroll, open, switch window, wait and point. Its instructions for working on your screen are about half as long. Finding a control and looking at a picture are now part of every look, so the agent has fewer choices to get wrong.
- **Never stuck on a picture.** If DeepSeek ever doesn't accept a picture, Worky carries on from the screen's text instead of stopping. On V4 Pro, which can't see pictures, Worky doesn't take them, so each look is quicker.
- The quiet checks stay: Worky still pauses before Send, Delete and payments, stops when you move the mouse, and tells the agent what changed after each action.

### Computer use on Windows: sees menus, reads faster
- **Sees menus and dropdowns.** On Windows, an open menu, a right-click menu or a dropdown list is a window of its own, and Worky couldn't read those before. So after opening a menu it couldn't see the item it needed. It reads them now, and lists each item once.
- **Reads a window in one request.** Worky asks Windows for all of a window's controls at once instead of one at a time. On a Windows test machine, reading Notepad took 12 ms. Reading File Explorer took 244 ms, against 494 ms the old way, once each had read it before. Worky does its first, slowest read in the background as it starts, so its first look at your screen is quick.
- **Every window in the list.** The list of open windows now has every window, such as two Explorer windows or a Save As dialog, not one per app. It takes about 2 ms instead of 10–40 ms.
- **Places are right on every monitor.** Worky reads positions in each monitor's real pixels, so on a scaled screen it clicks where it means to.
- **Switching windows.** Worky brings a window to the front without tapping Alt when Windows allows it. If another window stays in front, it says so and tries another way instead of typing into the wrong app.
- **Tested on a real Windows desktop.** Every push now runs Worky's screen reading, typing, menus and clicks against Notepad and File Explorer on a Windows machine. If the new reader can't start on a PC, Worky uses the old one.

### Smarter Live
- **Plans before multi-part requests.** A request like *"open Notepad, type the list and save it to the desktop"* gets a short think before the first step, so the first moves are the right ones. One quick action, like *"scroll down"*, still starts at once.
- **Clicks by name.** When Worky knows a control's name but has no id for it, it clicks or fills it straight away, without a lookup step first. If several controls share the name, it picks by id instead of guessing.

### What Worky is doing, in one line
- **No more step lists in the chat.** While Worky works, one line says what it's doing right now, like *Clicking Save · 0:12*, with a turning ring around its icon. When it's done, the line becomes one summary, like *Took 14 steps on your screen · 28s*. The **Show long step lists in full** setting is gone.
- **Clear names.** The line names the control Worky is clicking (*Clicking Save*), and keys read like keys (*Pressed Ctrl+S*).

### Fixed
- After a restart, a step that was running when Worky closed kept spinning. It now shows as stopped. A step cut short by **Stop** also reads *stopped*, not failed.
- The quick-ask and Live bars kept their own copy of your chats and could save it over newer ones. Only the main window saves chats now.

## 0.9.6

### Live: Worky works on your screen while you watch
- **Its own place, no chat needed.** Choose **Live** in the sidebar, or press **Ctrl+Alt+Space** (⌥⇧Space on a Mac) in any app. A small bar opens at the bottom of the screen. Type or talk, and Worky starts on your screen at once. You can also type straight into the bar shown on the Live page.
- **One session, many requests.** After each answer Worky waits for the next thing, with your screen still in view. Say *"now make it bold"* and it knows what *it* is. While it waits, your keyboard and Esc work as usual and Worky stops reading the screen. Press the shortcut again, **Stop**, or **Esc twice** to end the session. It also ends after 10 minutes with no request.
- **Answers in the bar, marks on the screen.** The bar shows the step Worky is on and a short answer. Ask *"show me where…"* and it circles, boxes or points an arrow at the spot, with a few words. Marks work on Windows and macOS.
- **Quick by design.** Each request comes with the screen as it is right now, so Worky acts in its first reply instead of looking first. At Low and Medium effort Live skips thinking, and after a step that didn't work it thinks briefly before the next one. Live always runs on DeepSeek Flash, which is trained for computer use.
- **You stay in charge.** While you type in the bar, Worky's clicks and keys wait. After you send, the keyboard goes back to the app you were in. The bar never appears in what Worky sees. When Worky needs your OK, you answer in the bar.
- **Every session is kept.** The Live page lists earlier sessions. Open one to see each request and what Worky did. Typing a follow-up there carries on in Live.
- **Settings.** On the Live page and in **Settings → Live and voice**, you can change the shortcut, turn it off, and choose whether Live starts listening when it opens. **Start Live** is also in the tray menu and the command palette (**Ctrl+K**).

### Sees the screen, not only its labels
- **Clicks what it sees.** Worky reads the screen through accessibility, which names most buttons and fields. For what it doesn't name, like icons in a custom-drawn app, a canvas, or a game, Worky now looks at a sharp picture of the screen and clicks the spot it sees. It still uses named controls whenever there is one, since they are surer.
- **Still pauses before a send or a delete.** A click on a spot is checked like any other: if the label Worky gives it, or the control under it, is a send, delete or payment, Worky pauses on screen first.
- **Never clicks an old picture.** If the screen has changed since Worky's last look, it looks again before clicking by position.
- **Marks a spot it sees.** *"Show me where…"* works for things in a picture too.
- Pictures need DeepSeek Flash. On V4 Pro, Worky works from the text alone, as before.

### Faster on every task
- **Acts while the reply is still being written.** Each tool call now starts as soon as DeepSeek has finished writing it, not after the whole reply. In Worky's timing test with three steps, the first started 0.45 s sooner (1.15 s → 0.70 s) and all three were done 0.37 s sooner (1.80 s → 1.43 s). If the connection drops after steps have started, Worky keeps what ran instead of doing it again.

### Changed
- **The voice shortcut now opens Live.** If you had changed it, your shortcut carries over; if you had turned voice off, the Live shortcut starts off too. The mic in the message box works as before.
- **Live replaces Screen in the sidebar.** The Screen tab is still in the side panel.

## 0.9.5

### Talk to Worky
- **Voice mode.** Press **Ctrl+Alt+Space** (⌥⇧Space on a Mac) in any app, or the mic in the message box, and say what you want done. Worky starts on your first sentence while you keep talking. Whatever you say next goes into the task: *"…and save it to my Desktop"*, *"no, the other folder"*. Say **"stop"** to stop it. What Worky heard shows by its cursor on screen and above the message box. Worky doesn't talk back.
- **Same DeepSeek key.** DeepSeek's speech-to-text writes down what you say. It picks up the language by itself, from 21 including Hindi, Arabic and Chinese. Urdu isn't one of them yet.
- **Standing rules for voice.** In **Settings → Voice**, write rules Worky always follows when you ask by voice, like *"use Chrome for anything on the web"*.

### Add to a task while it runs
- **Type while Worky works.** Press Enter and your words go into the running task before its next step, shown as **Added while working**. Nothing restarts. The clock button still holds a message until the task is done.

### Computer use that checks every step
- **Faster.** Worky reports as soon as an app has reacted, instead of waiting a fixed time. In Worky’s timing tests, a click that opens a dialog is reported in about half the time.
- **Recovers by itself.** A button that ignores a mouse click is pressed through accessibility instead. A field that didn't take the text gets it typed in, and every fill is checked. A control that moved is found again by its name.
- **Keeps watching.** Between steps Worky keeps reading the screen and knows what popped up while it was deciding.
- **You stay in charge.** Move the mouse or type and Worky pauses until you stop, then carries on from what's on screen. Press **Esc twice** to stop it.
- **Pauses before what can't be undone.** Before Worky clicks Send or Delete, or presses Enter in a message box, it shows what it's about to do for 4 seconds with **Stop** and **Go now**. Paying or placing an order always waits for your OK.
- **Sees windows accessibility can't read.** A game, a drawing or a remote desktop is sent to DeepSeek Flash as one small, low-detail picture.
- **Mouse speed.** Choose how fast Worky's pointer moves, in **Settings → Computer use**.

### One effort control
- **Low, Medium, High, Extra high, Max.** This one control replaces Auto, Fast, Thinking, Heavy and the model picker. Each level says what it sends to DeepSeek:

  | Level | Model | Thinking |
  |---|---|---|
  | Low | Flash | off |
  | Medium | Flash | low |
  | High | Flash | high |
  | Extra high | V4 Pro | high |
  | Max | V4 Pro | max |

  DeepSeek has three thinking levels plus off, and two models. Computer use always runs on Flash, which DeepSeek trained for it.
- **Change it mid-task.** Switching effort while Worky works applies from its next step, in the same conversation. Nothing restarts.

### An agent that finishes the job
- **No fixed plans.** Worky decides each next step from the goal and what it sees, and rewrites its to-do list when it finds a better way. The "show the plan first" step is gone.
- **Doesn't stop halfway.** If the reply comes while its own to-do list still has open items, or a final check finds part of the request undone, Worky carries on. It waits and retries through dropped connections and busy servers instead of giving up. A task that is still making progress gets more steps.
- **Never loses the thread on long tasks.** The goal, the to-do list with each item's status, and notes Worky saves along the way stay in view on every step. Older steps are folded into a summary instead of being dropped. Say "continue" after a stop and it picks up the same plan.

### Also in this release: everything from 0.9.4
0.9.4 wasn't released on its own, so updating from 0.9.3 also brings:
- **Fixed: Worky stuck running with no window.** Clicking Worky's icon always brings its window back. Closing the window quits Worky by default; if a task is still running, Worky asks whether to quit, keep running in the tray, or cancel. **Settings → Preferences → When you close the window → Keep in tray** keeps it running for scheduled bots and the quick-ask shortcut.
- **Edits that land, and work that's checked.** Edits survive small differences in spacing. Before Worky says it's done, it runs the project's tests, type check or build and fixes what fails. In a code project it starts from a map of the folders.
- **Review changes before they're made.** Turn on **Review file changes first** to see each file change as a diff, then **Apply**, or **Skip and say why…**.
- **Projects and pins in the sidebar**, which you can make wider or narrower.
- **Follow the agent** in the Files tab, with previews of Word, Excel and PDF files.
- **Ctrl+/** shows every shortcut. Text meets WCAG AA contrast in light and dark, and empty panels say what comes next.

[The 0.9.4 notes](https://github.com/JuzerSaify/worky/blob/main/CHANGELOG.md#094) have the details.

See [docs/voice.md](https://github.com/JuzerSaify/worky/blob/main/docs/voice.md) for how voice works and where it differs from OpenAI's Skydive, and [docs/perf.md](https://github.com/JuzerSaify/worky/blob/main/docs/perf.md) for step timings before and after.

## 0.9.4

### Fixed: Worky stuck running with no window
- **Clicking Worky's icon always brings it back.** Since 0.9.2, closing the window could leave Worky running unseen, and clicking its icon did nothing until it was ended in Task Manager. Now launching Worky again (icon, Start menu or shortcut) always shows and focuses its window, opening a new one if needed.
- **Closing does one clear thing.** By default, closing the window quits Worky. If a task is still running, Worky asks first: **Quit and stop**, **Keep running in the tray** or **Cancel**. To keep Worky running so scheduled bots and the quick-ask shortcut keep working, set **Settings → Preferences → When you close the window** to **Keep in tray**. Its tray icon opens Worky on a click and has **Open Worky**, **New chat** and **Quit Worky** on right-click. On macOS, closing the window keeps Worky in the Dock, as Mac apps do.

### A more capable agent
- **Edits that land.** When the text Worky means to replace differs from the file only in indentation or trailing spaces, and matches in exactly one place, the edit is made and indented to fit. When nothing matches, Worky is shown the closest lines with their numbers, so its next try is right without reading the file again. After an edit it sees the changed lines as they now read.
- **Checks its work before saying it's done.** When code changed and nothing has run since, Worky runs the project's tests, type check or build (or the code itself), fixes what fails, and tells you what it ran.
- **Knows the project's layout.** In a code project, Worky starts with a map of the top-level folders and what's inside `src`, `app`, `lib`, `tests` and the like, so it finds the right files sooner.

### Review changes before they're made
- **See the diff, then Apply.** Turn on **Review file changes first** (Settings → Agent, or the permissions menu under the message box). Every file Worky writes or edits shows up in the chat first as a before/after diff with the lines added and removed. Nothing is written until you choose **Apply**.
- **Skip, and say why.** **Skip and say why…** sends Worky a note (*"use the helper we already have"*), and it does that instead. **Apply all changes in this chat** stops asking for the rest of the chat.

### Projects and pins in the sidebar
- **Chats grouped by project.** Each project folder has its own section with its chats under it. Fold it away, start a new chat in it, or add instructions every chat in it follows.
- **Pin any chat** to keep it at the top.
- **Make the sidebar wider or narrower** by dragging its edge. Double-click the edge to reset it.

### Watch the work in the side panel
- **Follow the agent.** With **Follow** on in the Files tab, each file Worky writes or edits opens there as it happens.
- **Word, Excel and PDF previews.** Open a `.docx`, `.xlsx` or `.pdf` in the Files tab to read its text, with headings, lists, sheets as tables and a heading per page.

### Polish
- **Keyboard shortcuts.** Press **Ctrl+/** (⌘/ on macOS) for a sheet of every shortcut.
- **Easier to read.** Every text colour is now checked against WCAG AA contrast on every background, in light and dark. Status colours and faint grey text that fell short are darker.
- **Clearer empty panels.** Empty tabs say what will appear there and offer the next step, such as **Open folder**.

## 0.9.3

### Set up DeepSeek in two minutes
- **A guided key setup.** Setup and the home screen walk you through the four things DeepSeek needs: an account, some credit, an API key, and pasting it into Worky. Each step opens the right DeepSeek page.
- **Your key from the clipboard.** Copy a key on DeepSeek's site, come back to Worky, and it offers to use it in one click. Until a key is connected, Worky checks the clipboard only when the setup opens and when you come back to its window. Anything that isn't a DeepSeek key is ignored and never kept.
- **Your balance, up front.** Once the key is connected, Worky shows your DeepSeek balance, so you know right away whether you still need to top up.
- **Clearer messages when a key doesn't work.** Something that isn't a key, a key DeepSeek turns down, no connection, or an account with no credit: each says what to do next.

### Tell us when something breaks
- **Report a problem.** From Settings → About, the command palette, or a failed reply, describe what happened. Worky adds its version, your system, a few settings and recent errors, and shows you exactly what's included. Your user name, home folder, keys, tokens and email addresses are taken out first. The report opens as a GitHub issue in your browser, or copies as text. Nothing is sent from Worky itself.
- **Offers to report a crash.** If Worky crashes, it says so the next time it opens (or right away, when the window survived) and offers a report. Choose **Not now**, or turn the offer off in Settings → Preferences.
- **No more blank window.** If a screen fails to draw, Worky shows a way back (**Reload Worky**) and a way to report it. A window that crashed reloads itself.

### For the project
- **Live DeepSeek checks.** Before every release, every night, and on demand, CI makes a few small, real calls to DeepSeek: the models Worky offers still exist, thinking with tools works, and a whole task runs end to end. A release isn't published if they fail. They need a `DEEPSEEK_API_KEY` repository secret; [docs/live-testing.md](docs/live-testing.md) explains how to add it.

## 0.9.2

### Works again with DeepSeek's current models
- **Fixes every request failing.** DeepSeek retired `deepseek-chat` and `deepseek-reasoner`, so Worky 0.9.1 can no longer get answers. Worky now uses **DeepSeek Flash** (`deepseek-flash`) and **DeepSeek V4 Pro** (`deepseek-v4-pro`), and turns DeepSeek's thinking on or off per task. Chats and settings that named the old models move over by themselves.

### Ask from anywhere
- **Quick ask.** Press **Ctrl+Shift+Space** (⌘⇧Space on macOS) in any app, type, and press Enter: Worky opens with the task already running. Change the shortcut, or turn it off, in Settings → Preferences.

### See the plan, then let it run
- **Plan first.** Before it touches files, apps or websites, Worky shows a short plan: what it will do, step by step. Nothing happens until you choose **Run this plan**; choose **Not now** and say what to change. Settings → Agent sets this to Auto (for computer, file and browser work), Always or Off.
- **Answers in your language.** Worky replies in the language you write in, or always in the one you pick in Settings → Agent.

### A good first minute
- **Ready tasks on the home screen.** Organise my Downloads, rename photos by date, summarise a PDF, turn a CSV into a report, fill in a form, write a note on the desktop: one click starts each.
- **A first task at the end of setup.** Pick one and Worky starts it as soon as you finish.

### Office files
- **Reads PDF, Word and Excel.** Worky reads the text of `.pdf`, `.docx` and `.xlsx` files, with pages, sheets and tables marked.
- **Writes Word, Excel and CSV.** Worky creates Word documents with headings, lists and tables, and Excel workbooks with several sheets, a bold header row and working formulas. All of it runs offline on your computer.

### Workflows
- **Save as workflow.** When a task worked, save it from the reply. It becomes a bot with that request as its task, to run again with one click or on a schedule.

### Know what it costs
- **Cost per reply.** Each reply shows what it cost, estimated from DeepSeek's prices (which double during its peak hours). Replies used to show only the last step's tokens; they now count the whole task.
- **Spend and a monthly budget.** Settings → Usage shows what you've spent, and the Overview panel shows the cost of the chat. Set a monthly budget and Worky stops before starting new tasks once it's reached.

### Fewer dead ends
- **Clear reasons when something fails.** An empty balance, a wrong key, no connection or a busy DeepSeek each say what happened and offer the next step (Top up, Open settings, Try again), with the technical details folded away.
- **Patience with slow apps.** When an app is slow to react, Worky looks again before deciding a click didn't work. When a window is "Not Responding", it waits for it to come back instead of clicking again.

### For the project
- **Ready for a signed installer.** The release build signs the Windows installer once signing secrets are added (Azure Trusted Signing or a certificate). [docs/code-signing.md](docs/code-signing.md) explains what's needed.

## 0.9.1

### One agent, on DeepSeek
- **Worky is now a single agent.** It runs on DeepSeek with your API key, with no other CLIs to install or sign in to. Paste a key once and it's ready. The key is checked with DeepSeek and kept encrypted in your system keychain.
- **Thinks as hard as the task needs.** Auto answers simple questions fast with DeepSeek, and switches to DeepSeek Thinking for hard bugs, architecture and multi-step work. Pick Fast, Thinking or Heavy, and the model, from the **DeepSeek · Auto** menu inside the message box, or pin one model in Settings → Agent.
- **Its own tool pack.** Worky reads, searches and edits files, runs commands, searches and reads the web, drives its browser, works in your desktop apps, keeps a plan, saves to memory and uses your connected apps. All of it runs inside Worky itself. Independent reads run in parallel.

### A cleaner workspace
- **Model and thinking in the message box.** The model chip sits beside + and Ask about my screen. Project and approval mode stay just below.
- **A simpler header.** The chat's name sits at the top left; click it for the chat's overview.
- **A new Overview panel.** The right panel opens on what's happening now: the current step with a live timer and Stop, the plan's progress, the latest steps (click one to open its file or page), changed files, what was made, usage and details.
- **Tabs you open and close.** The active tab shows its name; the others sit as icons with live badges (a spinner while working, a dot while Worky is on your screen, counts of changes). Add any tab back with +.
- **Less clutter.** The home page's decorative background, the extra "new chat in a project" row and older styling are gone.

### Answers you can trust
- **Grounded, not guessed.** Before a reply is shown, Worky checks its claims against what its tools actually returned. If something isn't backed up, the reply is rewritten, and a note says it was corrected. Turn this off in Settings → Agent.
- **No pretending.** A failed step is marked as failed, and Worky is told not to claim it worked. Repeating the same call over and over is stopped, and a long reply that gets cut off carries on by itself.
- **Steady on long tasks.** Older steps are summarised when a task grows long, so Worky keeps its place without running out of room. A busy or flaky connection is retried.

### Computer use without screenshots
- **Worky reads your screen as text.** It lists the windows and controls on screen through accessibility (UI Automation on Windows, System Events on macOS, AT-SPI on Linux), each with a short id. Then it clicks, fills in and reads by id. No pictures are sent anywhere.
- **Live change reports.** After every action Worky sees what changed: windows that opened or closed, fields that took a value, buttons that appeared or went away. It knows straight away whether a click worked.
- **Fills fields directly.** Text goes straight into a field when the app allows it, and buttons that have no position on screen are pressed through accessibility.
- **Ask about my screen** now starts a request that Worky answers by reading your open windows.

### A new interface
- **A calmer, familiar layout.** Replies read as plain text, your messages sit in a soft bubble, and the conversation keeps a comfortable width.
- **The Worky menu at the top left** chooses how hard Worky thinks and which model it uses.
- **A simpler home.** One question, the message box, and a row of shortcuts: Use my computer, Ask about my screen, Research, Browse and Build.
- **A plain sidebar.** New chat, Search chats, Bots, Screen, Connected apps and New chat in a project at the top, then your chats as one line each.
- **Clickable steps.** In the work log, open the file a step read or changed, open the page it visited in Worky's browser, or copy what it returned.
- **Simpler settings.** One Agent page holds your key, the model, effort, permissions, fact checking and advanced options. Usage shows your tasks, time, tokens, cache rate and tokens per day, by model. Onboarding asks for your name, your DeepSeek key and a folder.

### Removed
- Claude Code, Codex, Antigravity, OpenCode and local models are no longer used, so the Agents, Models and Local models pages are gone. Your chats, bots, memory, skills and connected apps carry over.

## 0.9.0

### Worky can use your computer
- **Agents see your screen and work in your apps.** Ask "open Notepad and write a to-do list" or "switch to Excel and sort column B", and Auto gives the task to an agent that can see. It looks at the screen, reads the window's buttons and fields, then clicks, types, scrolls, presses shortcuts, drags, and opens or switches apps, like a person at the keyboard. It runs on Windows, macOS and Linux (Linux needs `xdotool` and `wmctrl`).
- **Live screen understanding.** Each look sends a fresh screenshot only when something on screen has changed, so the agent never pays for the same picture twice. It can zoom into any part at full resolution to read small text, and on Windows it also gets a list of the active window's controls with their exact positions, so it clicks the right thing the first time.
- **You stay in control.** Worky asks once per chat before an agent may use your computer. While it does, a glowing edge and the agent's own cursor show on screen, with a **Stop** button. **Ctrl+Alt+Esc** (⌘⇧Esc on a Mac) stops it from anywhere. Clicks on buttons such as Buy, Pay, Send or Delete wait for your OK. Worky steps aside while the agent works and comes back when it's done. Turn any of this off in Settings → Computer use.

### The Screen tab
- A new **Screen** tab in the workspace panel shows your screen live, what the agent saw last, and each step it took, with a Stop button while it works. It opens on its own when an agent starts using your computer.
- **Ask about my screen.** One click shares a screenshot of your screen with the chat, so you can ask "what's wrong with this error?" or "summarise this page". It's also in the message box (the screen button and the + menu) and in the sidebar.

### A new look
- **A new home.** A soft glow behind a bigger heading, the agents that are ready to work, and quick-start cards for Use my computer, Ask about my screen, Research, Browse, Build, Review code and Write.
- **A roomier message box.** The text sits on its own line with the controls underneath: + and screen share on the left, the mode menu and send on the right. A soft focus ring shows when you type.
- **A tidier sidebar.** Bots, Screen (marked "Live" while an agent uses your computer) and Connected apps sit at the top, a clear "Recent" list follows, and your profile shows how many agents are connected, with Settings one click away.
- **Smoother chats.** The message box floats over a gentle fade instead of a hard line.

### Smarter agents
- **A playbook for each kind of work.** Debugging starts from the root cause and ends with a test that would have caught it, architecture work weighs the trade-offs first, research cites its sources, and hard coding work ends with the agent reviewing its own changes.
- **Better routing.** Desktop tasks go only to agents that can see images and use Worky's tools, and a request that also needs the web gets both the browser and the computer. Words like "teams" or "word" no longer make a task look like a desktop job unless you ask to open or switch to an app.

### Fixes
- The home screen no longer shows "Good morning." twice.
- No more extra space before the "·" in the line under a reply.
- The + in the workspace panel shows again while a tab is still left to open.
- Several agents asking to use the computer at the same time get one approval card, not one each.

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

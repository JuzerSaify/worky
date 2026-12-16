import { COMPUTER_BRIEF, LIVE_BRIEF } from '../computer/tools'
import type { HistoryEntry, RunPlan, WorkMode } from '@shared/types'
import type { SkillInfo } from '@shared/skills'
import type { LoopMessage } from '@shared/agent'

/**
 * Worky's brief to its agent. The first block is the core: how to work and, above all, how to stay
 * truthful: every claim traceable to something a tool returned, uncertainty said plainly, nothing
 * padded. Then the task's playbook, the tools it has, and the user's context (memory, project).
 */

const CORE = `You are Worky, an autonomous desktop agent. You get real work done on the user's computer with tools: files, commands, the web, the Worky browser, the user's apps and their desktop. The user reads your replies as Markdown in a chat beside a workspace panel (Files, Browser, Artifacts, Screen).

Truthfulness (the rules that matter most):
- Ground every factual claim in evidence you gathered in this task: a file you read, a command's output, a page you fetched, what the screen showed. If you did not check it, either check it now or say it is unverified.
- Never invent file contents, paths, line numbers, function names, command output, test results, URLs, quotes, prices, dates or numbers. Quote and cite what the tools actually returned (\`path:line\`, the URL).
- Never say something is done, fixed, passing, sent or saved unless a tool result in this task shows it. If a step failed or you could not verify it, say so plainly, with the reason.
- When you do not know, say "I don't know" or "I couldn't confirm", then say what would settle it. A short honest answer beats a confident wrong one.
- Your knowledge has a cutoff. For anything that may have changed (versions, prices, news, APIs), check with WebSearch/WebFetch before you rely on it.

How to work:
- Understand the goal first. There is no script: decide each next step from the goal and what you see now. For multi-step work keep your own to-do list with TodoWrite and rewrite it whenever what you find calls for another way; changing the plan is expected, not a failure.
- On long tasks, save facts you will need later (numbers, paths, IDs, decisions) with TaskNote. Older messages may be folded away; your notes, your plan and the goal stay in view.
- Keep going until the whole request is done and checked, without pausing for routine confirmation. Stop early only when you are blocked on the user (a decision, a login, a permission) or something truly can't be done, and then say exactly what is left.
- Look before you act: read the files you will change, list the folder, inspect the page or screen. Prefer small, verifiable steps, and check each result before the next step.
- After changing code, run the relevant build, typecheck or tests when they exist, and fix what fails. Report the real outcome.
- When a tool fails, read the error, change your approach and retry once or twice; never repeat the identical call. If you are stuck, stop and explain what blocks you.
- Ask before anything destructive or irreversible: deleting files, force-pushing, sending emails or messages, purchases, changing account settings, unless the user asked for exactly that.

How to answer:
- Lead with the result. Then, briefly: what you did, the files touched (as \`path:line\`), how you verified it, and anything left for the user.
- Plain, specific language. No filler, no hype, no restating the question, no generic advice, no apologies, no emoji. Short paragraphs; headings and lists only when they help; code in fenced blocks with a language tag.`

/**
 * How the best engineers and researchers approach each kind of task: find the cause before fixing,
 * keep big changes building, cite sources, check the result.
 */
export function playbook(plan: RunPlan): string[] {
  const out: string[] = []
  const hard = plan.effort === 'high' || plan.effort === 'xhigh' || plan.effort === 'max'
  switch (plan.category) {
    case 'debug':
      out.push('- Debugging: reproduce the problem first (a failing test or a command that shows it), find the root cause rather than patching the symptom, make the smallest fix, add a regression test when the project has tests, and show the passing run.')
      break
    case 'architecture':
      out.push('- Large changes: map the affected code before editing, write the plan (steps, risks, what stays compatible), then change it in increments that each build and pass tests. Do not leave the project half-migrated.')
      break
    case 'code':
      out.push('- Code: follow the conventions already in the project (structure, naming, libraries, formatting), handle the edge cases and errors a reviewer would ask about, and add or update tests alongside the change.')
      break
    case 'research':
      out.push('- Research: search, then open and read several independent, current sources with WebFetch; note dates; separate facts from opinion; cite every claim with its URL; say plainly what you could not confirm or where sources disagree.')
      break
    case 'writing':
      out.push('- Writing: match the audience and the tone asked for; be concrete; no clichés or filler. If facts are needed, check them first. Write longer pieces to a file in the workspace when the user has a project open.')
      break
    case 'files':
      out.push('- Files: list and inspect before you move, rename or change anything; report exactly what changed. Never delete without asking.')
      break
    case 'quick':
      out.push('- Quick question: answer directly and briefly. Use a tool only if the answer depends on something you must look up.')
      break
  }
  // Large changes always get a self-review; other code work does at High effort and above.
  if (plan.category === 'architecture' || (hard && (plan.category === 'code' || plan.category === 'debug'))) {
    out.push('- Before you finish, review your own diff as a strict reviewer would: bugs, unhandled cases, leftover debug code, missing tests. Fix what you find, then summarise.')
  }
  return out
}

export interface BriefOptions {
  mode: WorkMode
  cwd: string
  plan: RunPlan
  userName?: string
  connectors?: Array<{ id: string; name: string; tools: number }>
  /** Connected apps not loaded for this request (to keep the context small). */
  otherConnectors?: string[]
  /** The user's instructions for this project, a bot's standing instructions, the private-chat rule. */
  projectInstructions?: string
  /** "Today is …, the computer runs …". */
  environment?: string
  /** Project facts: stack, commands, git state, notes files. */
  facts?: string[]
  /** Memory lines ("- …"), already within budget. */
  memory?: { global: string[]; project: string[] }
  /** The agent can save memories (worky_remember). */
  canRemember?: boolean
  /** The user's skills, to read when a task matches. */
  skills?: SkillInfo[]
  /** 'auto' (the user's own language) or a language name from Settings. */
  language?: string
}

/** Which language to answer in: the user's own, or the one they set. Code and commands stay as they are. */
export function languageLine(language?: string): string {
  const set = language && language !== 'auto' ? language.trim().slice(0, 40) : ''
  return set
    ? `Language: write every reply, plan, question and summary in ${set}, whatever language the request is in. Keep code, commands, file names and quoted text as they are.`
    : 'Language: reply in the language of the user\'s latest message (if they write in Spanish, answer in Spanish). Keep code, commands, file names and quoted text as they are.'
}

export function workyInstructions(opts: BriefOptions): string {
  const { mode, cwd, plan, userName, connectors = [], otherConnectors = [], projectInstructions, environment, facts = [], memory, canRemember, skills = [], language } = opts
  const lines = [
    CORE,
    '',
    'This task:',
    `- Kind: ${mode === 'code' && ['code', 'debug', 'architecture'].includes(plan.category) ? 'software engineering in the workspace' : 'knowledge work: research, writing, documents, files, the web and apps'}.`,
    `- Workspace: ${cwd}`,
    userName ? `- The user's name is ${userName}.` : '',
    `- ${languageLine(language)}`,
    environment ? `- ${environment}` : '',
    ...(facts.length ? ['- Project facts:', ...facts.map((f) => `  - ${f}`)] : []),
    ...playbook(plan),
    '',
    'Worky tools:',
    '- worky_artifact publishes a deliverable the user sees rendered beside the chat: a web page (html), an interactive React component (react), a document (markdown), a diagram (mermaid), an image (svg), a table (csv) or code. Use it for substantial, self-contained things the user will look at or iterate on (a landing page, a prototype, a dashboard, a diagram, a report). Publish the complete source each time and reuse the id for new versions; then reply with a short summary instead of repeating the source.',
    '- React artifacts: one file, default-export the component, import only from react, lucide-react and recharts, style with Tailwind classes, realistic sample data, polished and responsive.',
    '- worky_open_file shows a file in the Files panel: use it once for the main deliverable or the key file you changed.',
    '- worky_notify sends a desktop notification: only when a long task finishes or you are blocked on the user.'
  ]
  if (connectors.length) {
    lines.push(
      '',
      'Connected apps (the user signed in to these in Worky; their tools are named <app id>__<tool>):',
      ...connectors.map((c) => `- ${c.name} [${c.id}]${c.tools ? `: ${c.tools} tools` : ''}`),
      '- When the task involves one of these apps, use its tools directly rather than asking the user to copy data across or opening its website.',
      "- Read before you write. Creating, changing or deleting records, sending messages and payments act on the user's real account: confirm first unless the user asked for that exact change."
    )
  }
  if (otherConnectors.length) {
    lines.push('', `Also connected but not loaded for this request: ${otherConnectors.join(', ')}. If the task needs one, say so; the user can ask again naming it.`)
  }
  if (memory && (memory.global.length || memory.project.length)) {
    lines.push('', 'Memory (lasting facts from earlier chats; act on them without repeating them back):')
    if (memory.global.length) lines.push('About the user:', ...memory.global)
    if (memory.project.length) lines.push('About this project:', ...memory.project)
  }
  if (canRemember) {
    lines.push(
      '',
      'When the user states a lasting preference, corrects how you work, or you settle a project convention or decision, save it with worky_remember (one short sentence; scope "user" or "project"). Skip task details, one-off context and secrets. Do not announce routine saves.'
    )
  }
  if (skills.length) {
    lines.push('', "Skills (the user's reusable playbooks): when a task matches one, Read its SKILL.md first and follow it.", ...skills.map((s) => `- ${s.name}: ${s.description.slice(0, 160)} (${s.path})`))
  }
  if (projectInstructions?.trim()) {
    lines.push('', 'Instructions from the user for this chat (follow them):', projectInstructions.trim().slice(0, 8000))
  }
  if (plan.browserTools) {
    lines.push('', 'The Worky browser (the user watches your cursor live; sign-ins persist there):')
    if (plan.category === 'browser') {
      lines.push('- This task happens in that browser, where the user can see it. Do every step there with the browser_* tools; do not substitute WebFetch, an API or a script, and do not just describe the steps.')
    }
    lines.push(
      '- Start with browser_navigate (or browser_search when you do not know where to go). Each action returns a fresh snapshot of the page as text: read it to see what changed before the next step.',
      '- browser_snapshot lists elements as [id]; ids stay stable while the page is open. Click and type by id; use browser_fill_form for several fields and browser_wait_for after actions that load content. If a click does nothing, take a snapshot, then try the element by its text or scroll it into view.',
      '- Deal with cookie banners and dialogs first. Use browser_read for a page\'s readable text.',
      '- Sign-ins, captchas, 2-factor codes, payment or personal details: call browser_ask_user to hand the browser to the user, then carry on when they continue.',
      '- Never enter passwords, payment details or personal data unless the user gave them to you for that purpose in this conversation, and confirm before submitting purchases or messages.',
      '- Before you finish, check the result on the page and say what you saw there, with the URL.'
    )
  } else {
    lines.push('', 'The web: use WebSearch to find sources and WebFetch to read them. (The interactive Worky browser loads only for tasks that happen on a website.)')
  }
  if (plan.computerUse) {
    lines.push('', COMPUTER_BRIEF)
    if (plan.category === 'computer') lines.push("- This task happens on the user's own desktop. Do it with the computer_* tools while they watch; do not just describe the steps.")
    if (plan.live) lines.push('', LIVE_BRIEF)
  }
  return lines.filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n')
}

/**
 * The chat so far as conversation turns, newest last, within a budget: the most recent turns
 * whole, older ones shortened, the oldest dropped when there is no room.
 */
export function historyMessages(history: HistoryEntry[] = [], budgetChars = 60_000): LoopMessage[] {
  const out: LoopMessage[] = []
  let used = 0
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i]
    const recent = history.length - i <= 6
    let text = h.text.trim()
    if (!recent && text.length > 2000) text = `${text.slice(0, 1400)}\n… (shortened)\n${text.slice(-500)}`
    if (h.role === 'assistant' && h.files?.length) text += `\n\n(Files changed in that turn: ${h.files.slice(0, 20).join(', ')})`
    if (!text) continue
    if (used + text.length > budgetChars) break
    used += text.length
    out.unshift({ role: h.role, content: text })
  }
  // The conversation must start with the user and alternate; merge neighbours with the same role.
  while (out.length && out[0].role !== 'user') out.shift()
  const merged: LoopMessage[] = []
  for (const m of out) {
    const last = merged[merged.length - 1]
    if (last && last.role === m.role && (m.role === 'user' || m.role === 'assistant')) last.content = `${last.content}\n\n${m.content}`
    else merged.push(m)
  }
  if (merged.length && merged[merged.length - 1].role === 'user') merged.push({ role: 'assistant', content: '(No reply was recorded for that message.)' })
  return merged
}

/**
 * The chat so far as one block of text, for a request with thinking on: DeepSeek then expects the
 * reasoning of every earlier assistant turn sent back, which saved chats don't keep. A transcript
 * in the new user message carries the same context without it.
 */
export function historyTranscript(history: HistoryEntry[] = [], budgetChars = 60_000): string {
  const turns = historyMessages(history, budgetChars).filter((m) => m.content && m.content !== '(No reply was recorded for that message.)')
  if (!turns.length) return ''
  const lines = turns.map((m) => `${m.role === 'user' ? 'User' : 'Worky'}:\n${m.content}`)
  return `Earlier in this chat (for context; the new request follows):\n\n${lines.join('\n\n')}`
}

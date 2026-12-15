import { COMPUTER_BRIEF } from '../computer/tools'
import { PROVIDERS } from '@shared/providers'
import type { HistoryEntry, ProviderId, RunPlan, WorkMode } from '@shared/types'
import type { SkillInfo } from '@shared/skills'

/** Progress from an agent that stopped partway, for the one taking over. */
export interface Handoff {
  from: string
  why: string
  text: string
}


/**
 * How the best engineers and researchers approach each kind of task, so every agent works to the
 * same bar: find the cause before fixing, keep big changes building, cite sources, check the result.
 */
export function playbook(plan: RunPlan): string[] {
  const out: string[] = []
  const hard = plan.effort === 'high' || plan.effort === 'xhigh' || plan.effort === 'max'
  switch (plan.category) {
    case 'debug':
      out.push(
        '- Debugging: reproduce the problem first (a failing test or a command that shows it), find the root cause rather than patching the symptom, make the smallest fix, add a regression test when the project has tests, and show the passing run.'
      )
      break
    case 'architecture':
      out.push(
        '- Large changes: map the affected code before editing, write the plan (steps, risks, what stays compatible), then change it in increments that each build and pass tests. Do not leave the project half-migrated.'
      )
      break
    case 'code':
      out.push('- Code: follow the conventions already in the project (structure, naming, libraries, formatting), handle the edge cases and errors a reviewer would ask about, and add or update tests alongside the change.')
      break
    case 'research':
      out.push('- Research: use several independent, current sources; note dates; separate facts from opinion; cite every claim with its URL; say plainly what you could not confirm.')
      break
  }
  if (hard && (plan.category === 'code' || plan.category === 'debug' || plan.category === 'architecture')) {
    out.push('- Before you finish, review your own diff as a strict reviewer would: bugs, unhandled cases, leftover debug code, missing tests. Fix what you find, then summarise.')
  }
  return out
}

export function workyInstructions(opts: {
  mode: WorkMode
  cwd: string
  plan: RunPlan
  userName?: string
  workyTools?: boolean
  connectors?: Array<{ id: string; name: string; tools: number }>
  /** Connected apps not loaded for this request (to keep the context small). */
  otherConnectors?: string[]
  /** The user's instructions for this project. */
  projectInstructions?: string
  /** "Today is …, the computer runs …". */
  environment?: string
  /** Project facts: stack, commands, git state, notes files. */
  facts?: string[]
  /** Memory lines ("- …"), already within budget. */
  memory?: { global: string[]; project: string[] }
  /** The agent can save memories (worky_remember). */
  canRemember?: boolean
  /** Skills from other agents' folders, to read when a task matches. */
  skills?: SkillInfo[]
  /** The model runs on this computer: keep the brief short. */
  local?: boolean
}): string {
  const { mode, cwd, plan, userName, workyTools, connectors = [], otherConnectors = [], projectInstructions, environment, facts = [], memory, canRemember, skills = [], local } = opts
  const lines = [
    'You are working inside Worky, a desktop super-agent app. The user reads your replies as Markdown in a chat, next to a workspace panel with their Files and a live Browser.',
    `Task type: ${mode === 'code' ? 'software engineering in the workspace' : 'knowledge work — research, writing, documents, files and the web'}.`,
    `Workspace: ${cwd}`,
    userName ? `The user's name is ${userName}.` : '',
    environment ?? '',
    ...(facts.length ? ['Project facts:', ...facts.map((f) => `- ${f}`)] : []),
    '',
    'How to work:',
    '- Understand the goal first. For multi-step work, state a short plan, then carry it out end to end without pausing for routine confirmation.',
    '- Prefer small, verifiable steps. After changing code, run the relevant build, typecheck or tests when they exist and fix what breaks.',
    '- Finish with a brief summary: what you did, files touched (as `path:line`), and anything the user still needs to do.',
    '- Keep replies clean and skimmable: short paragraphs, headings only when they help, fenced code blocks with a language tag.',
    '- Ask before anything destructive or irreversible: deleting files, force-pushing, sending emails or messages, purchases, changing account settings.'
  ]
  if (!local) lines.push(...playbook(plan))
  if (local) {
    lines.push('- You run on a model on the user\'s own computer. Stay focused: answer directly, read only the files you need, and keep tool calls few.')
  }
  if (mode === 'cowork') {
    lines.push('- Produce real deliverables. When asked for a document, sheet or report, write it as a file in the workspace.')
  }
  if (workyTools) {
    lines.push(
      '',
      'Worky tools (MCP server "worky"):',
      '- worky_open_file shows a file in the Files panel. Use it once for the main deliverable or the key file you changed.',
      '- worky_notify sends a desktop notification. Use it only when a long task finishes or you are blocked on the user.',
      '- worky_artifact publishes an artifact the user sees rendered live next to the chat: a web page (html), an interactive React component (react), a document (markdown), a diagram (mermaid), an image (svg), a table (csv) or code. Use it for substantial, self-contained deliverables the user will look at or iterate on — a landing page, a UI prototype, a dashboard, an architecture diagram, a report. Publish the complete source every time and reuse the same id for new versions. After publishing, reply with a short summary instead of repeating the source.',
      '- React artifacts: one file, default-export the component, import only from react, lucide-react and recharts, style with Tailwind utility classes, use realistic sample data, and make it look polished and responsive.'
    )
  } else {
    lines.push(
      '',
      'Artifacts: for a substantial standalone deliverable (a web page, a React component, a diagram), put the complete source in one fenced code block tagged html, jsx or mermaid. Worky lets the user open it rendered in the Artifacts panel.'
    )
  }
  if (connectors.length) {
    lines.push(
      '',
      'Connected apps (the user signed in to these in Worky; each is an MCP server named by the id in brackets):',
      ...connectors.map((c) => `- ${c.name} [${c.id}]${c.tools ? ` — ${c.tools} tools` : ''}`),
      '- When the task involves one of these apps, use its tools directly rather than asking the user to copy data across or opening its website.',
      '- Read before you write. Creating, changing or deleting records, sending messages and payments act on the user\'s real account: confirm those first unless the user clearly asked for that exact change.'
    )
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
    lines.push(
      '',
      "Skills (the user's reusable playbooks from their agents' skill folders): when a task matches one, read its SKILL.md first and follow it.",
      ...skills.map((s) => `- ${s.name}: ${s.description.slice(0, 160)} (${s.path})`)
    )
  }
  if (projectInstructions?.trim()) {
    lines.push('', 'Project instructions from the user (follow them for everything in this project):', projectInstructions.trim().slice(0, 8000))
  }
  if (otherConnectors.length) {
    lines.push('', `Also connected but not loaded for this request: ${otherConnectors.join(', ')}. If the task needs one, say so and the user can ask again naming it.`)
  }
  if (plan.browserTools) {
    lines.push('', 'Browser (the user watches your cursor live in the Worky browser):')
    if (plan.category === 'browser') {
      lines.push(
        '- This task happens in that browser, where the user can see it. Do every step there with the browser_* tools. Do not substitute curl, fetch, an API, your own web search or a script, and do not just describe the steps: actually do them.'
      )
    }
    lines.push(
      '- Start with browser_navigate to the site (or browser_search when you do not know where to go). Each action returns a fresh snapshot: read it to see what changed before the next step.',
      '- Research: browser_search → browser_navigate to the best result → browser_read for clean Markdown. Cite the URLs you used.',
      '- Interaction: browser_snapshot lists elements as [id]; ids stay stable while the page is open. Click/type by id; use browser_fill_form to fill several fields at once and browser_wait_for after actions that load content. If a click does nothing, take a snapshot, then try the element by its text or scroll it into view.',
      '- If a snapshot reports a cookie banner or an open dialog, deal with it first. Prefer snapshots and browser_read over screenshots; use browser_screenshot with annotate=true when layout matters.',
      '- Sign-ins, captchas, 2-factor codes, payment or personal details: call browser_ask_user to hand the browser to the user, then carry on when they continue. Their sign-in stays in the Worky browser for next time.',
      '- Never enter passwords, payment details or personal data unless the user gave them to you for that purpose in this conversation, and confirm before submitting purchases or messages.',
      '- Before you finish, check the result on the page and say what you saw there, with the URL.'
    )
  }
  if (plan.computerUse) {
    lines.push('', COMPUTER_BRIEF)
    if (plan.category === 'computer') lines.push('- This task happens on the user\'s own desktop. Do it with the computer_* tools while they watch; do not just describe the steps.')
  }
  return lines.filter((l, i, a) => !(l === '' && a[i - 1] === '')).join('\n')
}

/**
 * Context for a turn in a resumed session of an agent without a system-prompt flag (Codex,
 * OpenCode, Antigravity). The session already holds the first turn's brief, but tools attached
 * only now (the browser, connected apps) come with rules it hasn't seen.
 */
export function turnContext(opts: { plan: RunPlan; connectors?: Array<{ id: string; name: string; tools: number }> }): string {
  const full = workyInstructions({ mode: 'code', cwd: '', plan: opts.plan, workyTools: true, connectors: opts.connectors })
  const keep: string[] = []
  for (const block of full.split('\n\n')) {
    if (block.startsWith('Browser (') || block.startsWith('Computer use (') || block.startsWith('Connected apps')) keep.push(block)
  }
  return keep.join('\n\n')
}

/** For CLIs without a system-prompt flag, prepend the context to the first message. */
export function withContext(prompt: string, instructions: string): string {
  return `<worky_context>\n${instructions}\n</worky_context>\n\n${prompt}`
}

const AGENT_NAME = (p?: ProviderId) => (p ? PROVIDERS[p].name : 'Worky')

/**
 * Context for an agent joining a chat: the turns it didn't see (all of them without a session,
 * or those since its last turn), and any progress from an agent that stopped mid-run.
 */
export function handoffPrompt(prompt: string, provider: ProviderId, hasSession: boolean, history: HistoryEntry[] = [], partial?: Handoff): string {
  let missed = history
  if (hasSession) {
    let last = -1
    history.forEach((h, i) => {
      if (h.role === 'assistant' && h.agent === provider && !h.local) last = i
    })
    missed = last >= 0 ? history.slice(last + 1) : history
  }
  const blocks: string[] = []
  if (missed.length) {
    const lines = missed.map((h) => {
      const who = h.role === 'user' ? 'User' : `${AGENT_NAME(h.agent)}${h.local ? ' (local model)' : ''}`
      const files = h.files?.length ? `\n(Changed: ${h.files.join(', ')})` : ''
      return `${who}: ${h.text}${files}`
    })
    blocks.push(
      `<earlier_conversation note="${hasSession ? 'Turns other agents handled in this Worky chat since your last reply' : 'This Worky chat so far, handled by other agents'}. Treat it as context you already know.">\n${lines.join('\n\n')}\n</earlier_conversation>`
    )
  }
  if (partial) {
    blocks.push(
      `<handoff from="${partial.from}" reason="${partial.why}">\n${partial.from} was working on this request and stopped before finishing. Its last progress:\n${partial.text}\nAny files it changed are already in the workspace. Check what is done, then continue from there instead of starting over.\n</handoff>`
    )
  }
  return blocks.length ? `${blocks.join('\n\n')}\n\n${prompt}` : prompt
}

import { estimateTokens, parseArgs, type LoopMessage } from '@shared/agent'
import type { HistoryEntry } from '@shared/types'

/**
 * What a long task must never lose: the goal, the agent's own plan, the facts it noted and where it
 * got to. The engine keeps this up to date from the tool calls and shows it to the model before
 * every step, so it survives however much older history is folded away. A plan here is the
 * agent's, not a script: it rewrites it (TodoWrite) whenever what it sees calls for another way.
 */

export type TodoStatus = 'pending' | 'in_progress' | 'completed'
export interface Todo {
  content: string
  status: TodoStatus
}

export interface TaskState {
  goal: string
  todos: Todo[]
  /** Facts the agent saved with TaskNote: numbers, paths, IDs, decisions it will need later. */
  notes: string[]
  /** The newest steps, one line each ("Read data/part3.txt: ok"). */
  recent: string[]
  /** What the folded part of the conversation held, written when it was folded. */
  summary: string
  steps: number
  /** How many times the agent rewrote its plan after it started. */
  replans: number
}

const MAX_NOTES = 40
const MAX_RECENT = 12

export function newTaskState(goal: string, seed?: Partial<TaskState>): TaskState {
  return {
    goal: goal.trim().slice(0, 2000),
    todos: seed?.todos?.map((t) => ({ ...t })) ?? [],
    notes: [...(seed?.notes ?? [])].slice(-MAX_NOTES),
    recent: [],
    summary: seed?.summary ?? '',
    steps: 0,
    replans: 0
  }
}

/** Reads a TodoWrite call's list, keeping only well-formed items. */
export function readTodos(args: Record<string, unknown>): Todo[] {
  const list = Array.isArray(args.todos) ? args.todos : []
  return list
    .map((t: any) => ({ content: String(t?.content ?? '').trim().slice(0, 200), status: (['pending', 'in_progress', 'completed'].includes(t?.status) ? t.status : 'pending') as TodoStatus }))
    .filter((t) => t.content)
    .slice(0, 30)
}

/** Records one finished tool step in the state. */
export function noteStep(state: TaskState, name: string, args: Record<string, unknown>, output: string, error: boolean) {
  if (name === 'TodoWrite' && !error) {
    const next = readTodos(args)
    if (next.length) {
      // A changed set of items (not just their ticks) means the agent re-planned.
      const before = state.todos.map((t) => t.content).join('\n')
      if (state.todos.length && before !== next.map((t) => t.content).join('\n')) state.replans++
      state.todos = next
    }
  }
  if (name === 'TaskNote' && !error) {
    const note = String(args.note ?? '').trim().slice(0, 300)
    if (note && !state.notes.includes(note)) state.notes = [...state.notes, note].slice(-MAX_NOTES)
  }
  const target = String(args.file_path ?? args.path ?? args.url ?? args.command ?? args.query ?? args.name ?? args.text ?? '').replace(/\s+/g, ' ').slice(0, 80)
  const first = output.split('\n').find((l) => l.trim())?.trim().slice(0, 100) ?? ''
  state.recent = [...state.recent, `${name}${target ? ` ${target}` : ''}: ${error ? `failed (${first})` : 'ok'}`].slice(-MAX_RECENT)
}

/** The goal in the person's words: for "continue" or "yes", the request it continues as well. */
export function goalFor(prompt: string, history: HistoryEntry[] | undefined, continues: boolean): string {
  const now = prompt.trim()
  const before = [...(history ?? [])].reverse().find((h) => h.role === 'user')?.text.trim()
  if (continues && before && now.length < 120) return `${before.slice(0, 1500)}\n(Then: ${now})`
  return now.slice(0, 2000)
}

/** What a follow-up carries over from the task it continues: only one that stopped unfinished. */
export function seedFrom(prev: TaskState | undefined, continues: boolean): Partial<TaskState> | undefined {
  if (!prev || !continues || !unfinished(prev).length) return undefined
  return { todos: prev.todos, notes: prev.notes, summary: prev.summary }
}

/** Items still to do. */
export function unfinished(state: TaskState): Todo[] {
  return state.todos.filter((t) => t.status !== 'completed')
}

const MARK: Record<TodoStatus, string> = { completed: '[x]', in_progress: '[>]', pending: '[ ]' }

/** The state as the model sees it before each step. */
export function renderState(state: TaskState): string {
  const parts = [`Task state (Worky keeps this up to date; it is always current, older messages may have been folded away):`, `Goal: ${state.goal}`]
  if (state.todos.length) parts.push(`Your plan (change it with TodoWrite whenever the situation calls for another way):\n${state.todos.map((t) => `${MARK[t.status]} ${t.content}`).join('\n')}`)
  if (state.notes.length) parts.push(`Your notes (TaskNote):\n${state.notes.map((n) => `- ${n}`).join('\n')}`)
  if (state.summary) parts.push(`Earlier in this task (folded):\n${state.summary}`)
  if (state.recent.length) parts.push(`Latest steps (${state.steps} so far):\n${state.recent.map((r) => `- ${r}`).join('\n')}`)
  parts.push('Decide the next step from the goal and what you see now. When everything is done and checked, give the final answer.')
  return parts.join('\n\n')
}

/**
 * Where the conversation can be folded: everything after the person's request (at `start`) and
 * before the newest `keep` messages, cut at the start of an assistant turn so no tool call is
 * separated from its result. Returns [from, to) or null when there is nothing worth folding.
 */
export function foldRange(messages: LoopMessage[], start: number, keep = 12): [number, number] | null {
  const from = start + 1
  let to = messages.length - keep
  while (to > from && messages[to]?.role !== 'assistant') to--
  if (to - from < 4) return null
  return [from, to]
}

/** The folded part as plain text for the summariser: calls, results (shortened) and replies. */
export function transcriptOf(messages: LoopMessage[], max = 60_000): string {
  const lines: string[] = []
  for (const m of messages) {
    if (m.role === 'assistant') {
      if (m.content) lines.push(`Assistant: ${m.content.slice(0, 1500)}`)
      for (const c of m.tool_calls ?? []) {
        const args = parseArgs(c.function.arguments) ?? {}
        lines.push(`Call ${c.function.name} ${JSON.stringify(args).slice(0, 400)}`)
      }
    } else if (m.role === 'tool') lines.push(`Result: ${m.content.slice(0, 2500)}`)
    else if (m.role === 'user') lines.push(`Note: ${m.content.slice(0, 1500)}`)
  }
  const text = lines.join('\n')
  // The end of the folded part matters most for what comes next; the start is in the notes.
  return text.length > max ? `… (start omitted)\n${text.slice(-max)}` : text
}

/**
 * Replace messages [from, to) with one message holding their summary. The state keeps the summary
 * too (renderState shows it), so a later fold adds to it rather than losing it.
 */
export function fold(messages: LoopMessage[], range: [number, number], summary: string, state: TaskState): number {
  const [from, to] = range
  const count = to - from
  const text = summary.trim() || 'Earlier steps were folded to keep the conversation focused; the task state above lists the plan, notes and latest steps.'
  state.summary = (state.summary ? `${state.summary}\n${text}` : text).slice(-6000)
  const marker: LoopMessage = { role: 'user', content: `[${count} earlier messages of this task were folded into the task state to keep the conversation focused. Use your notes and the summary there; read files again if you need their exact contents.]` }
  messages.splice(from, count, marker)
  return count
}

export const SUMMARY_SYSTEM = `You compress the earlier part of an AI agent's long task into working memory it will rely on after those messages are gone.
Write plain bullet points, at most 25, in the language of the task. Keep every concrete fact the agent found or produced: numbers, totals, names, file paths, IDs, URLs, error messages, decisions taken and why, what was changed, what was checked and how. Say what was tried and failed so it is not repeated. End with one bullet "Next:" on where the work stood.
No commentary, no headings, nothing invented.`

/** Whether the conversation has grown enough to fold. */
export function shouldFold(messages: LoopMessage[], budget: number): boolean {
  return estimateTokens(messages) > budget
}

// ── finishing: is the task really done? ──

export interface Completion {
  done: boolean
  missing: string[]
}

/** Reads the final check's verdict on completion ({"done": bool, "missing": [..]}). Unreadable counts as done. */
export function parseCompletion(text: string): Completion {
  try {
    const v = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''))
    const missing = (Array.isArray(v?.missing) ? v.missing : []).map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 6)
    return { done: v?.done !== false, missing }
  } catch {
    return { done: true, missing: [] }
  }
}

/** The nudge when the plan still has open items as the agent tries to finish. */
export function openItemsPrompt(open: Todo[]): string {
  return `Before you finish: your plan still has unfinished items:\n${open.map((t) => `- ${t.content}`).join('\n')}\n\nDo them now. If one turned out to be unnecessary or impossible, update the plan with TodoWrite (mark it completed only if it is really done; otherwise remove it and say why in your answer). Do not stop with the task half done. The user sees only the answer you write at the very end.`
}

/** The nudge when the check finds parts of the request not done yet. */
export function missingPrompt(missing: string[]): string {
  return `A check of your work against the request found parts that aren't done yet:\n${missing.map((m) => `- ${m}`).join('\n')}\n\nContinue and do them, then check the result. If one truly can't be done with your tools, or needs the user (a decision, a login, a permission), say exactly that in your final answer instead. The user sees only the answer you write at the very end.`
}

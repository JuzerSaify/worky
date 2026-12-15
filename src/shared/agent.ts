/**
 * The pure parts of Worky's agent loop, kept free of Electron and the network so they are
 * unit-tested: repairing a model's tool arguments, spotting loops, keeping the conversation
 * inside the context window, and reading the fact-checker's verdict.
 */

/** A message in the loop, in the OpenAI-compatible shape DeepSeek speaks. */
export type LoopMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string }
  | { role: 'assistant'; content: string | null; tool_calls?: Array<{ id: string; type: 'function'; function: { name: string; arguments: string } }>; reasoning_content?: string }
  | { role: 'tool'; tool_call_id: string; content: string }

/**
 * Parse a tool call's arguments, repairing what models commonly get wrong: a code fence around
 * the JSON, trailing commas, raw newlines inside strings, a missing closing brace. Returns null
 * when it can't be read.
 */
export function parseArgs(raw: string | undefined): Record<string, unknown> | null {
  const text = (raw ?? '').trim()
  if (!text) return {}
  const attempts: string[] = [text]
  let t = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '')
  attempts.push(t)
  t = t.replace(/,\s*([}\]])/g, '$1')
  attempts.push(t)
  // Raw control characters inside strings.
  let inStr = false
  let esc = false
  let fixed = ''
  for (const ch of t) {
    if (inStr) {
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === '"') inStr = false
      else if (ch === '\n') {
        fixed += '\\n'
        continue
      } else if (ch === '\r') continue
      else if (ch === '\t') {
        fixed += '\\t'
        continue
      }
    } else if (ch === '"') inStr = true
    fixed += ch
  }
  attempts.push(fixed)
  // Unbalanced: close what's open.
  const opens = (fixed.match(/{/g)?.length ?? 0) - (fixed.match(/}/g)?.length ?? 0)
  if (opens > 0) attempts.push(fixed + (inStr ? '"' : '') + '}'.repeat(opens))
  for (const a of attempts) {
    try {
      const v = JSON.parse(a)
      if (v && typeof v === 'object' && !Array.isArray(v)) return v as Record<string, unknown>
    } catch {
      /* next */
    }
  }
  return null
}

/** Same tool, same arguments (key order ignored). */
export function callSignature(name: string, args: Record<string, unknown>): string {
  const norm = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(norm) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, norm((v as Record<string, unknown>)[k])])) : v
  return `${name}:${JSON.stringify(norm(args))}`
}

/** Tools that only look: several in one turn run at the same time. */
export function isParallelSafe(name: string): boolean {
  return /^(Read|LS|Glob|Grep|WebFetch|WebSearch)$/.test(name)
}

const CHARS_PER_TOKEN = 3.2

export function estimateTokens(messages: LoopMessage[]): number {
  let chars = 0
  for (const m of messages) {
    chars += (m.content ?? '').length + 12
    if (m.role === 'assistant') {
      chars += (m.reasoning_content ?? '').length
      for (const c of m.tool_calls ?? []) chars += c.function.arguments.length + c.function.name.length + 16
    }
  }
  return Math.ceil(chars / CHARS_PER_TOKEN)
}

function shrink(text: string, keep: number): string {
  if (text.length <= keep) return text
  const head = Math.floor(keep * 0.6)
  const tail = keep - head
  return `${text.slice(0, head)}\n… [${text.length - keep} characters trimmed to save context; run the tool again if you need them] …\n${text.slice(-tail)}`
}

/**
 * Keep the conversation under budget (in tokens), oldest material first: reasoning from earlier
 * turns goes, then old tool results are trimmed to their start and end, then old tool-call
 * arguments (file contents written long ago). The system prompt, the user's messages and the
 * latest steps are never touched. Returns how many messages changed.
 */
export function compact(messages: LoopMessage[], budget: number, keepRecent = 8): number {
  if (estimateTokens(messages) <= budget) return 0
  let changed = 0
  const cut = Math.max(0, messages.length - keepRecent)
  for (let i = 0; i < cut; i++) {
    const m = messages[i]
    if (m.role === 'assistant' && m.reasoning_content) {
      delete m.reasoning_content
      changed++
    }
  }
  for (const keep of [1200, 400, 160]) {
    if (estimateTokens(messages) <= budget) break
    for (let i = 0; i < cut; i++) {
      const m = messages[i]
      if (m.role === 'tool' && m.content.length > keep) {
        m.content = shrink(m.content, keep)
        changed++
      } else if (m.role === 'assistant') {
        for (const c of m.tool_calls ?? []) {
          if (c.function.arguments.length > keep * 2) {
            const args = parseArgs(c.function.arguments) ?? {}
            for (const [k, v] of Object.entries(args)) if (typeof v === 'string' && v.length > keep) args[k] = shrink(v, keep)
            c.function.arguments = JSON.stringify(args)
            changed++
          }
        }
      }
    }
  }
  return changed
}

export interface Verdict {
  ok: boolean
  /** Claims in the answer that the evidence doesn't support, or contradicts. */
  problems: string[]
}

/** The fact-checker answers in JSON; anything unreadable counts as a pass (never block on the checker). */
export function parseVerdict(text: string): Verdict {
  try {
    const j = JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')) as { ok?: unknown; problems?: unknown }
    const problems = Array.isArray(j.problems) ? j.problems.map((p) => String(typeof p === 'object' && p ? ((p as { claim?: string; issue?: string }).issue ?? (p as { claim?: string }).claim ?? JSON.stringify(p)) : p)).filter((p) => p.trim().length > 3) : []
    const ok = j.ok === false ? problems.length === 0 : true
    return { ok: ok && problems.length === 0, problems: problems.slice(0, 6) }
  } catch {
    return { ok: true, problems: [] }
  }
}

/** One line per step for the fact-checker: what ran and what came back, briefly. */
export function evidenceLine(name: string, args: Record<string, unknown>, output: string, error: boolean, max = 700): string {
  const key = ['file_path', 'path', 'command', 'pattern', 'url', 'query', 'target', 'text'].find((k) => typeof args[k] === 'string')
  const what = key ? `${name}(${String(args[key]).slice(0, 160)})` : name
  const out = output.length > max ? `${output.slice(0, Math.floor(max * 0.55))} … ${output.slice(-Math.floor(max * 0.45))}` : output
  return `- ${what} → ${error ? 'FAILED: ' : ''}${out.replace(/\s+/g, ' ').trim()}`
}

/** Whether a finished turn deserves a fact-check: it claims results from real work. */
export function worthChecking(answer: string, toolSteps: number): boolean {
  if (toolSteps === 0) return false
  if (answer.trim().length < 80) return false
  return true
}

/** A plan Worky proposes before it acts: one line on the approach and a few checkable steps. */
export interface ProposedPlan {
  summary: string
  steps: string[]
}

/**
 * Reads the planner's JSON ({"act": bool, "summary": "...", "steps": ["..."]}). Returns null when
 * the task needs no plan (a question, a one-step job) or the reply can't be read, so the run just
 * goes ahead.
 */
export function parseProposedPlan(text: string): ProposedPlan | null {
  let v: unknown
  try {
    v = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/g, ''))
  } catch {
    return null
  }
  if (!v || typeof v !== 'object') return null
  const o = v as { act?: unknown; summary?: unknown; steps?: unknown }
  if (o.act === false) return null
  const steps = (Array.isArray(o.steps) ? o.steps : [])
    .map((s) => (typeof s === 'string' ? s : typeof (s as { step?: unknown })?.step === 'string' ? (s as { step: string }).step : ''))
    .map((s) => s.replace(/^\s*(?:\d+[.)]|[-*•])\s*/, '').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .slice(0, 8)
  if (steps.length < 2) return null
  return { summary: typeof o.summary === 'string' ? o.summary.trim().slice(0, 300) : '', steps: steps.map((s) => s.slice(0, 160)) }
}

/**
 * Whether to show the plan and wait for a yes before acting. Auto: tasks that act on the
 * computer, its files or the web, and the hardest code work; never quick questions, research or
 * writing, which change nothing.
 */
export function shouldPlanFirst(setting: 'auto' | 'always' | 'off' | undefined, plan: { category: string; effort: string }, followUp = false): boolean {
  if (setting === 'off') return false
  if (['quick', 'research', 'writing'].includes(plan.category)) return false
  if (setting === 'always') return true
  if (followUp) return false
  if (['computer', 'files', 'browser'].includes(plan.category)) return true
  return ['code', 'debug', 'architecture'].includes(plan.category) && (plan.effort === 'xhigh' || plan.effort === 'max')
}

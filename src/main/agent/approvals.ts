import { basename } from 'node:path'
import type { AgentEvent, ApprovalAnswer, ApprovalRequest } from '@shared/types'

/**
 * Approval requests from agents. In Balanced mode Claude Code is started with
 * `--permission-prompt-tool mcp__worky__worky_approve`, so any action outside its allowed list
 * reaches Worky as a tool call instead of being refused. Worky shows a card in the chat and
 * answers with Claude Code's permission-prompt result once the user decides.
 */

export type PromptResult = { behavior: 'allow'; updatedInput: Record<string, unknown> } | { behavior: 'deny'; message: string }

const TIMEOUT_MS = 15 * 60_000

interface Pending {
  runId: string
  request: ApprovalRequest
  input: Record<string, unknown>
  settle(answer: ApprovalAnswer | 'expired'): void
}

const pending = new Map<string, Pending>()
/** Rules allowed for the rest of a run: the chat's saved rules plus any "Always allow" picked during it. */
const runRules = new Map<string, Set<string>>()
let seq = 0

/** Commands whose first word alone says little: rules keep the subcommand ("git push", "docker run"). */
const SUBCOMMANDS = new Set(['git', 'npm', 'pnpm', 'yarn', 'bun', 'npx', 'docker', 'kubectl', 'gh', 'cargo', 'go', 'pip', 'pip3', 'brew', 'apt', 'apt-get', 'dotnet', 'terraform', 'aws', 'gcloud', 'az', 'helm', 'systemctl', 'winget', 'choco', 'uv', 'poetry'])
const RULE_RX = /^[A-Za-z_][\w-]*(\([^()\n]{1,200}\))?$/

export function isValidRule(rule: string): boolean {
  return RULE_RX.test(rule)
}

function commandPrefix(command: string): string | undefined {
  const words = command.trim().split(/\s+/)
  // Skip leading env assignments (FOO=1 cmd).
  while (words.length && /^\w+=/.test(words[0])) words.shift()
  const [first, second] = words
  if (!first || /[|&;<>`$(]/.test(first)) return undefined
  if (SUBCOMMANDS.has(first) && second && /^[a-z][\w:-]*$/i.test(second)) return `${first} ${second}`
  return first
}

function hostOf(url: string): string | undefined {
  try {
    return new URL(url).hostname || undefined
  } catch {
    return undefined
  }
}

const str = (v: unknown) => (typeof v === 'string' ? v : v == null ? '' : JSON.stringify(v, null, 2))

/** Turn a raw tool call into something a person can decide on at a glance. */
export function describeAction(tool: string, input: Record<string, unknown>): Omit<ApprovalRequest, 'id'> {
  const reason = typeof input.description === 'string' ? input.description : undefined
  if (tool === 'Bash' || tool === 'PowerShell') {
    const command = str(input.command)
    // Compound commands (pipes, &&) get no rule: allowing a prefix would allow whatever follows it.
    const prefix = /[|&;`]|\$\(/.test(command) ? undefined : commandPrefix(command)
    return {
      tool,
      kind: 'command',
      title: 'Run a command',
      detail: command,
      reason,
      ...(prefix ? { rule: `${tool}(${prefix}:*)`, ruleLabel: `Always allow \`${prefix}\` in this chat` } : {})
    }
  }
  if (['Edit', 'MultiEdit', 'Write', 'WriteDocument', 'NotebookEdit'].includes(tool)) {
    const path = str(input.file_path ?? input.notebook_path ?? input.path)
    const review = typeof input.diff === 'string'
    const newFile = input.newFile === true
    return {
      tool,
      kind: 'edit',
      // Reviewing, the diff says whether the file is new; otherwise all we know is the tool.
      title: `${review ? (newFile ? 'Create' : tool === 'Write' || tool === 'WriteDocument' ? 'Replace' : 'Edit') : tool === 'Write' || tool === 'WriteDocument' ? 'Write' : 'Edit'} ${basename(path) || 'a file'}`,
      detail: path,
      reason,
      ...(review
        ? { diff: String(input.diff), additions: Number(input.additions) || 0, deletions: Number(input.deletions) || 0, newFile, truncated: input.truncated === true }
        : {}),
      // Reviewing, "Apply all" covers every file change in the chat ('Files'), not just this tool.
      rule: review ? 'Files' : tool,
      ruleLabel: review ? 'Apply all changes in this chat' : 'Always allow file edits in this chat'
    }
  }
  if (tool === 'WebFetch') {
    const url = str(input.url)
    const host = hostOf(url)
    return {
      tool,
      kind: 'web',
      title: host ? `Fetch a page from ${host}` : 'Fetch a web page',
      detail: url,
      reason,
      ...(host ? { rule: `WebFetch(domain:${host})`, ruleLabel: `Always allow ${host} in this chat` } : {})
    }
  }
  if (tool.startsWith('mcp__')) {
    const [, server, ...rest] = tool.split('__')
    const name = rest.join('__').replace(/_/g, ' ')
    return { tool, kind: 'mcp', title: `Use ${name || tool} (${server})`, detail: str(input).slice(0, 1200), reason, rule: tool, ruleLabel: 'Always allow this tool in this chat' }
  }
  return { tool, kind: 'other', title: `Use ${tool}`, detail: str(input).slice(0, 1200), reason, rule: tool, ruleLabel: `Always allow ${tool} in this chat` }
}

/** Whether a Claude Code style rule ("Bash(git push:*)", "WebFetch(domain:x)", "Edit") covers a call. */
const FILE_TOOLS = ['Edit', 'MultiEdit', 'Write', 'WriteDocument', 'NotebookEdit']

export function ruleMatches(rule: string, tool: string, input: Record<string, unknown>): boolean {
  const m = rule.match(/^([^(]+)(?:\((.*)\))?$/)
  if (!m) return false
  // 'Files': every kind of file change, from "Apply all changes in this chat" while reviewing.
  if (m[1] === 'Files' && m[2] === undefined) return FILE_TOOLS.includes(tool)
  if (m[1] !== tool) return false
  const arg = m[2]
  if (arg === undefined) return true
  if (tool === 'Bash' || tool === 'PowerShell') {
    const command = str(input.command).trim()
    if (/[|&;`]|\$\(/.test(command)) return false
    const prefix = arg.endsWith(':*') ? arg.slice(0, -2) : arg
    return arg.endsWith(':*') ? command === prefix || command.startsWith(prefix + ' ') : command === prefix
  }
  if (tool === 'WebFetch' && arg.startsWith('domain:')) return hostOf(str(input.url)) === arg.slice(7)
  return false
}

export function startApprovals(runId: string, rules: string[] = []) {
  runRules.set(runId, new Set(rules.filter(isValidRule)))
}

type Outcome = 'allowed' | 'denied' | 'expired'

/** The note the person left with their last no, per request, read once by requestApproval. */
const notes = new Map<string, string>()

/** Show a card and wait for the user. Resolves how it ended. */
function ask(runId: string, described: Omit<ApprovalRequest, 'id'>, input: Record<string, unknown>, send: (e: AgentEvent) => void, onAsk?: (r: ApprovalRequest) => void, onId?: (id: string) => void): Promise<Outcome> {
  const request: ApprovalRequest = { id: `ap-${Date.now().toString(36)}-${++seq}`, ...described }
  onId?.(request.id)
  send({ type: 'approval', runId, request })
  onAsk?.(request)
  return new Promise((resolve) => {
    const timer = setTimeout(() => entry.settle('expired'), TIMEOUT_MS)
    const entry: Pending = {
      runId,
      request,
      input,
      settle(answer) {
        if (!pending.delete(request.id)) return
        clearTimeout(timer)
        if (answer === 'expired') {
          send({ type: 'approval-resolved', runId, id: request.id, state: 'expired' })
          return resolve('expired')
        }
        if (!answer.allow && answer.note) notes.set(request.id, answer.note)
        const rule = answer.allow && answer.remember && request.rule && isValidRule(request.rule) ? request.rule : undefined
        if (rule) runRules.get(runId)?.add(rule)
        send({ type: 'approval-resolved', runId, id: request.id, state: answer.allow ? 'allowed' : 'denied', ...(rule ? { rule } : {}), ...(!answer.allow && answer.note ? { note: answer.note } : {}) })
        resolve(answer.allow ? 'allowed' : 'denied')
        // Other requests waiting in this run that the new rule now covers.
        if (rule) for (const p of [...pending.values()]) if (p.runId === runId && ruleMatches(rule, p.request.tool, p.input)) p.settle({ allow: true })
      }
    }
    pending.set(request.id, entry)
  })
}

/** Ask the user; resolves with Claude Code's permission-prompt answer. */
export async function requestApproval(runId: string, tool: string, input: Record<string, unknown>, send: (e: AgentEvent) => void, onAsk?: (r: ApprovalRequest) => void): Promise<PromptResult> {
  const rules = runRules.get(runId)
  if (!rules) return { behavior: 'deny', message: 'This run has ended.' }
  if ([...rules].some((r) => ruleMatches(r, tool, input))) return { behavior: 'allow', updatedInput: input }
  let id = ''
  const outcome = await ask(runId, describeAction(tool, input), input, send, onAsk, (i) => (id = i))
  if (outcome === 'allowed') return { behavior: 'allow', updatedInput: input }
  const note = notes.get(id)
  notes.delete(id)
  if (note) return { behavior: 'deny', message: `The user said no to this, and said: "${note}". Do what they asked instead; don't repeat the same action.` }
  return {
    behavior: 'deny',
    message:
      outcome === 'expired'
        ? 'The user did not answer this permission request. Do not retry it; finish what you can without it and list what still needs their approval.'
        : 'The user denied this action. Do not try it again in another way; continue without it or ask them what they would like instead.'
  }
}

/** A one-off confirmation (browser guardrails). Never remembered: each risky step is asked. */
export async function confirmAction(runId: string, request: Omit<ApprovalRequest, 'id' | 'rule' | 'ruleLabel'>, send: (e: AgentEvent) => void, onAsk?: (r: ApprovalRequest) => void): Promise<Outcome> {
  if (!runRules.has(runId)) return 'denied'
  return ask(runId, request, {}, send, onAsk)
}

export function answerApproval(id: string, answer: ApprovalAnswer): boolean {
  const p = pending.get(id)
  if (!p) return false
  p.settle(answer)
  return true
}

/** End of a run (finished or canceled): expire whatever is still waiting. */
export function endApprovals(runId: string) {
  for (const p of [...pending.values()]) if (p.runId === runId) p.settle('expired')
  runRules.delete(runId)
}

/** Anything, in any run, waiting on the person. */
export function anyPendingApproval(): boolean {
  return pending.size > 0
}

export function hasPendingApproval(runId: string): boolean {
  return [...pending.values()].some((p) => p.runId === runId)
}

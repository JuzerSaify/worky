import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { AgentEvent, Autonomy, RunPlan } from '@shared/types'
import { DeepSeekError, streamChat, type ChatMessage, type ToolCallOut, type ToolSpec } from '../deepseek/api'
import { readRpc } from '../connectors/mcp'
import { INIT_REQUEST } from '../connectors/oauth'
import { prettyToolName, toolTitle } from '../providers/adapters'
import type { ToolBridge } from '../bridge/server'
import type { RunConnector } from '../connectors'
import type { PromptResult } from './approvals'

/**
 * DeepSeek as a Worky agent. There is no CLI: Worky runs the agent loop itself against the
 * DeepSeek Chat Completions API. Each turn streams text and reasoning, then runs the tool calls
 * the model asked for and feeds the results back, until the model answers without tools.
 *
 * Tools:
 *  - files and commands in the chat's folder (Read, Write, Edit, LS, Glob, Grep, Bash), gated by
 *    the chat's permission mode and Worky's approval cards;
 *  - Worky's own tools over the loopback bridge (browser, artifacts, memory, notifications);
 *  - every connected app, through Worky's MCP proxy (Streamable HTTP).
 */

export type DeepSeekOutcome = 'ok' | 'error' | 'retry' | 'limit'

export interface DeepSeekRun {
  runId: string
  plan: RunPlan
  model: string
  cwd: string
  autonomy: Autonomy
  /** Ask the person before risky actions (Balanced mode with approvals on). */
  approvals: boolean
  instructions: string
  prompt: string
  bridge: ToolBridge | null
  connectors: RunConnector[]
  maxSteps: number
  signal: AbortSignal
  send: (e: AgentEvent) => void
  approve: (tool: string, input: Record<string, unknown>) => Promise<PromptResult>
}

const MAX_OUTPUT = 12_000

function clip(s: string, n = MAX_OUTPUT): string {
  return s.length > n ? `${s.slice(0, n)}\n… (${s.length - n} more characters)` : s
}

// ───────────────────────────── native tools ─────────────────────────────

const NATIVE: ToolSpec[] = [
  {
    type: 'function',
    function: {
      name: 'Read',
      description: 'Read a text file. Paths may be relative to the workspace. Use offset/limit (1-based lines) for large files.',
      parameters: {
        type: 'object',
        properties: { file_path: { type: 'string' }, offset: { type: 'integer' }, limit: { type: 'integer' } },
        required: ['file_path']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'LS',
      description: 'List a directory (folders end with /).',
      parameters: { type: 'object', properties: { path: { type: 'string', description: 'Defaults to the workspace' } } }
    }
  },
  {
    type: 'function',
    function: {
      name: 'Glob',
      description: 'Find files by name pattern, e.g. "**/*.tsx" or "src/**/config.*". Skips node_modules, .git and build folders.',
      parameters: { type: 'object', properties: { pattern: { type: 'string' } }, required: ['pattern'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'Grep',
      description: 'Search file contents with a regular expression. Returns file:line: text matches.',
      parameters: {
        type: 'object',
        properties: { pattern: { type: 'string' }, path: { type: 'string', description: 'Folder or file to search; defaults to the workspace' }, glob: { type: 'string', description: 'Only files matching this name pattern' } },
        required: ['pattern']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'Write',
      description: 'Create or overwrite a file with the full content.',
      parameters: { type: 'object', properties: { file_path: { type: 'string' }, content: { type: 'string' } }, required: ['file_path', 'content'] }
    }
  },
  {
    type: 'function',
    function: {
      name: 'Edit',
      description: 'Replace an exact snippet in a file. old_string must appear exactly once unless replace_all is true. Read the file first.',
      parameters: {
        type: 'object',
        properties: { file_path: { type: 'string' }, old_string: { type: 'string' }, new_string: { type: 'string' }, replace_all: { type: 'boolean' } },
        required: ['file_path', 'old_string', 'new_string']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'Bash',
      description:
        'Run a shell command in the workspace (PowerShell on Windows, bash elsewhere) and get its output. Non-interactive only; commands time out after 5 minutes by default.',
      parameters: {
        type: 'object',
        properties: { command: { type: 'string' }, description: { type: 'string', description: 'One short sentence: why you run it' }, timeout_ms: { type: 'integer' } },
        required: ['command']
      }
    }
  }
]

const READ_ONLY = new Set(['Read', 'LS', 'Glob', 'Grep'])
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.venv', 'venv', '__pycache__', 'target', '.turbo', '.cache', 'coverage'])

/** Commands that only read: Balanced mode runs them without asking. */
const SAFE_COMMAND =
  /^(ls|dir|pwd|cat|type|head|tail|wc|echo|which|where|whoami|date|node -v|node --version|npm -v|python --version|git (status|diff|log|show|branch|remote -v|rev-parse)|npm (test|run (test|lint|build|typecheck|check))|pnpm (test|run (test|lint|build|typecheck|check)|lint|typecheck)|yarn (test|lint|build|typecheck)|bun (test|run (test|lint|build))|npx (tsc|vitest|jest|eslint|prettier --check)|pytest|go (test|build|vet)|cargo (test|build|check|clippy)|tsc( |$))/i

function resolvePath(cwd: string, p: unknown): string {
  const s = String(p ?? '').trim() || '.'
  return isAbsolute(s) ? s : resolve(cwd, s)
}

function inside(cwd: string, p: string): boolean {
  const rel = relative(cwd, p)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

function globToRegex(glob: string): RegExp {
  let rx = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*' && glob[i + 1] === '*') {
      rx += '.*'
      i++
      if (glob[i + 1] === '/') i++
    } else if (c === '*') rx += '[^/]*'
    else if (c === '?') rx += '[^/]'
    else if (c === '{') {
      const end = glob.indexOf('}', i)
      if (end > i) {
        rx += `(${glob.slice(i + 1, end).split(',').map((x) => x.replace(/[.+^$()|[\]\\]/g, '\\$&')).join('|')})`
        i = end
      } else rx += '\\{'
    } else rx += c.replace(/[.+^$()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${rx}$`, 'i')
}

function* walk(root: string, limit = 20_000): Generator<string> {
  const stack = [root]
  let seen = 0
  while (stack.length && seen < limit) {
    const dir = stack.pop()!
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) stack.push(join(dir, e.name))
      } else if (e.isFile()) {
        seen++
        yield join(dir, e.name)
      }
    }
  }
}

const rel = (cwd: string, p: string) => relative(cwd, p).split(sep).join('/') || '.'

function runCommand(command: string, cwd: string, timeoutMs: number, signal: AbortSignal): Promise<string> {
  return new Promise((done) => {
    const win = process.platform === 'win32'
    const child = win
      ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], { cwd, windowsHide: true })
      : spawn(process.env.SHELL || '/bin/bash', ['-lc', command], { cwd })
    let out = ''
    const add = (b: Buffer) => {
      if (out.length < 400_000) out += b.toString('utf8')
    }
    child.stdout?.on('data', add)
    child.stderr?.on('data', add)
    child.stdin?.end()
    const kill = () => {
      try {
        child.kill(win ? undefined : 'SIGTERM')
      } catch {
        /* gone */
      }
    }
    const timer = setTimeout(() => {
      out += `\n[Stopped after ${Math.round(timeoutMs / 1000)}s]`
      kill()
    }, timeoutMs)
    const onAbort = () => kill()
    signal.addEventListener('abort', onAbort, { once: true })
    child.on('error', (err) => {
      clearTimeout(timer)
      done(`Couldn't run the command: ${err.message}`)
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      const text = out.trim() || '(no output)'
      done(code === 0 ? clip(text) : `${clip(text)}\n[exit code ${code}]`)
    })
  })
}

async function nativeTool(run: DeepSeekRun, name: string, a: Record<string, any>): Promise<{ text: string; error?: boolean }> {
  const cwd = run.cwd
  // Permission mode: Read only never writes; Balanced asks for commands outside the safe list and
  // for writes outside the workspace; Full access never asks.
  if (!READ_ONLY.has(name)) {
    if (run.autonomy === 'readonly') return { text: 'This chat is in Read only mode, so files can’t be changed and commands can’t run. Explain what you would do instead.', error: true }
    const outside = (name === 'Write' || name === 'Edit') && !inside(cwd, resolvePath(cwd, a.file_path))
    const risky = name === 'Bash' ? !SAFE_COMMAND.test(String(a.command ?? '').trim()) || /[|&;`]|\$\(|>/.test(String(a.command ?? '')) : outside
    if (run.autonomy === 'balanced' && run.approvals && risky) {
      const answer = await run.approve(name, name === 'Bash' ? { command: a.command, description: a.description } : { file_path: resolvePath(cwd, a.file_path) })
      if (answer.behavior === 'deny') return { text: answer.message, error: true }
    }
  }
  switch (name) {
    case 'Read': {
      const file = resolvePath(cwd, a.file_path)
      if (!existsSync(file)) return { text: `No file at ${file}.`, error: true }
      if (statSync(file).isDirectory()) return { text: `${file} is a folder; use LS.`, error: true }
      const lines = readFileSync(file, 'utf8').split(/\r?\n/)
      const from = Math.max(1, Number(a.offset) || 1)
      const count = Math.min(Number(a.limit) || 2000, 4000)
      const slice = lines.slice(from - 1, from - 1 + count)
      const body = slice.map((l, i) => `${String(from + i).padStart(5)}\t${l.length > 2000 ? l.slice(0, 2000) + '…' : l}`).join('\n')
      const more = from - 1 + count < lines.length ? `\n… (${lines.length - (from - 1 + count)} more lines; read on with offset)` : ''
      return { text: clip(body + more, 60_000) }
    }
    case 'LS': {
      const dir = resolvePath(cwd, a.path)
      const entries = readdirSync(dir, { withFileTypes: true })
        .filter((e) => !e.name.startsWith('.git'))
        .sort((x, y) => Number(y.isDirectory()) - Number(x.isDirectory()) || x.name.localeCompare(y.name))
        .slice(0, 400)
        .map((e) => (e.isDirectory() ? `${e.name}/` : e.name))
      return { text: entries.join('\n') || '(empty)' }
    }
    case 'Glob': {
      const rx = globToRegex(String(a.pattern ?? '**/*').replace(/^\.\//, ''))
      const hits: string[] = []
      for (const f of walk(cwd)) {
        const r = rel(cwd, f)
        if (rx.test(r) || (!String(a.pattern).includes('/') && rx.test(r.split('/').pop()!))) hits.push(r)
        if (hits.length >= 300) break
      }
      return { text: hits.join('\n') || 'No files matched.' }
    }
    case 'Grep': {
      let rx: RegExp
      try {
        rx = new RegExp(String(a.pattern ?? ''), 'i')
      } catch (err) {
        return { text: `Invalid pattern: ${(err as Error).message}`, error: true }
      }
      const root = resolvePath(cwd, a.path)
      const only = a.glob ? globToRegex(String(a.glob)) : null
      const files = existsSync(root) && statSync(root).isFile() ? [root] : [...walk(root)]
      const hits: string[] = []
      for (const f of files) {
        const r = rel(cwd, f)
        if (only && !only.test(r) && !only.test(r.split('/').pop()!)) continue
        let text: string
        try {
          if (statSync(f).size > 1_500_000) continue
          text = readFileSync(f, 'utf8')
        } catch {
          continue
        }
        if (text.includes('\u0000')) continue
        const lines = text.split(/\r?\n/)
        for (let i = 0; i < lines.length; i++) {
          if (rx.test(lines[i])) hits.push(`${r}:${i + 1}: ${lines[i].trim().slice(0, 240)}`)
          if (hits.length >= 200) break
        }
        if (hits.length >= 200) break
      }
      return { text: hits.join('\n') || 'No matches.' }
    }
    case 'Write': {
      const file = resolvePath(cwd, a.file_path)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, String(a.content ?? ''))
      return { text: `Wrote ${rel(cwd, file)} (${String(a.content ?? '').split('\n').length} lines).` }
    }
    case 'Edit': {
      const file = resolvePath(cwd, a.file_path)
      if (!existsSync(file)) return { text: `No file at ${file}. Use Write to create it.`, error: true }
      const text = readFileSync(file, 'utf8')
      const from = String(a.old_string ?? '')
      const to = String(a.new_string ?? '')
      if (!from) return { text: 'old_string is empty.', error: true }
      const count = text.split(from).length - 1
      if (count === 0) return { text: 'old_string was not found. Read the file again and copy the snippet exactly.', error: true }
      if (count > 1 && !a.replace_all) return { text: `old_string appears ${count} times; add more context or set replace_all.`, error: true }
      writeFileSync(file, a.replace_all ? text.split(from).join(to) : text.replace(from, () => to))
      return { text: `Edited ${rel(cwd, file)}.` }
    }
    case 'Bash': {
      const timeout = Math.min(Math.max(Number(a.timeout_ms) || 300_000, 5_000), 30 * 60_000)
      return { text: await runCommand(String(a.command ?? ''), cwd, timeout, run.signal) }
    }
  }
  return { text: `Unknown tool ${name}.`, error: true }
}

// ───────────────────────────── MCP tools ─────────────────────────────

/** OpenAI-style function names: letters, digits, _ and -, at most 64 characters. */
function fnName(s: string): string {
  return s.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64)
}

interface RemoteTool {
  spec: ToolSpec
  /** The name the event stream and approvals use (mcp__server__tool). */
  display: string
  call(args: Record<string, unknown>): Promise<{ text: string; error?: boolean }>
  readOnly: boolean
}

function mcpText(result: any): { text: string; error?: boolean } {
  const parts = Array.isArray(result?.content) ? result.content : []
  const text = parts
    .map((c: any) => (c?.type === 'text' ? c.text : c?.type === 'image' ? '[image]' : c?.type === 'resource' ? (c.resource?.text ?? '[resource]') : ''))
    .filter(Boolean)
    .join('\n')
  return { text: clip(text || JSON.stringify(result ?? {}).slice(0, 4000)), error: Boolean(result?.isError) }
}

async function bridgeTools(run: DeepSeekRun): Promise<RemoteTool[]> {
  const b = run.bridge
  if (!b?.url) return []
  const h = { 'x-worky-token': b.token, 'x-worky-run': run.runId, 'content-type': 'application/json' }
  const r = await fetch(`${b.url}/tools`, { headers: h, signal: AbortSignal.timeout(8000) })
  if (!r.ok) return []
  const { tools } = (await r.json()) as { tools: Array<{ name: string; description: string; inputSchema: Record<string, unknown>; annotations?: { readOnlyHint?: boolean } }> }
  return tools
    .filter((t) => t.name !== 'worky_approve')
    .map((t) => ({
      spec: { type: 'function', function: { name: fnName(t.name), description: t.description, parameters: t.inputSchema ?? { type: 'object', properties: {} } } },
      display: `mcp__worky__${t.name}`,
      readOnly: true, // The bridge has its own guardrails (browser confirmations, blocked sites).
      call: async (args) => {
        const res = await fetch(`${b.url}/call`, { method: 'POST', headers: h, body: JSON.stringify({ name: t.name, arguments: args }), signal: run.signal })
        return mcpText(await res.json())
      }
    }))
}

/** A minimal Streamable HTTP MCP client for one connected app (through Worky's proxy). */
async function connectorTools(c: RunConnector, signal: AbortSignal): Promise<RemoteTool[]> {
  const base: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
  const post = (body: unknown, extra: Record<string, string> = {}, s: AbortSignal = AbortSignal.timeout(20_000)) =>
    fetch(c.url, { method: 'POST', headers: { ...base, ...extra }, body: JSON.stringify(body), signal: s })
  const r1 = await post(INIT_REQUEST)
  if (!r1.ok) return []
  const init = await readRpc(r1, 1)
  const session: Record<string, string> = {}
  const sid = r1.headers.get('mcp-session-id')
  if (sid) session['mcp-session-id'] = sid
  const pv = (init.result as { protocolVersion?: string } | undefined)?.protocolVersion
  if (pv) session['mcp-protocol-version'] = pv
  void (await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, session)).body?.cancel()
  const list: Array<{ name: string; description?: string; inputSchema?: Record<string, unknown>; annotations?: { readOnlyHint?: boolean } }> = []
  let cursor: string | undefined
  for (let page = 0, id = 2; page < 5; page++, id++) {
    const r = await post({ jsonrpc: '2.0', id, method: 'tools/list', params: cursor ? { cursor } : {} }, session)
    if (!r.ok) break
    const msg = await readRpc(r, id)
    const res = (msg.result ?? {}) as { tools?: typeof list; nextCursor?: string }
    list.push(...(res.tools ?? []))
    cursor = res.nextCursor
    if (!cursor) break
  }
  let callId = 100
  return list.map((t) => ({
    spec: {
      type: 'function',
      function: { name: fnName(`${c.id}__${t.name}`), description: `[${c.name}] ${t.description ?? t.name}`.slice(0, 1024), parameters: t.inputSchema ?? { type: 'object', properties: {} } }
    },
    display: `mcp__${c.id}__${t.name}`,
    readOnly: t.annotations?.readOnlyHint === true,
    call: async (args) => {
      const id = ++callId
      const r = await post({ jsonrpc: '2.0', id, method: 'tools/call', params: { name: t.name, arguments: args } }, session, signal)
      if (!r.ok) return { text: `${c.name} answered ${r.status}.`, error: true }
      const msg = await readRpc(r, id, 5 * 60_000)
      if (msg.error) return { text: String((msg.error as { message?: string }).message ?? 'The tool failed.'), error: true }
      return mcpText(msg.result)
    }
  }))
}

// ───────────────────────────── the loop ─────────────────────────────

const PREAMBLE = `You are running as a Worky agent on DeepSeek. You act through tools, step by step, until the task is done.
- Work in the user's folder with Read, LS, Glob, Grep, Write, Edit and Bash. Read before you edit; prefer Edit for small changes.
- Verify your work (run the tests or the build) when you change code, and fix what fails.
- Keep going without asking for confirmation unless something is genuinely ambiguous or risky.
- When you finish, reply with a short summary of what you did and anything the user should check.`

/** Runs the agent loop. Resolves how the attempt ended; errors are sent as 'error' events. */
export async function runDeepSeek(run: DeepSeekRun): Promise<DeepSeekOutcome> {
  const { send, runId } = run
  const remote: RemoteTool[] = []
  const [bridge, ...apps] = await Promise.allSettled([bridgeTools(run), ...run.connectors.map((c) => connectorTools(c, run.signal))])
  if (bridge.status === 'fulfilled') remote.push(...bridge.value)
  apps.forEach((a, i) => {
    if (a.status === 'fulfilled') remote.push(...a.value)
    else send({ type: 'log', runId, line: `DeepSeek couldn't load ${run.connectors[i].name}'s tools: ${String((a.reason as Error)?.message ?? a.reason)}` })
  })
  const byName = new Map(remote.map((t) => [t.spec.function.name, t]))
  // DeepSeek accepts up to 128 tools; native ones first, then Worky's, then the apps.
  const tools: ToolSpec[] = [...NATIVE, ...remote.map((t) => t.spec)].slice(0, 128)

  const messages: ChatMessage[] = [
    { role: 'system', content: `${PREAMBLE}\n\n${run.instructions}`.trim() },
    { role: 'user', content: run.prompt }
  ]
  let wroteText = false
  let steps = 0
  const reasoningModel = /reason|think|r1/i.test(run.model)
  let sendReasoningBack = true

  for (;;) {
    if (run.signal.aborted) return 'error'
    let result
    try {
      result = await streamChat(
        { model: run.model, messages, tools, ...(reasoningModel ? {} : { temperature: 0.3 }) },
        {
          text: (d) => {
            if (!wroteText && steps > 0) send({ type: 'text', runId, delta: '\n\n' })
            wroteText = true
            send({ type: 'text', runId, delta: d })
          },
          reasoning: (d) => send({ type: 'thinking', runId, delta: d })
        },
        run.signal
      )
    } catch (err) {
      if (run.signal.aborted) return 'error'
      if (err instanceof DeepSeekError) {
        // Older reasoning models reject their own reasoning sent back: retry once without it.
        if (err.kind === 'bad_request' && sendReasoningBack && /reasoning/i.test(err.message)) {
          sendReasoningBack = false
          for (const m of messages) if (m.role === 'assistant') delete m.reasoning_content
          continue
        }
        send({ type: 'error', runId, message: err.message })
        if (err.kind === 'balance' || err.kind === 'rate') return 'limit'
        return err.kind === 'auth' || (err.kind === 'network' && steps === 0) ? 'retry' : 'error'
      }
      send({ type: 'error', runId, message: `DeepSeek failed: ${(err as Error).message}` })
      return 'error'
    }
    if (result.usage) {
      send({
        type: 'usage',
        runId,
        inputTokens: result.usage.prompt_tokens,
        outputTokens: result.usage.completion_tokens,
        cachedTokens: result.usage.prompt_cache_hit_tokens
      })
    }
    if (!result.toolCalls.length) {
      if (result.finish === 'length') send({ type: 'notice', runId, level: 'warn', message: 'DeepSeek reached its output limit, so the reply may be cut short.' })
      return 'ok'
    }

    const assistant: ChatMessage = { role: 'assistant', content: result.content || null, tool_calls: result.toolCalls }
    if (result.reasoning && sendReasoningBack) assistant.reasoning_content = result.reasoning
    messages.push(assistant)
    wroteText = false

    for (const call of result.toolCalls) {
      if (run.signal.aborted) return 'error'
      messages.push({ role: 'tool', tool_call_id: call.id, content: await runTool(run, call, byName) })
    }
    steps++
    if (steps >= run.maxSteps) {
      send({ type: 'notice', runId, level: 'warn', message: `DeepSeek stopped after ${steps} steps (the limit in Settings → Agents). Say “continue” to let it go on.` })
      messages.push({ role: 'user', content: 'You have reached the step limit. Stop using tools now and summarize what you did and what is left.' })
      try {
        await streamChat({ model: run.model, messages, tools, tool_choice: 'none' }, { text: (d) => send({ type: 'text', runId, delta: d }), reasoning: () => {} }, run.signal)
      } catch {
        /* the summary is a courtesy */
      }
      return 'ok'
    }
  }
}

async function runTool(run: DeepSeekRun, call: ToolCallOut, remote: Map<string, RemoteTool>): Promise<string> {
  const { send, runId } = run
  let args: Record<string, any> = {}
  try {
    args = call.function.arguments ? JSON.parse(call.function.arguments) : {}
  } catch {
    send({ type: 'tool', runId, toolId: call.id, name: call.function.name, status: 'error', output: 'Invalid arguments' })
    return `The arguments were not valid JSON: ${call.function.arguments.slice(0, 300)}`
  }
  const tool = remote.get(call.function.name)
  const display = tool ? tool.display : call.function.name
  const connector = display.startsWith('mcp__') && !display.startsWith('mcp__worky__') ? display.split('__')[1] : undefined
  send({
    type: 'tool',
    runId,
    toolId: call.id,
    name: prettyToolName(display),
    title: toolTitle(display, args),
    input: clip(JSON.stringify(args, null, 2), 2000),
    status: 'running',
    connector
  })
  let out: { text: string; error?: boolean }
  try {
    if (tool) {
      // Apps that change things ask first in Balanced mode, like the CLIs do.
      if (connector && !tool.readOnly && run.autonomy !== 'full' && run.approvals) {
        if (run.autonomy === 'readonly') out = { text: 'This chat is in Read only mode, so apps can only be read.', error: true }
        else {
          const answer = await run.approve(display, args)
          out = answer.behavior === 'deny' ? { text: answer.message, error: true } : await tool.call(args)
        }
      } else out = await tool.call(args)
    } else if (NATIVE.some((t) => t.function.name === call.function.name)) out = await nativeTool(run, call.function.name, args)
    else out = { text: `There is no tool called ${call.function.name}.`, error: true }
  } catch (err) {
    out = { text: `The tool failed: ${(err as Error).message}`, error: true }
  }
  send({ type: 'tool', runId, toolId: call.id, name: prettyToolName(display), connector, output: clip(out.text, 6000), status: out.error ? 'error' : 'done' })
  return out.text
}

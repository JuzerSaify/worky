import type { AgentEvent, Autonomy, ProviderId, RunPlan } from '@shared/types'
import { KNOWN_APPS, resolveApp, serverLabel } from '@shared/apps'
import { TOOL_NAMES, humanTool } from '@shared/steps'
import { CONNECTORS } from '@shared/connectors'
import { parseClaudeRateLimit } from '@shared/usage'

export interface McpLaunch {
  command: string
  args: string[]
  env: Record<string, string>
  /** Connected apps, served by Worky's loopback proxy (Streamable HTTP). */
  remotes?: Array<{ id: string; url: string }>
  /** Claude Code reads MCP servers from a JSON file. */
  claudeConfigFile: string
}

export interface AdapterContext {
  runId: string
  /** The user's message, already prefixed with Worky context when needed. */
  prompt: string
  /** Worky instructions, for CLIs that accept a system prompt flag. */
  instructions: string
  /** Whether `instructions` must be folded into the prompt instead of passed as a flag. */
  foldInstructions: boolean
  plan: RunPlan
  cwd: string
  sessionId?: string
  autonomy: Autonomy
  mcp?: McpLaunch
  /** False when the CLI is a Windows .cmd shim; long text must then go through stdin. */
  argsSafe: boolean
  /** Flags the installed version supports (from its help). Undefined = assume the current docs. */
  flags?: string[]
  /** Pass the effort flag (false when the model id already encodes the effort, e.g. Antigravity variants). */
  passEffort?: boolean
  /** Ask the user through Worky (an MCP tool) before actions outside the allowed list. */
  approvalTool?: string
  /** Extra permission rules the user allowed for this chat. */
  allowRules?: string[]
  /** Images attached to the message (absolute paths). */
  images?: string[]
  /** Run on a model served from this computer instead of the agent's cloud. */
  local?: { server: 'ollama' | 'lmstudio'; name: string; url: string }
}

/** The Worky MCP tool Claude Code calls for permission prompts. */
export const APPROVAL_TOOL = 'mcp__worky__worky_approve'

/** Whether the installed CLI lists a flag; unknown help means trust the documented interface. */
function can(ctx: AdapterContext, flag: string): boolean {
  return !ctx.flags || ctx.flags.includes(flag)
}

export interface Invocation {
  args: string[]
  stdin?: string
  env?: Record<string, string>
}

export type Emit = (e: AgentEvent) => void

export interface Parser {
  line(line: string): void
  /** Called once the process exits; may flush buffered output. */
  end(): void
  /** True once the agent produced any user-visible output. */
  hadOutput(): boolean
}

export interface Adapter {
  id: ProviderId
  /** Whether the prompt should include the Worky context block. */
  foldsContext(ctx: { argsSafe: boolean }): boolean
  build(ctx: AdapterContext): Invocation
  parser(runId: string, emit: Emit): Parser
}

// ───────────────────────────── helpers ─────────────────────────────

const MAX_OUT = 6000

function clip(s: unknown, n = MAX_OUT): string {
  const str = typeof s === 'string' ? s : s == null ? '' : JSON.stringify(s, null, 2)
  return str.length > n ? str.slice(0, n) + `\n… (${str.length - n} more characters)` : str
}

function safeJson(line: string): any | null {
  const t = line.trim()
  if (!t.startsWith('{')) return null
  try {
    return JSON.parse(t)
  } catch {
    return null
  }
}

export function toolTitle(name: string, input: any): string {
  const i = input ?? {}
  const short = (v: unknown) => clip(String(v ?? ''), 120).replace(/\s+/g, ' ')
  const n = name.replace(/^mcp__worky__/, '').replace(/^worky_(browser_)/, '$1')
  switch (n) {
    case 'Bash':
    case 'run_command':
    case 'bash':
    case 'shell':
      return short(Array.isArray(i.command) ? i.command.join(' ') : (i.command ?? i.CommandLine ?? i.cmd))
    case 'Read':
    case 'read':
    case 'read_file':
    case 'view_file':
    case 'view_file_outline':
    case 'view_code_item':
    case 'NotebookEdit':
      return short(i.file_path ?? i.filePath ?? i.path ?? i.AbsolutePath ?? i.File ?? i.notebook_path)
    case 'Edit':
    case 'MultiEdit':
    case 'Write':
    case 'edit':
    case 'write':
    case 'write_to_file':
    case 'replace_file_content':
    case 'multi_replace_file_content':
    case 'multiedit':
      return short(i.file_path ?? i.filePath ?? i.path ?? i.TargetFile ?? i.AbsolutePath)
    case 'Grep':
    case 'grep':
    case 'grep_search':
    case 'codebase_search':
    case 'search_in_file':
    case 'Glob':
    case 'glob':
    case 'find_by_name':
      return short(i.pattern ?? i.Pattern ?? i.Query ?? i.query ?? i.SearchPattern)
    case 'LS':
    case 'list':
    case 'list_dir':
      return short(i.path ?? i.DirectoryPath ?? i.directory ?? '.')
    case 'read_url_content':
    case 'open_browser_url':
      return short(i.Url ?? i.url)
    case 'search_web':
      return short(i.query ?? i.Query)
    case 'WebFetch':
    case 'webfetch':
    case 'browser_navigate':
      return short(i.url ?? i.Url)
    case 'WebSearch':
    case 'websearch':
      return short(i.query)
    case 'Task':
    case 'task':
      return short(i.description ?? i.prompt)
    case 'browser_search':
      return short(i.query)
    case 'browser_find':
      return short(i.text)
    case 'browser_read':
      return short(i.selector ?? '')
    case 'browser_click':
    case 'browser_hover':
      return i.text ? short(i.text) : i.id != null ? `#${i.id}` : short(i.selector ?? '')
    case 'browser_type':
      return short(i.value ?? i.text)
    case 'browser_fill_form':
      return Array.isArray(i.fields) ? `${i.fields.length} field${i.fields.length === 1 ? '' : 's'}` : ''
    case 'browser_select_option':
      return short(i.option)
    case 'browser_wait_for':
      return short(i.text ?? i.selector ?? '')
    case 'browser_press':
      return short(i.key)
    case 'browser_scroll':
      return i.id != null ? `to #${i.id}` : short(i.direction ?? 'down')
    case 'computer_open':
      return short(i.target)
    case 'computer_type':
      return short(i.text)
    case 'computer_key':
      return short(i.keys)
    case 'computer_focus':
      return short(i.window)
    case 'computer_click':
    case 'computer_move':
      return i.id != null ? `#${i.id}` : i.x != null ? `(${i.x}, ${i.y})` : ''
    case 'computer_screenshot':
    case 'computer_snapshot':
    case 'computer_zoom':
    case 'computer_wait':
      return ''
    case 'worky_open_file':
      return short(i.path)
    case 'worky_notify':
    case 'worky_artifact':
      return short(i.title)
    default: {
      const first = Object.values(i).find((v) => typeof v === 'string')
      return first ? short(first) : ''
    }
  }
}

const WORKY_NAMES: Record<string, string> = {
  computer_screenshot: 'Look at the screen',
  computer_zoom: 'Zoom in on the screen',
  computer_snapshot: 'Read window controls',
  computer_click: 'Click on screen',
  computer_move: 'Move the mouse',
  computer_drag: 'Drag',
  computer_type: 'Type on screen',
  computer_key: 'Press keys',
  computer_scroll: 'Scroll on screen',
  computer_open: 'Open',
  computer_focus: 'Switch window',
  computer_wait: 'Wait',
  browser_search: 'Search the web',
  browser_navigate: 'Open page',
  browser_snapshot: 'Inspect page',
  browser_read: 'Read page',
  browser_find: 'Find on page',
  browser_click: 'Click',
  browser_type: 'Type',
  browser_fill_form: 'Fill form',
  browser_select_option: 'Choose option',
  browser_hover: 'Hover',
  browser_press: 'Press key',
  browser_scroll: 'Scroll',
  browser_wait_for: 'Wait for page',
  browser_screenshot: 'Screenshot',
  browser_back: 'Go back',
  browser_forward: 'Go forward',
  browser_reload: 'Reload page',
  browser_ask_user: 'Handed you the browser',
  worky_open_file: 'Show file',
  worky_notify: 'Notify',
  worky_artifact: 'Publish artifact',
  worky_remember: 'Saved to memory'
}

/** Names of the connectors a run can use (catalog and custom), set by the runner. */
const connectorNames = new Map<string, string>(CONNECTORS.map((c) => [c.id, c.name]))
export function registerConnectors(list: Array<{ id: string; name: string }>) {
  for (const c of list) connectorNames.set(c.id, c.name)
}

/**
 * The app a tool belongs to: a Worky connector ("mcp__linear__create_issue" from Claude Code and
 * Codex, "linear_create_issue" from OpenCode), or an app the person connected to the agent itself
 * ("mcp__claude_ai_Gmail__search_threads" → "app:gmail").
 */
export function connectorOf(name: string): string | undefined {
  const mcp = name.match(/^mcp__(.+?)__/)
  if (mcp) {
    if (mcp[1] === 'worky') return undefined
    if (connectorNames.has(mcp[1])) return mcp[1]
    return resolveApp(mcp[1], [...connectorNames].map(([id, name]) => ({ id, name })))
  }
  let best: string | undefined
  for (const id of connectorNames.keys()) if (name.startsWith(id + '_') && (!best || id.length > best.length)) best = id
  if (best) return best
  // OpenCode names the person's own MCP tools "<server>_<tool>" too.
  for (const app of KNOWN_APPS) {
    const ids = [app.id, app.id.replace(/_/g, '-'), app.id.replace(/_/g, '')]
    if (ids.some((id) => name.toLowerCase().startsWith(id + '_'))) return `app:${app.id}`
  }
  return undefined
}

/** The display name of an MCP server: the connector's or app's name, or the server's own. */
function serverName(server: string): string {
  const app = connectorNames.get(server) ? server : resolveApp(server, [...connectorNames].map(([id, name]) => ({ id, name })))
  if (app?.startsWith('app:')) return KNOWN_APPS.find((a) => `app:${a.id}` === app)?.name ?? serverLabel(server)
  return (app && connectorNames.get(app)) ?? serverLabel(server)
}


export function prettyToolName(name: string): string {
  const bare = name.replace(/^mcp__worky__/, '')
  if (WORKY_NAMES[bare]) return WORKY_NAMES[bare]
  if (name.startsWith('mcp__')) {
    const [, server, ...rest] = name.split('__')
    return `${serverName(server)} · ${humanTool(rest.join('__'))}`
  }
  // OpenCode names MCP tools "<server>_<tool>".
  const app = connectorOf(name)
  if (app && !app.startsWith('app:')) return `${connectorNames.get(app)} · ${humanTool(name.slice(app.length + 1))}`
  if (app) {
    const known = KNOWN_APPS.find((a) => `app:${a.id}` === app)!
    const prefix = name.match(/^[^_]+(?:_[^_]+)?_/)?.[0] ?? ''
    const rest = [known.id, known.id.replace(/_/g, '-'), known.id.replace(/_/g, '')].map((id) => id + '_').find((p) => name.toLowerCase().startsWith(p)) ?? prefix
    return `${known.name} · ${humanTool(name.slice(rest.length))}`
  }
  return TOOL_NAMES[name] ?? humanTool(name)
}


/** Joins consecutive text segments with a paragraph break when a tool ran in between. */
class TextJoiner {
  private last: 'text' | 'other' | 'none' = 'none'
  constructor(
    private runId: string,
    private emit: Emit
  ) {}
  text(delta: string) {
    if (!delta) return
    if (this.last === 'other') delta = '\n\n' + delta.replace(/^\n+/, '')
    this.last = 'text'
    this.emit({ type: 'text', runId: this.runId, delta })
  }
  other() {
    if (this.last === 'text') this.last = 'other'
  }
}

function autonomyClaude(a: Autonomy, extra: string[] = []): string[] {
  if (a === 'full') return ['--dangerously-skip-permissions']
  if (a === 'readonly') return ['--permission-mode', 'plan']
  const allowed = [
    'mcp__worky',
    'Read',
    'Glob',
    'Grep',
    'LS',
    'WebSearch',
    'WebFetch',
    'TodoWrite',
    'Task',
    'Bash(npm:*)',
    'Bash(npx:*)',
    'Bash(pnpm:*)',
    'Bash(yarn:*)',
    'Bash(bun:*)',
    'Bash(node:*)',
    'Bash(python:*)',
    'Bash(python3:*)',
    'Bash(pip:*)',
    'Bash(pytest:*)',
    'Bash(cargo:*)',
    'Bash(go:*)',
    'Bash(dotnet:*)',
    'Bash(make:*)',
    'Bash(git status:*)',
    'Bash(git diff:*)',
    'Bash(git log:*)',
    'Bash(git show:*)',
    'Bash(git branch:*)',
    'Bash(git add:*)',
    'Bash(git commit:*)',
    'Bash(ls:*)',
    'Bash(dir:*)',
    'Bash(cat:*)',
    'Bash(type:*)',
    'Bash(mkdir:*)',
    'Bash(rg:*)',
    'Bash(find:*)'
  ]
  return ['--permission-mode', 'acceptEdits', '--allowedTools', ...allowed, ...extra.filter((r) => !allowed.includes(r))]
}

// ───────────────────────────── Claude Code ─────────────────────────────

const claude: Adapter = {
  id: 'claude',
  foldsContext: ({ argsSafe }) => !argsSafe,
  build(ctx) {
    const args = ['-p', '--output-format', 'stream-json', '--verbose']
    if (can(ctx, '--include-partial-messages')) args.push('--include-partial-messages')
    if (ctx.passEffort !== false && !ctx.local && can(ctx, '--effort')) args.push('--effort', ctx.plan.effort)
    if (ctx.local) args.push('--model', ctx.local.name)
    else if (ctx.plan.model) args.push('--model', ctx.plan.model)
    if (ctx.sessionId) args.push('--resume', ctx.sessionId)
    if (!ctx.foldInstructions) args.push('--append-system-prompt', ctx.instructions)
    args.push(...autonomyClaude(ctx.autonomy, ctx.allowRules))
    if (ctx.mcp) args.push('--mcp-config', ctx.mcp.claudeConfigFile)
    if (ctx.plan.browserTools && ctx.plan.category === 'browser' && can(ctx, '--disallowedTools')) args.push('--disallowedTools', 'WebFetch', 'WebSearch')
    // Balanced: anything outside the allowed list becomes an approval card instead of a refusal.
    const ask = ctx.autonomy === 'balanced' && ctx.mcp && ctx.approvalTool && can(ctx, '--permission-prompt-tool')
    if (ask) args.push('--permission-prompt-tool', ctx.approvalTool!)
    // A person may take a while to answer; keep Claude Code from timing the tool call out.
    const env: Record<string, string> = ask ? { MCP_TOOL_TIMEOUT: String(20 * 60_000) } : {}
    if (ctx.local) Object.assign(env, claudeLocalEnv(ctx.local))
    return { args, stdin: ctx.prompt, ...(Object.keys(env).length ? { env } : {}) }
  },
  parser(runId, emit) {
    const join = new TextJoiner(runId, emit)
    let partial = false
    let output = false
    const toolNames = new Map<string, string>()
    return {
      hadOutput: () => output,
      end() {},
      line(raw) {
        const ev = safeJson(raw)
        if (!ev) return
        switch (ev.type) {
          case 'system':
            if (ev.subtype === 'init' && ev.session_id) emit({ type: 'session', runId, provider: 'claude', sessionId: ev.session_id })
            break
          case 'rate_limit_event': {
            // Plan usage (5-hour and weekly windows) as Claude Code sees it on each turn.
            const windows = parseClaudeRateLimit(ev.rate_limit_info)
            if (windows.length) emit({ type: 'limits', runId, provider: 'claude', windows })
            break
          }
          case 'stream_event': {
            const e = ev.event
            if (e?.type === 'content_block_delta') {
              if (e.delta?.type === 'text_delta') {
                partial = true
                output = true
                join.text(e.delta.text)
              } else if (e.delta?.type === 'thinking_delta') {
                partial = true
                emit({ type: 'thinking', runId, delta: e.delta.thinking })
              }
            }
            break
          }
          case 'assistant': {
            for (const block of ev.message?.content ?? []) {
              if (block.type === 'tool_use') {
                output = true
                join.other()
                toolNames.set(block.id, block.name)
                emit({
                  type: 'tool',
                  runId,
                  toolId: block.id,
                  name: prettyToolName(block.name),
                  connector: connectorOf(block.name),
                  title: toolTitle(block.name, block.input),
                  input: clip(block.input, 2000),
                  status: 'running'
                })
              } else if (block.type === 'text' && !partial) {
                output = true
                join.text(block.text)
              } else if (block.type === 'thinking' && !partial) {
                emit({ type: 'thinking', runId, delta: block.thinking })
              }
            }
            break
          }
          case 'user': {
            const content = ev.message?.content
            if (!Array.isArray(content)) break
            for (const block of content) {
              if (block.type !== 'tool_result') continue
              const out = Array.isArray(block.content)
                ? block.content.map((c: any) => (c.type === 'text' ? c.text : c.type === 'image' ? '[image]' : '')).join('\n')
                : block.content
              const name = toolNames.get(block.tool_use_id) ?? 'tool'
              emit({
                type: 'tool',
                runId,
                toolId: block.tool_use_id,
                name: prettyToolName(name),
                connector: connectorOf(name),
                output: clip(out),
                status: block.is_error ? 'error' : 'done'
              })
            }
            break
          }
          case 'result': {
            const u = ev.usage ?? {}
            emit({
              type: 'usage',
              runId,
              inputTokens: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0),
              outputTokens: u.output_tokens,
              cachedTokens: u.cache_read_input_tokens,
              costUsd: ev.total_cost_usd
            })
            if (ev.session_id) emit({ type: 'session', runId, provider: 'claude', sessionId: ev.session_id })
            if (ev.is_error || (ev.subtype && ev.subtype !== 'success')) {
              emit({ type: 'error', runId, message: typeof ev.result === 'string' && ev.result ? ev.result : `Claude Code stopped: ${ev.subtype}` })
            } else if (!output && typeof ev.result === 'string') {
              output = true
              join.text(ev.result)
            }
            break
          }
        }
      }
    }
  }
}

// ───────────────────────────── Local models ─────────────────────────────

const DEFAULT_LOCAL_URL = { ollama: 'http://127.0.0.1:11434', lmstudio: 'http://127.0.0.1:1234' }

function isDefaultUrl(l: NonNullable<AdapterContext['local']>): boolean {
  const norm = (u: string) => u.replace('localhost', '127.0.0.1').replace(/\/+$/, '')
  return norm(l.url) === DEFAULT_LOCAL_URL[l.server]
}

/** Claude Code on Ollama's Anthropic-compatible API (Ollama 0.14+). Every model slot is the local model. */
export function claudeLocalEnv(l: NonNullable<AdapterContext['local']>): Record<string, string> {
  return {
    ANTHROPIC_BASE_URL: l.url,
    ANTHROPIC_AUTH_TOKEN: 'ollama',
    ANTHROPIC_API_KEY: '',
    ANTHROPIC_MODEL: l.name,
    ANTHROPIC_DEFAULT_OPUS_MODEL: l.name,
    ANTHROPIC_DEFAULT_SONNET_MODEL: l.name,
    ANTHROPIC_DEFAULT_HAIKU_MODEL: l.name,
    CLAUDE_CODE_SUBAGENT_MODEL: l.name,
    CLAUDE_CODE_PROVIDER_MANAGED_BY_HOST: '1',
    CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1'
  }
}

/** OpenCode: the local server as an OpenAI-compatible provider with this one model. */
export function opencodeLocalConfig(l: NonNullable<AdapterContext['local']>): Record<string, unknown> {
  return {
    provider: {
      [l.server]: {
        npm: '@ai-sdk/openai-compatible',
        name: l.server === 'ollama' ? 'Ollama' : 'LM Studio',
        options: { baseURL: `${l.url}/v1` },
        models: { [l.name]: { name: l.name } }
      }
    },
    model: `${l.server}/${l.name}`
  }
}

// ───────────────────────────── Codex ─────────────────────────────

function toml(v: string): string {
  return JSON.stringify(v) // JSON string escapes are valid TOML basic-string escapes
}

const codex: Adapter = {
  id: 'codex',
  foldsContext: () => true,
  build(ctx) {
    const sandbox = ctx.autonomy === 'full' ? 'danger-full-access' : ctx.autonomy === 'readonly' ? 'read-only' : 'workspace-write'
    const args = ['exec']
    // Codex sees attached images itself (vision), not just their paths.
    if (ctx.images?.length && can(ctx, '--image')) args.push('--image', ctx.images.join(','))
    args.push('--json', '--skip-git-repo-check', '-C', ctx.cwd, '--sandbox', sandbox)
    let env: Record<string, string> | undefined
    if (ctx.local) {
      // Codex's open-source mode talks to Ollama or LM Studio directly.
      args.push('--oss', '--local-provider', ctx.local.server, '-m', ctx.local.name)
      if (ctx.local.server === 'ollama' && !isDefaultUrl(ctx.local)) env = { CODEX_OSS_BASE_URL: `${ctx.local.url}/v1` }
    } else {
      args.push('-c', `model_reasoning_effort=${ctx.plan.effort}`)
      if (ctx.plan.model) args.push('-m', ctx.plan.model)
    }
    if (ctx.mcp) {
      const env = Object.entries(ctx.mcp.env)
        .map(([k, v]) => `${k}=${toml(v)}`)
        .join(',')
      args.push(
        '-c',
        `mcp_servers.worky.command=${toml(ctx.mcp.command)}`,
        '-c',
        `mcp_servers.worky.args=[${ctx.mcp.args.map(toml).join(',')}]`,
        '-c',
        `mcp_servers.worky.env={${env}}`,
        '-c',
        // A browser step can wait on the person (a confirmation, a sign-in), so allow it time.
        'mcp_servers.worky.tool_timeout_sec=1800'
      )
      // `codex exec` can't show an approval prompt, so it cancels any MCP call that would need one
      // ("user cancelled MCP tool call"): every browser action and connector write failed silently.
      // Worky asks the person itself (browser guardrails, approval cards), so pre-approve its
      // servers, except in read-only mode where only read-only tools should run.
      const approve = ctx.autonomy !== 'readonly'
      if (approve) args.push('-c', 'mcp_servers.worky.default_tools_approval_mode="approve"')
      // Connected apps. Their tools can take a while (a scraper run, a big query), so allow it.
      for (const r of ctx.mcp.remotes ?? []) {
        args.push('-c', `mcp_servers.${r.id}.url=${toml(r.url)}`, '-c', `mcp_servers.${r.id}.tool_timeout_sec=600`)
        if (approve) args.push('-c', `mcp_servers.${r.id}.default_tools_approval_mode="approve"`)
      }
    }
    if (ctx.sessionId) args.push('resume', ctx.sessionId)
    if (ctx.argsSafe) {
      args.push(ctx.prompt)
      return { args, env }
    }
    args.push('-')
    return { args, stdin: ctx.prompt, env }
  },
  parser(runId, emit) {
    const join = new TextJoiner(runId, emit)
    let output = false
    const started = new Set<string>()
    const pendingErrors: string[] = []
    return {
      hadOutput: () => output,
      end() {
        for (const message of pendingErrors.filter((m) => !/^reconnecting/i.test(m.trim()))) emit({ type: 'error', runId, message })
        pendingErrors.length = 0
      },
      line(raw) {
        const ev = safeJson(raw)
        if (!ev) return
        switch (ev.type) {
          case 'thread.started':
            if (ev.thread_id) emit({ type: 'session', runId, provider: 'codex', sessionId: ev.thread_id })
            break
          case 'item.started':
          case 'item.updated':
          case 'item.completed': {
            const item = ev.item ?? {}
            const done = ev.type === 'item.completed'
            const id = String(item.id ?? Math.random())
            switch (item.type) {
              case 'agent_message':
                if (done && item.text) {
                  output = true
                  join.text(item.text)
                }
                break
              case 'reasoning':
                if (done && item.text) emit({ type: 'thinking', runId, delta: item.text + '\n' })
                break
              case 'command_execution': {
                output = true
                join.other()
                const failed = done && typeof item.exit_code === 'number' && item.exit_code !== 0
                if (!done && started.has(id)) break
                started.add(id)
                emit({
                  type: 'tool',
                  runId,
                  toolId: id,
                  name: 'Run command',
                  title: clip(item.command, 160),
                  input: item.command,
                  output: done ? clip(item.aggregated_output ?? '') : undefined,
                  status: done ? (failed || item.status === 'failed' ? 'error' : 'done') : 'running'
                })
                break
              }
              case 'file_change': {
                output = true
                join.other()
                const changes: any[] = item.changes ?? []
                emit({
                  type: 'tool',
                  runId,
                  toolId: id,
                  name: changes.length > 1 ? 'Edit files' : 'Edit file',
                  title: changes.map((c) => c.path).join(', ').slice(0, 160),
                  output: changes.map((c) => `${c.kind ?? 'update'}  ${c.path}`).join('\n'),
                  status: done ? (item.status === 'failed' ? 'error' : 'done') : 'running'
                })
                break
              }
              case 'mcp_tool_call': {
                output = true
                join.other()
                const name = item.server === 'worky' ? String(item.tool) : `mcp__${item.server}__${item.tool}`
                const result = item.result?.content?.map((c: any) => (c.type === 'text' ? c.text : `[${c.type}]`)).join('\n')
                emit({
                  type: 'tool',
                  runId,
                  toolId: id,
                  name: prettyToolName(name),
                  connector: connectorOf(name),
                  title: toolTitle(name, item.arguments),
                  input: clip(item.arguments, 2000),
                  output: done ? clip(item.error?.message ?? result ?? '') : undefined,
                  status: done ? (item.error || item.status === 'failed' ? 'error' : 'done') : 'running'
                })
                break
              }
              case 'web_search':
                output = true
                join.other()
                emit({ type: 'tool', runId, toolId: id, name: 'Web search', title: clip(item.query, 160), status: done ? 'done' : 'running' })
                break
              case 'todo_list': {
                const items: any[] = item.items ?? []
                emit({
                  type: 'tool',
                  runId,
                  toolId: id,
                  name: 'Update plan',
                  title: `${items.filter((t) => t.completed).length}/${items.length} done`,
                  output: items.map((t) => `${t.completed ? '☑' : '☐'} ${t.text}`).join('\n'),
                  status: 'done'
                })
                break
              }
              case 'error':
                emit({ type: 'notice', runId, level: 'warn', message: item.message ?? 'Codex reported an error' })
                break
            }
            break
          }
          case 'turn.completed': {
            // The turn recovered from whatever the stream reported along the way.
            if (pendingErrors.length) emit({ type: 'notice', runId, level: 'info', message: 'Codex lost its connection for a moment and reconnected.' })
            pendingErrors.length = 0
            const u = ev.usage ?? {}
            emit({ type: 'usage', runId, inputTokens: u.input_tokens, outputTokens: (u.output_tokens ?? 0) + (u.reasoning_output_tokens ?? 0), cachedTokens: u.cached_input_tokens })
            break
          }
          case 'turn.failed': {
            const message = ev.error?.message ?? pendingErrors.at(-1) ?? 'Codex turn failed'
            pendingErrors.length = 0
            emit({ type: 'error', runId, message })
            break
          }
          case 'error':
            // `codex exec --json` also sends "Reconnecting... 1/5" here for a stream it is about
            // to retry, then completes the turn. Hold errors until the turn says how it ended.
            if (typeof ev.message === 'string' && /^reconnecting/i.test(ev.message.trim())) {
              emit({ type: 'log', runId, line: `codex: ${ev.message}` })
              pendingErrors.push(ev.message)
            } else pendingErrors.push(ev.message ?? 'Codex error')
            break
        }
      }
    }
  }
}

// ───────────────────────────── Antigravity (agy) ─────────────────────────────

const agy: Adapter = {
  id: 'agy',
  foldsContext: () => true,
  build(ctx) {
    // Stream-json input keeps arbitrary prompt text off the command line on every platform.
    const args = ['--input-format', 'stream-json', '--output-format', 'stream-json']
    if (ctx.passEffort !== false && can(ctx, '--effort')) args.push('--effort', ctx.plan.effort)
    if (ctx.plan.model) args.push('--model', ctx.plan.model)
    if (ctx.sessionId) args.push('--conversation', ctx.sessionId)
    if (ctx.autonomy === 'full') args.push('--dangerously-skip-permissions')
    if (ctx.autonomy === 'readonly') args.push('--sandbox')
    const stdin = JSON.stringify({ event: 'user', message: { content: ctx.prompt } }) + '\n'
    return { args, stdin }
  },
  parser(runId, emit) {
    const join = new TextJoiner(runId, emit)
    let output = false
    let session = ''
    const toolsSeen = new Set<number>()
    return {
      hadOutput: () => output,
      end() {},
      line(raw) {
        const ev = safeJson(raw)
        if (!ev) return
        const conv = ev.conversation_id ?? ev.step_update?.conversation_id ?? ev.result?.conversation_id
        if (conv && conv !== session) {
          session = conv
          emit({ type: 'session', runId, provider: 'agy', sessionId: conv })
        }
        if (ev.event === 'step_update') {
          const s = ev.step_update ?? {}
          if (s.step_type === 'agent_response' && s.text_delta) {
            output = true
            join.text(s.text_delta)
          } else if (s.step_type === 'tool') {
            output = true
            join.other()
            const info = s.tool_info ?? {}
            const name = info.name ?? s.tool_name ?? 'tool'
            const idx = Number(s.step_index ?? 0)
            if (s.state !== 'DONE' && toolsSeen.has(idx)) return
            toolsSeen.add(idx)
            emit({
              type: 'tool',
              runId,
              toolId: `agy-${idx}`,
              name: prettyToolName(name),
              connector: connectorOf(name),
              title: toolTitle(name, info.parameters),
              input: clip(info.parameters, 2000),
              output: s.state === 'DONE' ? clip(info.error?.message ?? info.output ?? '') : undefined,
              status: s.state === 'DONE' ? (info.error ? 'error' : 'done') : 'running'
            })
          } else if (s.subagent_info?.subagents?.length) {
            emit({ type: 'notice', runId, level: 'info', message: `Delegated to ${s.subagent_info.subagents.length} sub-agent(s)` })
          }
        } else if (ev.event === 'result') {
          const r = ev.result ?? {}
          const u = r.usage ?? {}
          emit({ type: 'usage', runId, inputTokens: u.input_tokens, outputTokens: (u.output_tokens ?? 0) + (u.thinking_tokens ?? 0), cachedTokens: u.cached_tokens ?? u.cache_read_tokens })
          if (r.status && r.status !== 'SUCCESS') {
            emit({ type: 'error', runId, message: r.error || `Antigravity finished with status ${r.status}` })
          } else if (!output && r.response) {
            output = true
            join.text(r.response)
          }
        }
      }
    }
  }
}

// ───────────────────────────── OpenCode ─────────────────────────────

const opencode: Adapter = {
  id: 'opencode',
  foldsContext: () => true,
  build(ctx) {
    const args = ['run', '--format', 'json']
    if (ctx.local) args.push('-m', `${ctx.local.server}/${ctx.local.name}`)
    else if (ctx.plan.model) args.push('-m', ctx.plan.model)
    // OpenCode attaches files (images included) to the message.
    if (ctx.flags?.includes('--file')) for (const img of ctx.images ?? []) args.push('--file', img)
    // v1 took a --variant for reasoning effort (high/max on the common reasoning models); v2 removed it.
    if (ctx.passEffort !== false && !ctx.local && (ctx.plan.effort === 'high' || ctx.plan.effort === 'max') && can(ctx, '--variant') && ctx.flags) {
      args.push('--variant', ctx.plan.effort)
    }
    if (ctx.sessionId) args.push('--session', ctx.sessionId)
    // v2 renamed the "approve everything" flag to --auto.
    if (ctx.autonomy === 'full') {
      if (ctx.flags?.includes('--auto')) args.push('--auto')
      else if (can(ctx, '--dangerously-skip-permissions')) args.push('--dangerously-skip-permissions')
    }
    const env: Record<string, string> = {}
    const config: Record<string, unknown> = {}
    if (ctx.mcp) {
      const mcp: Record<string, unknown> = { worky: { type: 'local', command: [ctx.mcp.command, ...ctx.mcp.args], environment: ctx.mcp.env, enabled: true } }
      for (const r of ctx.mcp.remotes ?? []) mcp[r.id] = { type: 'remote', url: r.url, enabled: true }
      config.mcp = mcp
    }
    if (ctx.local) Object.assign(config, opencodeLocalConfig(ctx.local))
    if (Object.keys(config).length) env.OPENCODE_CONFIG_CONTENT = JSON.stringify(config)
    if (ctx.argsSafe) {
      args.push(ctx.prompt)
      return { args, env }
    }
    return { args, env, stdin: ctx.prompt }
  },
  parser(runId, emit) {
    const join = new TextJoiner(runId, emit)
    let output = false
    let session = ''
    let tokensIn = 0
    let tokensOut = 0
    let tokensCached = 0
    let cost = 0
    return {
      hadOutput: () => output,
      end() {
        if (tokensIn || tokensOut) emit({ type: 'usage', runId, inputTokens: tokensIn, outputTokens: tokensOut, cachedTokens: tokensCached, costUsd: cost || undefined })
      },
      line(raw) {
        const ev = safeJson(raw)
        if (!ev) return
        if (ev.sessionID && ev.sessionID !== session) {
          session = ev.sessionID
          emit({ type: 'session', runId, provider: 'opencode', sessionId: session })
        }
        const part = ev.part ?? {}
        switch (ev.type) {
          case 'text':
            if (part.text) {
              output = true
              join.text(part.text)
            }
            break
          case 'reasoning':
            if (part.text) emit({ type: 'thinking', runId, delta: part.text + '\n' })
            break
          case 'tool_use': {
            output = true
            join.other()
            const state = part.state ?? {}
            const name = String(part.tool ?? 'tool').replace(/^worky_/, '')
            emit({
              type: 'tool',
              runId,
              toolId: part.callID ?? part.id ?? String(Math.random()),
              name: prettyToolName(name),
              connector: connectorOf(name),
              title: state.title || toolTitle(name, state.input),
              input: clip(state.input, 2000),
              output: clip(state.error ?? state.output ?? ''),
              status: state.status === 'error' ? 'error' : state.status === 'completed' ? 'done' : 'running'
            })
            break
          }
          case 'step_finish': {
            const t = part.tokens ?? {}
            tokensIn += (t.input ?? 0) + (t.cache?.read ?? 0)
            tokensCached += t.cache?.read ?? 0
            tokensOut += (t.output ?? 0) + (t.reasoning ?? 0)
            cost += part.cost ?? 0
            break
          }
          case 'error':
            emit({ type: 'error', runId, message: ev.error?.data?.message ?? ev.error?.message ?? ev.error?.name ?? 'OpenCode error' })
            break
        }
      }
    }
  }
}

/** DeepSeek has no CLI: Worky runs it in-process (agent/deepseek.ts). The adapter only exists for completeness. */
const deepseek: Adapter = {
  id: 'deepseek',
  foldsContext: () => false,
  build: () => ({ args: [] }),
  parser: () => ({ line() {}, end() {}, hadOutput: () => false })
}

export const ADAPTERS: Record<ProviderId, Adapter> = { claude, codex, agy, opencode, deepseek }

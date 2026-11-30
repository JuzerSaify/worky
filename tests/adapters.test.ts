import { describe, expect, it } from 'vitest'
import type { Autonomy, EffortLevel, ProviderId, RunPlan } from '@shared/types'
import { ADAPTERS, APPROVAL_TOOL, type AdapterContext, type McpLaunch } from '../src/main/providers/adapters'
import { classifyFailure } from '../src/main/agent/limits'
import { resolveRunModel } from '../src/main/providers/models'
import { replay } from './helpers'

describe('Claude Code stream-json', () => {
  it('streams text, joins paragraphs around tools, and reports session and usage', () => {
    const r = replay('claude', 'basic.jsonl')
    expect(r.text).toBe("I'll run the tests.\n\nAll 3 tests pass.")
    expect(r.thinking).toBe('All green.')
    expect(r.sessions).toEqual(['0b9a6d2e-claude-fixture'])
    const tool = r.tools.get('toolu_01')!
    expect(tool).toMatchObject({ name: 'Run command', title: 'npm test', status: 'done', output: 'Tests: 3 passed' })
    expect(r.usage).toMatchObject({ inputTokens: 2120, outputTokens: 40, costUsd: 0.0042 })
    expect(r.errors).toEqual([])
  })

  it('names Worky MCP tools in plain words and marks failed calls', () => {
    const r = replay('claude', 'browser.jsonl')
    expect(r.tools.get('toolu_10')).toMatchObject({ name: 'Search the web', title: 'best note taking apps 2026', status: 'done' })
    expect(r.tools.get('toolu_11')).toMatchObject({ name: 'Click', title: '#12', status: 'error' })
  })

  it('turns a usage-limit result into an error the runner classifies as a limit', () => {
    const r = replay('claude', 'limit.jsonl')
    expect(r.errors).toHaveLength(1)
    expect(classifyFailure(r.errors[0])).toBe('limit')
    expect(r.hadOutput).toBe(false)
  })
})

describe('Codex exec --json', () => {
  it('maps commands, file changes, reasoning and the final message', () => {
    const r = replay('codex', 'basic.jsonl')
    expect(r.sessions).toEqual(['0199a213-81c0-7800-8aa1-bbab2a035a53'])
    expect(r.tools.get('item_1')).toMatchObject({ name: 'Run command', title: 'bash -lc ls', status: 'done', output: 'docs\nsdk\n' })
    expect(r.tools.get('item_3')).toMatchObject({ name: 'Edit file', title: 'src/app.ts', status: 'done' })
    expect(r.thinking).toContain('Listing the repository.')
    expect(r.text).toBe('Repo contains docs and sdk.')
    expect(r.usage).toMatchObject({ inputTokens: 24763, outputTokens: 130 })
  })

  it('reports a failed turn as a usage limit', () => {
    const r = replay('codex', 'limit.jsonl')
    expect(r.errors).toEqual(["You've hit your usage limit. Try again in 2 hours 10 minutes."])
    expect(classifyFailure(r.errors[0])).toBe('limit')
  })
})

describe('Antigravity stream-json', () => {
  it('follows step updates for tools and text deltas', () => {
    const r = replay('agy', 'basic.jsonl')
    expect(r.sessions).toEqual(['c3b66b04-872b-4fbe-a3a4-058a026ef20a'])
    expect(r.tools.get('agy-2')).toMatchObject({ name: 'Run command', title: 'echo hello_headless_demo', status: 'done' })
    expect(r.text).toBe('Git rebase rewrites history.\n')
    expect(r.usage).toMatchObject({ inputTokens: 10418, outputTokens: 1140 })
    expect(r.errors).toEqual([])
  })

  it('surfaces an ERROR result', () => {
    const r = replay('agy', 'error.jsonl')
    expect(r.errors[0]).toMatch(/invalid model selection/)
  })
})

describe('OpenCode run --format json', () => {
  it('maps tools (including Worky MCP tools), text and accumulated usage', () => {
    const r = replay('opencode', 'basic.jsonl')
    expect(r.sessions).toEqual(['ses_abc123'])
    expect(r.tools.get('call_1')).toMatchObject({ name: 'Run command', title: 'ls', status: 'done' })
    expect(r.tools.get('call_2')).toMatchObject({ name: 'Open page', title: 'example.com', status: 'done' })
    expect(r.text).toBe('The project has a src folder.')
    expect(r.usage).toMatchObject({ inputTokens: 1000, outputTokens: 40, costUsd: 0.001 })
  })
})

// ───────────────────────────── command lines ─────────────────────────────

const mcp: McpLaunch = { command: '/opt/Worky/worky', args: ['/opt/Worky/resources/worky-mcp.cjs'], env: { WORKY_BRIDGE_URL: 'http://127.0.0.1:1' }, claudeConfigFile: '/tmp/mcp.json' }

function ctx(provider: ProviderId, over: Partial<AdapterContext> & { effort?: EffortLevel; autonomy?: Autonomy } = {}): AdapterContext {
  const plan: RunPlan = { provider, effort: over.effort ?? 'high', category: 'code', reason: '', browserTools: false }
  return {
    runId: 'r1',
    prompt: 'Fix the bug',
    instructions: 'Be careful.',
    foldInstructions: false,
    plan,
    cwd: '/work',
    autonomy: over.autonomy ?? 'balanced',
    argsSafe: true,
    ...over
  }
}

const pair = (args: string[], flag: string) => args[args.indexOf(flag) + 1]

describe('command lines', () => {
  it('only passes flags the installed CLI lists', () => {
    const v2 = ['--format', '--model', '--session', '--auto']
    const oc = ADAPTERS.opencode.build(ctx('opencode', { effort: 'max', autonomy: 'full', flags: v2 })).args
    expect(oc).toContain('--auto')
    expect(oc).not.toContain('--variant')
    expect(oc).not.toContain('--dangerously-skip-permissions')
    const oldClaude = ADAPTERS.claude.build(ctx('claude', { flags: ['--output-format', '--print', '--model'] })).args
    expect(oldClaude).not.toContain('--effort')
    expect(oldClaude).not.toContain('--include-partial-messages')
    expect(ADAPTERS.agy.build(ctx('agy', { passEffort: false })).args).not.toContain('--effort')
  })

  it('Claude Code: headless stream-json with effort, permissions, system prompt and MCP', () => {
    const inv = ADAPTERS.claude.build(ctx('claude', { mcp, sessionId: 'sess-1' }))
    expect(inv.args.slice(0, 3)).toEqual(['-p', '--output-format', 'stream-json'])
    expect(pair(inv.args, '--effort')).toBe('high')
    expect(pair(inv.args, '--resume')).toBe('sess-1')
    expect(pair(inv.args, '--append-system-prompt')).toBe('Be careful.')
    expect(pair(inv.args, '--permission-mode')).toBe('acceptEdits')
    expect(inv.args).toContain('mcp__worky')
    expect(pair(inv.args, '--mcp-config')).toBe('/tmp/mcp.json')
    expect(inv.stdin).toBe('Fix the bug')
    expect(ADAPTERS.claude.build(ctx('claude', { autonomy: 'readonly' })).args).toContain('plan')
    expect(ADAPTERS.claude.build(ctx('claude', { autonomy: 'full' })).args).toContain('--dangerously-skip-permissions')
    expect(ADAPTERS.claude.build(ctx('claude', { foldInstructions: true })).args).not.toContain('--append-system-prompt')
  })

  it('Claude Code: Balanced routes permission prompts to Worky and adds the chat\'s allowed rules', () => {
    const inv = ADAPTERS.claude.build(ctx('claude', { mcp, approvalTool: APPROVAL_TOOL, allowRules: ['Bash(git push:*)'] }))
    expect(pair(inv.args, '--permission-prompt-tool')).toBe('mcp__worky__worky_approve')
    expect(inv.args).toContain('Bash(git push:*)')
    expect(Number(inv.env?.MCP_TOOL_TIMEOUT)).toBeGreaterThanOrEqual(15 * 60_000)
    // Not without the Worky MCP server, not outside Balanced, not on a CLI that lacks the flag.
    expect(ADAPTERS.claude.build(ctx('claude', { approvalTool: APPROVAL_TOOL })).args).not.toContain('--permission-prompt-tool')
    expect(ADAPTERS.claude.build(ctx('claude', { mcp, approvalTool: APPROVAL_TOOL, autonomy: 'full' })).args).not.toContain('--permission-prompt-tool')
    const old = ADAPTERS.claude.build(ctx('claude', { mcp, approvalTool: APPROVAL_TOOL, flags: ['--output-format', '--print', '--mcp-config'] }))
    expect(old.args).not.toContain('--permission-prompt-tool')
    expect(old.env).toBeUndefined()
  })

  it('Codex: sandbox per autonomy, effort override, MCP config and resume order', () => {
    const inv = ADAPTERS.codex.build(ctx('codex', { mcp, sessionId: 'thread-9' }))
    expect(inv.args.slice(0, 2)).toEqual(['exec', '--json'])
    expect(pair(inv.args, '--sandbox')).toBe('workspace-write')
    expect(inv.args).toContain('model_reasoning_effort=high')
    expect(inv.args.some((a) => a.startsWith('mcp_servers.worky.command='))).toBe(true)
    // Options go before `resume`; the prompt comes last.
    expect(inv.args.slice(-3)).toEqual(['resume', 'thread-9', 'Fix the bug'])
    expect(pair(ADAPTERS.codex.build(ctx('codex', { autonomy: 'readonly' })).args, '--sandbox')).toBe('read-only')
    const shim = ADAPTERS.codex.build(ctx('codex', { argsSafe: false }))
    expect(shim.args.at(-1)).toBe('-')
    expect(shim.stdin).toBe('Fix the bug')
  })

  it('Antigravity: prompt always on stdin as a stream-json user event', () => {
    const inv = ADAPTERS.agy.build(ctx('agy', { sessionId: 'conv-1', autonomy: 'full' }))
    expect(pair(inv.args, '--input-format')).toBe('stream-json')
    expect(pair(inv.args, '--effort')).toBe('high')
    expect(pair(inv.args, '--conversation')).toBe('conv-1')
    expect(inv.args).toContain('--dangerously-skip-permissions')
    expect(JSON.parse(inv.stdin!)).toEqual({ event: 'user', message: { content: 'Fix the bug' } })
  })

  it('OpenCode v2: effort as a #variant on the model id, with a fallback to the plain model', () => {
    const v2 = ['--format', '--model', '--session', '--auto']
    expect(resolveRunModel('opencode', 'openai/gpt-6.2-sol', 'high', { flags: v2 })).toEqual({ model: 'openai/gpt-6.2-sol#high', label: undefined, passEffort: false })
    expect(resolveRunModel('opencode', 'openai/gpt-6.2-sol', 'high', { flags: v2, noVariant: true }).model).toBe('openai/gpt-6.2-sol')
    expect(resolveRunModel('opencode', '', 'high', { flags: v2 }).model).toBeUndefined()
    // v1 keeps its --variant flag and the plain model id.
    expect(resolveRunModel('opencode', 'openai/gpt-6.2-sol', 'high', { flags: ['--format', '--variant'] })).toMatchObject({ model: 'openai/gpt-6.2-sol', passEffort: true })
  })

  it('OpenCode: --variant only on v1 CLIs that list it, MCP through inline config', () => {
    const v1 = ['--format', '--variant', '--session', '--dangerously-skip-permissions']
    expect(ADAPTERS.opencode.build(ctx('opencode', { effort: 'high', flags: v1 })).args).toContain('--variant')
    expect(ADAPTERS.opencode.build(ctx('opencode', { effort: 'medium', flags: v1 })).args).not.toContain('--variant')
    expect(ADAPTERS.opencode.build(ctx('opencode', { effort: 'high' })).args).not.toContain('--variant')
    const inv = ADAPTERS.opencode.build(ctx('opencode', { mcp }))
    const config = JSON.parse(inv.env!.OPENCODE_CONFIG_CONTENT)
    expect(config.mcp.worky).toMatchObject({ type: 'local', command: ['/opt/Worky/worky', '/opt/Worky/resources/worky-mcp.cjs'], enabled: true })
    expect(inv.args.at(-1)).toBe('Fix the bug')
  })
})

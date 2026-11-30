import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type ProviderId, type RunPlan } from '@shared/types'
import { ADAPTERS, type AdapterContext, type McpLaunch } from '../src/main/providers/adapters'
import { classify, planRun } from '../src/main/agent/router'
import { annotate, BROWSER_TOOLS } from '../src/main/browser/controller'
import { workyInstructions } from '../src/main/agent/prompts'

const mcp: McpLaunch = {
  command: '/opt/Worky/worky',
  args: ['/opt/Worky/resources/worky-mcp.cjs'],
  env: { WORKY_BRIDGE_URL: 'http://127.0.0.1:1' },
  remotes: [{ id: 'linear', url: 'http://127.0.0.1:2/x/linear' }],
  claudeConfigFile: '/tmp/mcp.json'
}
const plan = (provider: ProviderId, over: Partial<RunPlan> = {}): RunPlan => ({ provider, effort: 'high', category: 'browser', reason: '', browserTools: true, ...over })
const ctx = (provider: ProviderId, over: Partial<AdapterContext> = {}): AdapterContext => ({
  runId: 'r1',
  prompt: 'Play lofi on YouTube',
  instructions: '',
  foldInstructions: false,
  plan: plan(provider),
  cwd: '/work',
  autonomy: 'balanced',
  argsSafe: true,
  mcp,
  ...over
})

describe('browser tasks reach the browser', () => {
  it('recognises the browser tasks people actually type', () => {
    for (const p of ['Play lofi beats on YouTube', 'order a margherita on swiggy', 'search amazon for a usb-c hub under $30', 'log in to linkedin and check my messages', 'open github.com/vercel/next.js and star it', 'Find me a flight to Paris next Friday'])
      expect(classify(p, 'cowork').category, p).toBe('browser')
    for (const p of ['Fix the failing GitHub Actions workflow error in ci.yml', 'Refactor the auth module', 'Write a cover letter'])
      expect(classify(p, 'code').category, p).not.toBe('browser')
  })

  it('gives a browser task to an agent that can drive the browser, even when Antigravity was picked', () => {
    const settings = { ...DEFAULT_SETTINGS, defaultProvider: 'agy' as const, browserTools: true }
    const p = planRun({ runId: 'r', threadId: 't', prompt: 'Play lofi on YouTube' }, settings, ['agy', 'codex'])!
    expect(p).toMatchObject({ provider: 'codex', browserTools: true, category: 'browser' })
    expect(p.reason).toMatch(/Antigravity can't use the Worky browser/)
    // Not a browser task: the pick stands.
    expect(planRun({ runId: 'r', threadId: 't', prompt: 'Explain closures' }, settings, ['agy', 'codex'])!.provider).toBe('agy')
  })

  it('lets Codex run Worky tools instead of cancelling them (codex exec cannot show approval prompts)', () => {
    const args = ADAPTERS.codex.build(ctx('codex')).args
    expect(args).toContain('mcp_servers.worky.default_tools_approval_mode="approve"')
    expect(args).toContain('mcp_servers.linear.default_tools_approval_mode="approve"')
    expect(args).toContain('mcp_servers.worky.tool_timeout_sec=1800')
    // Read-only keeps the gate: only tools annotated read-only run.
    const ro = ADAPTERS.codex.build(ctx('codex', { autonomy: 'readonly' })).args
    expect(ro.some((a) => a.includes('default_tools_approval_mode'))).toBe(false)
  })

  it("keeps Claude Code on the visible browser for browser tasks, not WebFetch behind the scenes", () => {
    const args = ADAPTERS.claude.build(ctx('claude')).args
    expect(args.slice(args.indexOf('--disallowedTools'), args.indexOf('--disallowedTools') + 3)).toEqual(['--disallowedTools', 'WebFetch', 'WebSearch'])
    const research = ADAPTERS.claude.build(ctx('claude', { plan: plan('claude', { category: 'research' }) })).args
    expect(research).not.toContain('--disallowedTools')
  })

  it('marks which browser tools only read', () => {
    const tools = annotate(BROWSER_TOOLS)
    expect(tools.find((t) => t.name === 'browser_snapshot')?.annotations).toMatchObject({ readOnlyHint: true })
    expect(tools.find((t) => t.name === 'browser_click')?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    expect(tools.map((t) => t.name)).toEqual(expect.arrayContaining(['browser_ask_user', 'browser_forward', 'browser_reload']))
  })

  it('tells the agent to do the steps in the browser and hand over sign-ins', () => {
    const text = workyInstructions({ mode: 'cowork', cwd: '/w', plan: plan('claude'), workyTools: true })
    expect(text).toMatch(/Do every step there with the browser_\* tools/)
    expect(text).toMatch(/browser_ask_user/)
  })
})

describe('images reach the agents', () => {
  const imgCtx = (provider: ProviderId, flags: string[]) => ctx(provider, { images: ['/u/a.png', '/u/b.jpg'], flags, plan: plan(provider, { category: 'code', browserTools: false }) })
  it('gives Codex the images through --image, before its other flags', () => {
    const args = ADAPTERS.codex.build(imgCtx('codex', ['--json', '--image', '--config', '--sandbox', '--skip-git-repo-check'])).args
    expect(args.slice(0, 4)).toEqual(['exec', '--image', '/u/a.png,/u/b.jpg', '--json'])
    expect(ADAPTERS.codex.build(imgCtx('codex', ['--json', '--config'])).args).not.toContain('--image')
  })
  it('attaches them to OpenCode with --file when it supports it', () => {
    const args = ADAPTERS.opencode.build(imgCtx('opencode', ['--format', '--file'])).args
    expect(args.filter((_, i) => args[i - 1] === '--file')).toEqual(['/u/a.png', '/u/b.jpg'])
    expect(ADAPTERS.opencode.build(imgCtx('opencode', ['--format'])).args).not.toContain('--file')
  })
})

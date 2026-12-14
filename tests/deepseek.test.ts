import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, type AgentEvent, type ProviderId, type RunPlan, type RunRequest } from '@shared/types'

vi.mock('../src/main/settings', () => ({ getSettings: () => DEFAULT_SETTINGS }))
vi.mock('../src/main/deepseek/key', () => ({ getDeepSeekKey: () => 'sk-test', hasDeepSeekKey: () => true }))

const { streamChat } = await import('../src/main/deepseek/api')
const { runDeepSeek } = await import('../src/main/agent/deepseek')
const { planRun } = await import('../src/main/agent/router')
const { deepSeekModels } = await import('../src/main/providers/models')

/** An SSE response whose bytes arrive in awkward pieces, like a real network stream. */
function sse(chunks: unknown[], split = 7): Response {
  const text = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n'
  const bytes = new TextEncoder().encode(text)
  const body = new ReadableStream<Uint8Array>({
    start(ctrl) {
      for (let i = 0; i < bytes.length; i += split) ctrl.enqueue(bytes.slice(i, i + split))
      ctrl.close()
    }
  })
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}

const delta = (d: Record<string, unknown>, finish: string | null = null) => ({ choices: [{ index: 0, delta: d, finish_reason: finish }] })

function toolCall(id: string, name: string, args: Record<string, unknown>) {
  const json = JSON.stringify(args)
  const half = Math.floor(json.length / 2)
  return [
    delta({ tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: json.slice(0, half) } }] }),
    delta({ tool_calls: [{ index: 0, function: { arguments: json.slice(half) } }] }, 'tool_calls')
  ]
}

const plan: RunPlan = { provider: 'deepseek', effort: 'medium', category: 'code', reason: 'test', browserTools: false }

let dir: string
let bodies: any[]
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'worky-ds-'))
  bodies = []
})
afterEach(() => {
  vi.unstubAllGlobals()
  rmSync(dir, { recursive: true, force: true })
})

function stubFetch(...responses: Array<() => Response>) {
  let i = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init?: RequestInit) => {
      bodies.push(init?.body ? JSON.parse(String(init.body)) : null)
      const next = responses[i++]
      if (!next) throw new Error('unexpected request')
      return next()
    })
  )
}

function run(over: Partial<Parameters<typeof runDeepSeek>[0]> = {}) {
  const events: AgentEvent[] = []
  const approve = vi.fn(async () => ({ behavior: 'deny' as const, message: 'The user denied this action.' }))
  const done = runDeepSeek({
    runId: 'r1',
    plan,
    model: 'deepseek-chat',
    cwd: dir,
    autonomy: 'full',
    approvals: true,
    instructions: 'Be helpful.',
    prompt: 'Do the thing',
    bridge: null,
    connectors: [],
    maxSteps: 10,
    signal: new AbortController().signal,
    send: (e) => events.push(e),
    approve,
    ...over
  })
  return { events, done, approve }
}

describe('DeepSeek stream', () => {
  it('assembles text, reasoning, split tool-call fragments and usage', async () => {
    stubFetch(() =>
      sse([
        delta({ reasoning_content: 'Let me ' }),
        delta({ reasoning_content: 'think.' }),
        delta({ content: 'Hello' }),
        delta({ content: ' there' }),
        ...toolCall('call_1', 'Read', { file_path: 'a.txt' }),
        { choices: [], usage: { prompt_tokens: 120, completion_tokens: 30, prompt_cache_hit_tokens: 64 } }
      ])
    )
    const text: string[] = []
    const thinking: string[] = []
    const out = await streamChat({ model: 'deepseek-chat', messages: [{ role: 'user', content: 'hi' }] }, { text: (d) => text.push(d), reasoning: (d) => thinking.push(d) }, new AbortController().signal)
    expect(text.join('')).toBe('Hello there')
    expect(thinking.join('')).toBe('Let me think.')
    expect(out.toolCalls).toEqual([{ id: 'call_1', type: 'function', function: { name: 'Read', arguments: '{"file_path":"a.txt"}' } }])
    expect(out.finish).toBe('tool_calls')
    expect(out.usage?.prompt_cache_hit_tokens).toBe(64)
    expect(bodies[0]).toMatchObject({ model: 'deepseek-chat', stream: true, stream_options: { include_usage: true } })
  })

  it('explains an empty balance in plain words', async () => {
    stubFetch(() => new Response(JSON.stringify({ error: { message: 'Insufficient Balance' } }), { status: 402 }))
    await expect(streamChat({ model: 'deepseek-chat', messages: [] }, { text() {}, reasoning() {} }, new AbortController().signal)).rejects.toMatchObject({
      kind: 'balance'
    })
  })
})

describe('DeepSeek agent loop', () => {
  it('runs a tool, feeds the result back, and finishes with the answer', async () => {
    writeFileSync(join(dir, 'a.txt'), 'the secret is 42\n')
    stubFetch(
      () => sse(toolCall('call_1', 'Read', { file_path: 'a.txt' })),
      () => sse([delta({ content: 'The file says 42.' }, 'stop')])
    )
    const { events, done } = run()
    expect(await done).toBe('ok')
    const tools = events.filter((e): e is Extract<AgentEvent, { type: 'tool' }> => e.type === 'tool')
    expect(tools.map((t) => t.status)).toEqual(['running', 'done'])
    expect(tools[0].name).toBe('Read file')
    expect(tools[1].output).toContain('the secret is 42')
    expect(events.filter((e) => e.type === 'text').map((e) => (e as { delta: string }).delta).join('')).toContain('The file says 42.')
    // The second request carries the assistant's tool call and the tool's answer.
    const second = bodies[1].messages
    expect(second.at(-2)).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'call_1' }] })
    expect(second.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'call_1' })
    expect(second.at(-1).content).toContain('the secret is 42')
  })

  it('edits files exactly once and refuses ambiguous edits', async () => {
    writeFileSync(join(dir, 'b.ts'), 'const a = 1\nconst b = 1\n')
    stubFetch(
      () => sse(toolCall('c1', 'Edit', { file_path: 'b.ts', old_string: '= 1', new_string: '= 2' })),
      () => sse(toolCall('c2', 'Edit', { file_path: 'b.ts', old_string: 'const a = 1', new_string: 'const a = 3' })),
      () => sse([delta({ content: 'Done.' }, 'stop')])
    )
    const { events, done } = run()
    expect(await done).toBe('ok')
    const results = events.filter((e): e is Extract<AgentEvent, { type: 'tool' }> => e.type === 'tool' && e.status !== 'running')
    expect(results[0].status).toBe('error')
    expect(results[0].output).toMatch(/appears 2 times/)
    expect(results[1].status).toBe('done')
    expect(readFileSync(join(dir, 'b.ts'), 'utf8')).toBe('const a = 3\nconst b = 1\n')
  })

  it('never writes in Read only mode', async () => {
    stubFetch(
      () => sse(toolCall('c1', 'Write', { file_path: 'new.txt', content: 'x' })),
      () => sse([delta({ content: 'I could not write it.' }, 'stop')])
    )
    const { events, done } = run({ autonomy: 'readonly' })
    expect(await done).toBe('ok')
    const result = events.find((e): e is Extract<AgentEvent, { type: 'tool' }> => e.type === 'tool' && e.status === 'error')
    expect(result?.output).toMatch(/Read only/)
    expect(() => readFileSync(join(dir, 'new.txt'))).toThrow()
  })

  it('asks before a risky command in Balanced mode, and respects a no', async () => {
    stubFetch(
      () => sse(toolCall('c1', 'Bash', { command: 'rm -rf build' })),
      () => sse([delta({ content: 'Skipped.' }, 'stop')])
    )
    const { events, done, approve } = run({ autonomy: 'balanced' })
    expect(await done).toBe('ok')
    expect(approve).toHaveBeenCalledWith('Bash', expect.objectContaining({ command: 'rm -rf build' }))
    const result = events.find((e): e is Extract<AgentEvent, { type: 'tool' }> => e.type === 'tool' && e.status === 'error')
    expect(result?.output).toMatch(/denied/)
  })

  it('runs read-only commands in Balanced mode without asking', async () => {
    stubFetch(
      () => sse(toolCall('c1', 'Bash', { command: 'git status' })),
      () => sse([delta({ content: 'ok' }, 'stop')])
    )
    const { done, approve } = run({ autonomy: 'balanced' })
    expect(await done).toBe('ok')
    expect(approve).not.toHaveBeenCalled()
  })

  it('stops at the step limit with a summary', async () => {
    writeFileSync(join(dir, 'a.txt'), 'x')
    stubFetch(
      () => sse(toolCall('c1', 'Read', { file_path: 'a.txt' })),
      () => sse(toolCall('c2', 'Read', { file_path: 'a.txt' })),
      () => sse([delta({ content: 'Summary: read a.txt twice.' }, 'stop')])
    )
    const { events, done } = run({ maxSteps: 2 })
    expect(await done).toBe('ok')
    expect(events.some((e) => e.type === 'notice' && /stopped after 2 steps/.test(e.message))).toBe(true)
    expect(bodies[2].tool_choice).toBe('none')
  })

  it('hands over to another agent when the key is rejected before any work', async () => {
    stubFetch(() => new Response('{}', { status: 401 }))
    const { events, done } = run()
    expect(await done).toBe('retry')
    expect(events.some((e) => e.type === 'error' && /API key/.test(e.message))).toBe(true)
  })
})

describe('DeepSeek routing and models', () => {
  const req = (prompt: string): RunRequest => ({ runId: 'r', threadId: 't', prompt, workMode: 'code' })
  const all: ProviderId[] = ['claude', 'codex', 'agy', 'opencode', 'deepseek']

  it('takes quick questions, while the paid plans keep the heavy work', () => {
    expect(planRun(req('What does HTTP 418 mean?'), DEFAULT_SETTINGS, all)?.provider).toBe('deepseek')
    expect(planRun(req('Refactor the entire codebase to use the new auth module'), DEFAULT_SETTINGS, all)?.provider).toBe('claude')
  })

  it('does everything when it is the only agent', () => {
    const p = planRun(req('Add a dark mode toggle component in React'), DEFAULT_SETTINGS, ['deepseek'])
    expect(p?.provider).toBe('deepseek')
    expect(['low', 'medium', 'high']).toContain(p?.effort)
  })

  it('lists Auto, the two models, and any new model the account has', () => {
    const list = deepSeekModels(['deepseek-chat', 'deepseek-reasoner', 'deepseek-v4'])
    expect(list.map((m) => m.id)).toEqual(['', 'deepseek-chat', 'deepseek-reasoner', 'deepseek-v4'])
    expect(list[0].variants?.high).toBe('deepseek-reasoner')
    expect(list[0].variants?.low).toBe('deepseek-chat')
  })
})

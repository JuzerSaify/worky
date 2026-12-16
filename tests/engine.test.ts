import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, type AgentEvent } from '@shared/types'

vi.mock('../src/main/settings', () => ({ getSettings: () => DEFAULT_SETTINGS }))
vi.mock('../src/main/deepseek/key', () => ({ getDeepSeekKey: () => 'sk-test', hasDeepSeekKey: () => true }))

const { streamChat } = await import('../src/main/deepseek/api')
const { runEngine } = await import('../src/main/agent/engine')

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

/** A non-streamed reply (the fact check). */
const json = (content: unknown) => () => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(content) } }] }), { status: 200 })

function run(over: Partial<Parameters<typeof runEngine>[0]> = {}) {
  const events: AgentEvent[] = []
  const approve = vi.fn(async () => ({ behavior: 'deny' as const, message: 'The user denied this action.' }))
  const done = runEngine({
    runId: 'r1',
    model: 'deepseek-flash',
    thinking: 'off',
    cwd: dir,
    autonomy: 'full',
    approvals: true,
    system: 'Be helpful.',
    messages: [{ role: 'user', content: 'Do the thing' }],
    toolkit: null,
    connectors: [],
    maxSteps: 10,
    factCheck: false,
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
    const out = await streamChat({ model: 'deepseek-flash', messages: [{ role: 'user', content: 'hi' }] }, { text: (d) => text.push(d), reasoning: (d) => thinking.push(d) }, new AbortController().signal)
    expect(text.join('')).toBe('Hello there')
    expect(thinking.join('')).toBe('Let me think.')
    expect(out.toolCalls).toEqual([{ id: 'call_1', type: 'function', function: { name: 'Read', arguments: '{"file_path":"a.txt"}' } }])
    expect(out.finish).toBe('tool_calls')
    expect(out.usage?.prompt_cache_hit_tokens).toBe(64)
    expect(bodies[0]).toMatchObject({ model: 'deepseek-flash', stream: true, stream_options: { include_usage: true } })
  })

  it('explains an empty balance in plain words', async () => {
    stubFetch(() => new Response(JSON.stringify({ error: { message: 'Insufficient Balance' } }), { status: 402 }))
    await expect(streamChat({ model: 'deepseek-flash', messages: [] }, { text() {}, reasoning() {} }, new AbortController().signal)).rejects.toMatchObject({
      kind: 'balance'
    })
  })
})

describe('agent loop', () => {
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

  it('turns thinking off with a temperature, or on with an effort and no temperature', async () => {
    stubFetch(() => sse([delta({ content: 'ok' }, 'stop')]), () => sse([delta({ content: 'ok' }, 'stop')]))
    await run({ thinking: 'off' }).done
    expect(bodies[0]).toMatchObject({ model: 'deepseek-flash', thinking: { type: 'disabled' }, temperature: 0.2 })
    await run({ thinking: 'high', factCheck: false }).done
    expect(bodies[1]).toMatchObject({ thinking: { type: 'enabled' }, reasoning_effort: 'high' })
    expect(bodies[1].temperature).toBeUndefined()
  })

  it('sends the reasoning back with each tool turn while thinking', async () => {
    writeFileSync(join(dir, 'a.txt'), 'forty-two\n')
    stubFetch(
      () => sse([delta({ reasoning_content: 'I should read the file.' }), ...toolCall('call_1', 'Read', { file_path: 'a.txt' })]),
      () => sse([delta({ content: 'It says forty-two.' }, 'stop')])
    )
    expect(await run({ thinking: 'high', factCheck: false }).done).toBe('ok')
    expect(bodies[1].messages.at(-2)).toMatchObject({ role: 'assistant', reasoning_content: 'I should read the file.', tool_calls: [{ id: 'call_1' }] })
  })

  it('finishes with thinking off when DeepSeek rejects the reasoning', async () => {
    stubFetch(
      () => new Response(JSON.stringify({ error: { message: 'Missing reasoning_content in assistant message' } }), { status: 400 }),
      () => sse([delta({ content: 'Done anyway.' }, 'stop')])
    )
    const { events, done } = run({ thinking: 'high', factCheck: false })
    expect(await done).toBe('ok')
    expect(bodies[1]).toMatchObject({ thinking: { type: 'disabled' } })
    expect(events.some((e) => e.type === 'error')).toBe(false)
  })

  describe('changing the effort mid-task', () => {
    it('uses the new model and thinking from the next step, keeping the whole conversation', async () => {
      writeFileSync(join(dir, 'a.txt'), 'forty-two\n')
      writeFileSync(join(dir, 'b.txt'), 'seven\n')
      let live: { model: string; thinking: 'off' | 'low' | 'high' | 'max' } = { model: 'deepseek-flash', thinking: 'off' }
      stubFetch(
        () => {
          // The person moves from Low to Extra high while the first step runs.
          live = { model: 'deepseek-v4-pro', thinking: 'high' }
          return sse(toolCall('call_1', 'Read', { file_path: 'a.txt' }))
        },
        () => sse([delta({ reasoning_content: 'Now b.' }), ...toolCall('call_2', 'Read', { file_path: 'b.txt' })]),
        () => sse([delta({ content: 'a is forty-two, b is seven.' }, 'stop')])
      )
      expect(await run({ thinking: 'off', live: () => live }).done).toBe('ok')
      expect(bodies[0]).toMatchObject({ model: 'deepseek-flash', thinking: { type: 'disabled' } })
      expect(bodies[1]).toMatchObject({ model: 'deepseek-v4-pro', thinking: { type: 'enabled' }, reasoning_effort: 'high' })
      expect(bodies).toHaveLength(3)
      // Nothing restarted: the second call carries the first step and its result.
      expect(bodies[1].messages.map((m: any) => m.role)).toEqual(['system', 'user', 'assistant', 'tool'])
      expect(bodies[1].messages[3].content).toContain('forty-two')
    })

    it('gives earlier turns an empty reasoning when thinking turns on, and drops it when it turns off', async () => {
      writeFileSync(join(dir, 'a.txt'), 'forty-two\n')
      let live: { model: string; thinking: 'off' | 'low' | 'high' | 'max' } = { model: 'deepseek-flash', thinking: 'off' }
      stubFetch(
        () => {
          const res = sse(toolCall('call_1', 'Read', { file_path: 'a.txt' }))
          live = { model: 'deepseek-flash', thinking: 'low' } // switched on during step 1
          return res
        },
        () => {
          const res = sse([delta({ reasoning_content: 'Read it again to be sure.' }), ...toolCall('call_2', 'LS', { path: '.' })])
          live = { model: 'deepseek-flash', thinking: 'off' } // and off again during step 2
          return res
        },
        () => sse([delta({ content: 'It says forty-two.' }, 'stop')])
      )
      expect(await run({ thinking: 'off', live: () => live }).done).toBe('ok')
      expect(bodies[0]).toMatchObject({ thinking: { type: 'disabled' } })
      expect(bodies[1]).toMatchObject({ thinking: { type: 'enabled' }, reasoning_effort: 'low' })
      expect(bodies[1].messages[2]).toMatchObject({ role: 'assistant', reasoning_content: '' })
      expect(bodies[2]).toMatchObject({ thinking: { type: 'disabled' } })
      for (const m of bodies[2].messages) expect(m.reasoning_content).toBeUndefined()
      expect(bodies[2].messages).toHaveLength(6)
    })

    it('stays off once DeepSeek refused thinking, whatever the effort says', async () => {
      stubFetch(
        () => new Response(JSON.stringify({ error: { message: 'Missing reasoning_content in assistant message' } }), { status: 400 }),
        () => sse([delta({ content: 'Done anyway.' }, 'stop')])
      )
      expect(await run({ thinking: 'high', live: () => ({ model: 'deepseek-flash', thinking: 'high' }) }).done).toBe('ok')
      expect(bodies[1]).toMatchObject({ thinking: { type: 'disabled' } })
    })
  })

  it('calls retired model names by their replacement', async () => {
    stubFetch(() => sse([delta({ content: 'ok' }, 'stop')]))
    await run({ model: 'deepseek-reasoner' }).done
    expect(bodies[0].model).toBe('deepseek-flash')
  })

  it('edits files exactly once and refuses ambiguous edits', async () => {
    writeFileSync(join(dir, 'b.txt'), 'const a = 1\nconst b = 1\n')
    stubFetch(
      () => sse(toolCall('c1', 'Edit', { file_path: 'b.txt', old_string: '= 1', new_string: '= 2' })),
      () => sse(toolCall('c2', 'Edit', { file_path: 'b.txt', old_string: 'const a = 1', new_string: 'const a = 3' })),
      () => sse([delta({ content: 'Done.' }, 'stop')])
    )
    const { events, done } = run()
    expect(await done).toBe('ok')
    const results = events.filter((e): e is Extract<AgentEvent, { type: 'tool' }> => e.type === 'tool' && e.status !== 'running')
    expect(results[0].status).toBe('error')
    expect(results[0].output).toMatch(/appears 2 times/)
    expect(results[1].status).toBe('done')
    expect(readFileSync(join(dir, 'b.txt'), 'utf8')).toBe('const a = 3\nconst b = 1\n')
  })

  it('asks for a check before finishing when code changed and nothing ran', async () => {
    writeFileSync(join(dir, 'calc.js'), 'module.exports = (a, b) => a - b\n')
    stubFetch(
      () => sse(toolCall('c1', 'Edit', { file_path: 'calc.js', old_string: 'a - b', new_string: 'a + b' })),
      () => sse([delta({ content: 'Fixed.' }, 'stop')]),
      () => sse(toolCall('c2', 'Bash', { command: 'node -e "console.log(require(\'./calc.js\')(2, 3))"' })),
      () => sse([delta({ content: 'Fixed: it now adds, and 2 + 3 gives 5.' }, 'stop')])
    )
    const { events, done } = run()
    expect(await done).toBe('ok')
    expect(bodies).toHaveLength(4)
    const nudge = bodies[2].messages.at(-1)
    expect(nudge.role).toBe('user')
    expect(nudge.content).toMatch(/Before you finish: you changed code \(calc\.js\)/)
    expect(events.some((e) => e.type === 'retract')).toBe(true)
    const ran = events.find((e): e is Extract<AgentEvent, { type: 'tool' }> => e.type === 'tool' && e.status === 'done' && e.name === 'Run command')
    expect(ran?.output).toContain('5')
  })

  it('doesn’t ask again once something ran after the change, or for non-code files', async () => {
    writeFileSync(join(dir, 'calc.js'), 'module.exports = 1\n')
    writeFileSync(join(dir, 'notes.md'), '# Notes\n')
    stubFetch(
      () => sse(toolCall('c1', 'Edit', { file_path: 'calc.js', old_string: '= 1', new_string: '= 2' })),
      () => sse(toolCall('c2', 'Bash', { command: 'node -e "require(\'./calc.js\')"' })),
      () => sse(toolCall('c3', 'Edit', { file_path: 'notes.md', old_string: '# Notes', new_string: '# Notes\n- calc is 2' })),
      () => sse([delta({ content: 'Done.' }, 'stop')]),
      json({ ok: true, done: true })
    )
    expect(await run().done).toBe('ok')
    // No verify nudge: four model calls, then only the final check of a three-step task.
    expect(bodies).toHaveLength(5)
    expect(bodies[4].stream).toBeFalsy()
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

  it('reports a rejected key in plain words', async () => {
    stubFetch(() => new Response('{}', { status: 401 }))
    const { events, done } = run()
    expect(await done).toBe('auth')
    expect(events.some((e) => e.type === 'error' && /API key/.test(e.message))).toBe(true)
  })

  it('retries a dropped connection before giving up', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      stubFetch(
        () => new Response('busy', { status: 503 }),
        () => sse([delta({ content: 'Back.' }, 'stop')])
      )
      const { events, done } = run()
      await vi.advanceTimersByTimeAsync(2_500)
      expect(await done).toBe('ok')
      expect(events.some((e) => e.type === 'log' && /Retrying/.test(e.line))).toBe(true)
    } finally {
      vi.useRealTimers()
    }
  })

  it('repairs sloppy JSON arguments instead of failing the step', async () => {
    writeFileSync(join(dir, 'a.txt'), 'hello')
    stubFetch(
      () =>
        sse([
          delta({ tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'Read', arguments: '```json\n{"file_path": "a.txt",}\n```' } }] }, 'tool_calls')
        ]),
      () => sse([delta({ content: 'It says hello.' }, 'stop')])
    )
    const { events, done } = run()
    expect(await done).toBe('ok')
    expect(events.some((e) => e.type === 'tool' && e.status === 'done' && /hello/.test(e.output ?? ''))).toBe(true)
  })

  it('refuses the same look a third time while nothing changed, but allows it after a change', async () => {
    writeFileSync(join(dir, 'a.txt'), 'x')
    const read = (id: string) => () => sse(toolCall(id, 'Read', { file_path: 'a.txt' }))
    stubFetch(read('c1'), read('c2'), read('c3'), () => sse(toolCall('c4', 'Write', { file_path: 'a.txt', content: 'y' })), read('c5'), () => sse([delta({ content: 'Done.' }, 'stop')]))
    const { events, done } = run()
    expect(await done).toBe('ok')
    const results = events.filter((e): e is Extract<AgentEvent, { type: 'tool' }> => e.type === 'tool' && e.status !== 'running')
    expect(results.map((r) => r.status)).toEqual(['done', 'done', 'error', 'done', 'done'])
    expect(results[2].output).toMatch(/already made this exact Read call/)
    expect(bodies[3].messages.at(-1).content).toMatch(/do not claim it worked/)
  })

  it('continues a reply cut off by the output limit', async () => {
    stubFetch(
      () => sse([delta({ content: 'Part one, ' }, 'length')]),
      () => sse([delta({ content: 'part two.' }, 'stop')])
    )
    const { events, done } = run()
    expect(await done).toBe('ok')
    expect(events.filter((e) => e.type === 'text').map((e) => (e as { delta: string }).delta).join('')).toBe('Part one, part two.')
    expect(bodies[1].messages.at(-1).content).toMatch(/Continue exactly where it stopped/)
  })
})

describe('never ends unfinished (a)', () => {
  const plan = (a: string, b: string) => ({ todos: [{ content: 'Rename the photos', status: a }, { content: 'Make the index page', status: b }] })
  const texts = (events: AgentEvent[]) => events.filter((e) => e.type === 'text').map((e) => (e as { delta: string }).delta).join('')

  it('sends the agent back to work when its plan still has open items', async () => {
    stubFetch(
      () => sse(toolCall('p1', 'TodoWrite', plan('in_progress', 'pending'))),
      () => sse([delta({ content: 'I renamed the photos.' }, 'stop')]),
      () => sse(toolCall('p2', 'TodoWrite', plan('completed', 'completed'))),
      () => sse([delta({ content: 'Renamed the photos and made the index page.' }, 'stop')]),
      json({ ok: true, done: true })
    )
    const { events, done } = run()
    expect(await done).toBe('ok')
    expect(bodies[2].messages.at(-1).content).toMatch(/unfinished items:\n- Rename the photos\n- Make the index page/)
    expect(events.some((e) => e.type === 'retract')).toBe(true)
    expect(texts(events)).toContain('made the index page')
  })

  it('carries on when the check of the work finds parts of the request not done', async () => {
    writeFileSync(join(dir, 'a.txt'), 'x')
    stubFetch(
      () => sse(toolCall('c1', 'LS', { path: '.' })),
      () => sse(toolCall('c2', 'Read', { file_path: 'a.txt' })),
      () => sse(toolCall('c3', 'Glob', { pattern: '*.txt' })),
      () => sse([delta({ content: 'Looked at the files.' }, 'stop')]),
      json({ ok: true, done: false, missing: ['Write the summary to summary.md'] }),
      () => sse(toolCall('c4', 'Write', { file_path: 'summary.md', content: 'one file: a.txt' })),
      () => sse([delta({ content: 'Wrote summary.md listing a.txt.' }, 'stop')]),
      json({ ok: true, done: true })
    )
    const { events, done } = run()
    expect(await done).toBe('ok')
    expect(readFileSync(join(dir, 'summary.md'), 'utf8')).toBe('one file: a.txt')
    expect(bodies[5].messages.at(-1).content).toMatch(/aren't done yet:\n- Write the summary to summary.md/)
    expect(events.some((e) => e.type === 'notice' && /carrying on/.test(e.message))).toBe(true)
  })

  it('doesn’t take a blank reply as the end', async () => {
    stubFetch(
      () => sse([delta({ content: '' }, 'stop')]),
      () => sse([delta({ content: 'Paris.' }, 'stop')])
    )
    const { events, done } = run()
    expect(await done).toBe('ok')
    expect(texts(events)).toBe('Paris.')
  })

  it('stops nudging after two tries, so it can never loop forever', async () => {
    stubFetch(
      () => sse(toolCall('p1', 'TodoWrite', plan('in_progress', 'pending'))),
      () => sse([delta({ content: 'Partly done.' }, 'stop')]),
      () => sse([delta({ content: 'Partly done.' }, 'stop')]),
      () => sse([delta({ content: 'I can’t make the index page: the photos folder is read-only.' }, 'stop')]),
      json({ ok: true, done: true })
    )
    expect(await run().done).toBe('ok')
    expect(bodies).toHaveLength(5)
  })

  it('rides out a long outage instead of quitting the task', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      stubFetch(
        () => new Response('busy', { status: 503 }),
        () => new Response('busy', { status: 503 }),
        () => new Response('busy', { status: 503 }),
        () => new Response('busy', { status: 503 }),
        () => sse([delta({ content: 'Back.' }, 'stop')])
      )
      const { events, done } = run()
      await vi.advanceTimersByTimeAsync(2_000 + 6_000 + 15_000 + 30_000 + 100)
      expect(await done).toBe('ok')
      expect(events.filter((e) => e.type === 'log' && /Retrying/.test(e.line))).toHaveLength(4)
      expect(events.some((e) => e.type === 'error')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('asks again for a reply cut off mid-stream, dropping the half that arrived', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout'] })
    try {
      const broken = () => {
        let sent = false
        const body = new ReadableStream<Uint8Array>({
          pull(ctrl) {
            if (sent) return ctrl.error(new Error('socket hang up'))
            sent = true
            ctrl.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(delta({ content: 'Half an ans' }))}\n\n`))
          }
        })
        return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
      }
      stubFetch(broken, () => sse([delta({ content: 'The whole answer.' }, 'stop')]))
      const { events, done } = run()
      await vi.advanceTimersByTimeAsync(2_100)
      expect(await done).toBe('ok')
      expect(events.some((e) => e.type === 'retract')).toBe(true)
      expect(events.some((e) => e.type === 'error')).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })

  it('goes past the step limit while the steps keep working, and stops when they don’t', async () => {
    writeFileSync(join(dir, 'a.txt'), 'x')
    const reads = Array.from({ length: 16 }, (_, i) => () => sse(toolCall(`r${i}`, i % 2 ? 'Read' : 'LS', i % 2 ? { file_path: 'a.txt', offset: i } : { path: `.` + '/'.repeat(i) })))
    stubFetch(...reads, () => sse([delta({ content: 'Done.' }, 'stop')]), json({ ok: true, done: true }))
    const { events, done } = run({ maxSteps: 10 })
    expect(await done).toBe('ok')
    expect(events.some((e) => e.type === 'log' && /allowing \d+ more steps/.test(e.line))).toBe(true)
    expect(events.some((e) => e.type === 'notice' && /stopped after/.test(e.message))).toBe(false)
  })
})

describe('long tasks keep their thread (c)', () => {
  it('folds older steps into the task state and keeps goal, plan and notes in view', async () => {
    for (let i = 0; i < 30; i++) writeFileSync(join(dir, `part${i}.txt`), `${'filler '.repeat(400)}\nRegion ${i} total is ${1000 + i}.\n`)
    const states: any[] = []
    const script: Array<() => Response> = [
      () => sse(toolCall('plan', 'TodoWrite', { todos: [{ content: 'Collect every region total', status: 'in_progress' }, { content: 'Write the table', status: 'pending' }] })),
      () => sse(toolCall('note', 'TaskNote', { note: 'Region 3 total is 1003' })),
      ...Array.from({ length: 30 }, (_, i) => () => sse(toolCall(`r${i}`, 'Read', { file_path: `part${i}.txt` })))
    ]
    let summaries = 0
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const body = JSON.parse(String(init!.body))
        bodies.push(body)
        if (!body.stream) {
          if (/compress the earlier part/.test(body.messages[0].content)) {
            summaries++
            return new Response(JSON.stringify({ choices: [{ message: { content: `- summary ${summaries}: parts read so far` } }] }), { status: 200 })
          }
          return json({ ok: true, done: true })()
        }
        const next = script.shift()
        return next ? next() : sse([delta({ content: 'All totals collected.' }, 'stop')])
      })
    )
    const { events, done } = run({ messages: [{ role: 'user', content: 'GOAL-7f3: add up the region totals' }], maxSteps: 60, budget: { foldAt: 6_000 }, onState: (s) => states.push(s) })
    expect(await done).toBe('ok')
    expect(summaries).toBeGreaterThan(0)
    expect(events.some((e) => e.type === 'log' && /Folded \d+ older messages/.test(e.line))).toBe(true)
    const chat = bodies.filter((b) => b.stream)
    const last = chat.at(-1)
    const all = JSON.stringify(last.messages)
    // The request itself, the goal, the plan, the note and the summary are all still there…
    expect(last.messages[1]).toEqual({ role: 'user', content: 'GOAL-7f3: add up the region totals' })
    for (const part of ['Collect every region total', 'Region 3 total is 1003', 'summary 1: parts read so far']) expect(all).toContain(part)
    // …while the conversation stayed small, with the state attached once, to the newest message.
    expect(JSON.stringify(last.messages).length).toBeLessThan(60_000)
    for (const b of chat) expect(JSON.stringify(b.messages).split('<task-state>').length - 1).toBeLessThanOrEqual(1)
    expect(String(last.messages.at(-1).content)).toContain('<task-state>')
    // No tool result lost the call that asked for it.
    for (const b of chat) {
      const ids = new Set(b.messages.flatMap((m: any) => (m.tool_calls ?? []).map((c: any) => c.id)))
      for (const m of b.messages) if (m.role === 'tool') expect(ids.has(m.tool_call_id)).toBe(true)
    }
    expect(states.at(-1).notes).toEqual(['Region 3 total is 1003'])
  })

  it('starts a continued task with the plan and notes it stopped with', async () => {
    stubFetch(
      () => sse(toolCall('p1', 'TodoWrite', { todos: [{ content: 'Make the index page', status: 'completed' }] })),
      () => sse([delta({ content: 'Made the index page.' }, 'stop')]),
      json({ ok: true, done: true })
    )
    expect(await run({ seed: { todos: [{ content: 'Make the index page', status: 'pending' }], notes: ['42 photos renamed'] }, maxSteps: 5 }).done).toBe('ok')
    const first = JSON.stringify(bodies[0].messages)
    expect(first).toContain('[ ] Make the index page')
    expect(first).toContain('42 photos renamed')
  })
})

describe('no fixed steps (e)', () => {
  it('starts acting at once, with no plan to approve first', async () => {
    writeFileSync(join(dir, 'a.txt'), 'x')
    stubFetch(() => sse(toolCall('c1', 'Read', { file_path: 'a.txt' })), () => sse([delta({ content: 'It holds x.' }, 'stop')]))
    const { events, done } = run()
    expect(await done).toBe('ok')
    expect(bodies[0].stream).toBe(true)
    expect(bodies[0].tools.some((t: any) => t.function.name === 'TaskNote')).toBe(true)
    expect(events.some((e) => e.type === 'approval')).toBe(false)
  })
})

describe('grounding', () => {
  it('checks the answer against what the tools found and has the agent correct it', async () => {
    writeFileSync(join(dir, 'sales.csv'), 'month,total\njan,120\nfeb,90\n')
    const claim = 'I read sales.csv. Total sales across January and February were 310, with February the strongest month by far in the file.'
    stubFetch(
      () => sse(toolCall('c1', 'Read', { file_path: 'sales.csv' })),
      () => sse([delta({ content: claim }, 'stop')]),
      json({ ok: false, problems: ['"310" does not match the file (120 + 90 = 210)', 'February (90) is lower than January (120)'] }),
      () => sse([delta({ content: 'Total sales were 210; January (120) was stronger than February (90).' }, 'stop')])
    )
    const { events, done } = run({ factCheck: true })
    expect(await done).toBe('ok')
    const types = events.map((e) => e.type)
    expect(types).toContain('retract')
    expect(types.indexOf('retract')).toBeLessThan(types.lastIndexOf('text'))
    expect(events.some((e) => e.type === 'notice' && /correcting 2 details/.test(e.message))).toBe(true)
    // The checker sees the evidence and the claim.
    expect(bodies[2].response_format).toEqual({ type: 'json_object' })
    expect(JSON.stringify(bodies[2].messages)).toContain('jan,120')
    expect(bodies[3].messages.at(-1).content).toMatch(/120 \+ 90 = 210/)
  })

  it('keeps a supported answer as it is', async () => {
    writeFileSync(join(dir, 'sales.csv'), 'month,total\njan,120\nfeb,90\n')
    stubFetch(
      () => sse(toolCall('c1', 'Read', { file_path: 'sales.csv' })),
      () => sse([delta({ content: 'The file lists two months: January at 120 and February at 90, so 210 in total across both.' }, 'stop')]),
      json({ ok: true })
    )
    const { events, done } = run({ factCheck: true })
    expect(await done).toBe('ok')
    expect(events.some((e) => e.type === 'retract')).toBe(false)
    expect(bodies).toHaveLength(3)
  })

  it('does not check chit-chat or answers with no tool work', async () => {
    stubFetch(() => sse([delta({ content: 'Hi! How can I help you today with your files, code or anything on your computer?' }, 'stop')]))
    const { done } = run({ factCheck: true })
    expect(await done).toBe('ok')
    expect(bodies).toHaveLength(1)
  })
})

describe('live computer use in the loop (b)(d)', () => {
  const tool = (name: string) => ({ name, description: name, inputSchema: { type: 'object', properties: {} } })
  const picture = { content: [{ type: 'text', text: 'Window: Paint (little to read)' }, { type: 'image', data: 'QUFBQQ==', mimeType: 'image/jpeg' }] }

  it('shows Flash a low-detail picture of a window it can’t read, once', async () => {
    const kit = { tools: [tool('computer_observe')], call: vi.fn(async () => picture) }
    stubFetch(
      () => sse(toolCall('c1', 'computer_observe', {})),
      () => sse([delta({ content: 'I can see the canvas.' }, 'stop')])
    )
    const { done } = run({ toolkit: kit as any })
    expect(await done).toBe('ok')
    const last = bodies[1].messages.at(-1)
    expect(last.role).toBe('user')
    expect(last.content[1]).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUFBQQ==', detail: 'low' } })
    // The picture is for that one step: it isn't kept in the conversation.
    expect(JSON.stringify(bodies[1].messages.slice(0, -1))).not.toContain('image_url')
  })

  it('sends a picture at original detail when the screen tool asks for it, to point into', async () => {
    const sharp = { content: [{ type: 'text', text: 'A picture of the screen, 1280×720 pixels.' }, { type: 'image', data: 'QUFBQQ==', mimeType: 'image/jpeg', detail: 'original' }] }
    const kit = { tools: [tool('computer_look')], call: vi.fn(async () => sharp) }
    stubFetch(
      () => sse(toolCall('c1', 'computer_look', {})),
      () => sse([delta({ content: 'I see it.' }, 'stop')])
    )
    const { done } = run({ toolkit: kit as any })
    expect(await done).toBe('ok')
    const last = bodies[1].messages.at(-1)
    expect(last.content.find((c: any) => c.type === 'image_url')).toEqual({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUFBQQ==', detail: 'original' } })
    expect(JSON.stringify(last.content)).toMatch(/last picture's own pixels/)
  })

  it('carries on from the screen as text if DeepSeek refuses the picture', async () => {
    const sharp = { content: [{ type: 'text', text: 'Controls: [3] button "Save". A picture of the screen is attached, 1280×720 pixels.' }, { type: 'image', data: 'QUFBQQ==', mimeType: 'image/jpeg', detail: 'original' }] }
    const kit = { tools: [tool('computer_observe')], call: vi.fn(async () => sharp) }
    stubFetch(
      () => sse(toolCall('c1', 'computer_observe', {})),
      () => new Response(JSON.stringify({ error: { message: 'image_url is not supported for this request' } }), { status: 400 }),
      () => sse([delta({ content: 'Save is on screen.' }, 'stop')])
    )
    const { events, done } = run({ toolkit: kit as any })
    expect(await done).toBe('ok')
    expect(JSON.stringify(bodies[1].messages)).toContain('image_url')
    expect(JSON.stringify(bodies[2].messages)).not.toContain('image_url')
    expect(JSON.stringify(bodies[2].messages)).toContain('[3] button')
    expect(events.some((e) => e.type === 'log' && /did not accept the picture/.test(e.line))).toBe(true)
    // The look asked for a picture before the refusal only.
    expect(kit.call.mock.calls[0]).toEqual(['computer_observe', {}])
  })

  it('asks for no picture of the screen once DeepSeek has refused one', async () => {
    const sharp = { content: [{ type: 'text', text: 'Controls: [3] button "Save".' }, { type: 'image', data: 'QUFBQQ==', mimeType: 'image/jpeg', detail: 'original' }] }
    const kit = { tools: [tool('computer_observe')], call: vi.fn(async () => sharp) }
    stubFetch(
      () => sse(toolCall('c1', 'computer_observe', {})),
      () => new Response(JSON.stringify({ error: { message: 'image_url is not supported for this request' } }), { status: 400 }),
      () => sse(toolCall('c2', 'computer_observe', { again: true })),
      () => sse([delta({ content: 'Done.' }, 'stop')])
    )
    const { done } = run({ toolkit: kit as any })
    expect(await done).toBe('ok')
    expect(kit.call.mock.calls[1]).toEqual(['computer_observe', { again: true, picture: false }])
  })

  it('gives V4 Pro (no vision) a note instead of the picture', async () => {
    const kit = { tools: [tool('computer_observe')], call: vi.fn(async () => picture) }
    stubFetch(
      () => sse(toolCall('c1', 'computer_observe', {})),
      () => sse([delta({ content: 'Done.' }, 'stop')])
    )
    const { done } = run({ toolkit: kit as any, model: 'deepseek-v4-pro' })
    expect(await done).toBe('ok')
    const sent = JSON.stringify(bodies[1].messages)
    expect(sent).not.toContain('image_url')
    expect(sent).toContain("A picture was returned that this model can't see")
    // A look doesn't spend time on a picture this model can't use.
    expect(kit.call.mock.calls[0]).toEqual(['computer_observe', { picture: false }])
  })

  it('doesn’t run the rest of a turn blind after a screen action fails', async () => {
    const kit = {
      tools: [tool('computer_click'), tool('computer_type')],
      call: vi.fn(async (name: string) => (name === 'computer_click' ? { content: [{ type: 'text', text: 'No element [9] on screen now.' }], isError: true } : { content: [{ type: 'text', text: 'Typed.' }] }))
    }
    stubFetch(
      () =>
        sse([
          delta({ tool_calls: [{ index: 0, id: 'a', type: 'function', function: { name: 'computer_click', arguments: '{"id":9}' } }] }),
          delta({ tool_calls: [{ index: 1, id: 'b', type: 'function', function: { name: 'computer_type', arguments: '{"text":"hi"}' } }] }, 'tool_calls')
        ]),
      () => sse([delta({ content: 'The button was gone; I stopped there.' }, 'stop')])
    )
    const { events, done } = run({ toolkit: kit as any })
    expect(await done).toBe('ok')
    expect(kit.call).toHaveBeenCalledTimes(1)
    const typed = bodies[1].messages.find((m: any) => m.role === 'tool' && m.tool_call_id === 'b')
    expect(typed.content).toMatch(/^Not run: an earlier action in this step failed/)
    expect(events.some((e) => e.type === 'tool' && e.toolId === 'b' && e.status === 'error')).toBe(true)
  })

  it('takes in what the person adds mid-task before the next step, without restarting', async () => {
    writeFileSync(join(dir, 'a.txt'), 'hello')
    const said = [[], ['Use the blue folder instead']]
    const inbox = vi.fn(() => said.shift() ?? [])
    stubFetch(
      () => sse(toolCall('c1', 'Read', { file_path: 'a.txt' })),
      () => sse([delta({ content: 'Moved it to the blue folder.' }, 'stop')])
    )
    const { done } = run({ inbox })
    expect(await done).toBe('ok')
    const sent = bodies[1].messages
    expect(sent[1].content).toContain('Do the thing') // same conversation, nothing restarted
    expect(sent.some((m: any) => m.role === 'tool' && m.content.includes('hello'))).toBe(true)
    expect(sent.at(-1).role).toBe('user')
    expect(sent.at(-1).content).toMatch(/The user added this while you were working:\n“Use the blue folder instead”/)
  })

  it('takes in words that arrive while the final answer is being written', async () => {
    const said = [[], ['Also make it bold']]
    const inbox = vi.fn(() => said.shift() ?? [])
    stubFetch(
      () => sse([delta({ content: 'Here is the title.' }, 'stop')]),
      () => sse([delta({ content: 'Here is the title, in bold.' }, 'stop')])
    )
    const { events, done } = run({ inbox })
    expect(await done).toBe('ok')
    expect(bodies).toHaveLength(2)
    expect(JSON.stringify(bodies[1].messages)).toContain('Also make it bold')
    expect(events.some((e) => e.type === 'retract')).toBe(true)
  })
})

describe('acting while the reply streams (0.9.6)', () => {
  const tool = (name: string) => ({ name, description: name, inputSchema: { type: 'object', properties: {} } })
  /** An SSE stream that waits for `gate` before sending the pieces after `at`. */
  function gated(chunks: unknown[], at: number, gate: Promise<void>, failAfter = false): Response {
    const enc = new TextEncoder()
    let i = 0
    const body = new ReadableStream<Uint8Array>({
      async pull(ctrl) {
        if (i === at) await gate
        if (i >= chunks.length) {
          if (failAfter) return ctrl.error(new Error('socket hang up'))
          ctrl.enqueue(enc.encode('data: [DONE]\n\n'))
          return ctrl.close()
        }
        ctrl.enqueue(enc.encode(`data: ${JSON.stringify(chunks[i++])}\n\n`))
      }
    })
    return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
  }

  it('hands each tool call over the moment the next one starts, with the ids it returns', async () => {
    const handed: string[] = []
    stubFetch(() =>
      sse([
        delta({ tool_calls: [{ index: 0, id: 'a', type: 'function', function: { name: 'Read', arguments: '{"file_' } }] }),
        delta({ tool_calls: [{ index: 0, function: { arguments: 'path":"a.txt"}' } }] }),
        delta({ tool_calls: [{ index: 1, type: 'function', function: { name: 'LS', arguments: '{}' } }] }, 'tool_calls')
      ])
    )
    const out = await streamChat(
      { model: 'deepseek-flash', messages: [] },
      { text() {}, reasoning() {}, call: (c) => handed.push(`${c.id}:${c.function.name}:${c.function.arguments}`) },
      new AbortController().signal
    )
    expect(handed).toHaveLength(2)
    expect(handed[0]).toBe('a:Read:{"file_path":"a.txt"}')
    expect(out.toolCalls.map((c) => `${c.id}:${c.function.name}:${c.function.arguments}`)).toEqual(handed)
  })

  it('starts the first action before the model has finished writing the second', async () => {
    let open!: () => void
    const gate = new Promise<void>((r) => (open = r))
    const order: string[] = []
    const kit = {
      tools: [tool('computer_click'), tool('computer_type')],
      call: vi.fn(async (name: string) => {
        order.push(`ran ${name}`)
        if (name === 'computer_click') open() // the rest of the reply only arrives once the click ran
        return { content: [{ type: 'text', text: 'ok' }] }
      })
    }
    stubFetch(
      () =>
        gated(
          [
            delta({ tool_calls: [{ index: 0, id: 'a', type: 'function', function: { name: 'computer_click', arguments: '{"id":3}' } }] }),
            delta({ tool_calls: [{ index: 1, id: 'b', type: 'function', function: { name: 'computer_type', arguments: '{"text"' } }] }),
            delta({ tool_calls: [{ index: 1, function: { arguments: ':"hi"}' } }] }, 'tool_calls')
          ],
          2,
          gate
        ),
      () => sse([delta({ content: 'Done.' }, 'stop')])
    )
    const { done } = run({ toolkit: kit as any })
    // Without streaming, this would deadlock: the click must run before the reply can end.
    const timeout = new Promise((_, rej) => setTimeout(() => rej(new Error('waited for the whole reply')), 3000))
    await expect(Promise.race([done, timeout])).resolves.toBe('ok')
    expect(order).toEqual(['ran computer_click', 'ran computer_type'])
  })

  it('keeps the actions that ran when the connection drops mid-reply, instead of repeating them', async () => {
    const kit = { tools: [tool('computer_click')], call: vi.fn(async () => ({ content: [{ type: 'text', text: 'Clicked Send.' }] })) }
    stubFetch(
      () =>
        gated(
          [
            delta({ tool_calls: [{ index: 0, id: 'a', type: 'function', function: { name: 'computer_click', arguments: '{"id":1}' } }] }),
            delta({ tool_calls: [{ index: 1, id: 'b', type: 'function', function: { name: 'computer_click', arguments: '{"id"' } }] })
          ],
          99,
          Promise.resolve(),
          true
        ),
      () => sse([delta({ content: 'Sent it.' }, 'stop')])
    )
    const { events, done } = run({ toolkit: kit as any })
    expect(await done).toBe('ok')
    expect(kit.call).toHaveBeenCalledTimes(1) // the half-written second click never ran, the first never ran twice
    expect(events.some((e) => e.type === 'retract')).toBe(false)
    const second = bodies[1].messages
    expect(second.at(-2)).toMatchObject({ role: 'assistant', tool_calls: [{ id: 'a' }] })
    expect(second.at(-1)).toMatchObject({ role: 'tool', tool_call_id: 'a', content: expect.stringContaining('Clicked Send.') })
  })
})

describe('Live sessions (0.9.6)', () => {
  it('waits for the next request after answering, and carries on in the same conversation', async () => {
    writeFileSync(join(dir, 'a.txt'), 'hello')
    const asks = ['Now open b.txt\n\nThe screen right now: …', null]
    const next = vi.fn(async () => asks.shift() ?? null)
    stubFetch(
      () => sse(toolCall('c1', 'Read', { file_path: 'a.txt' })),
      () => sse([delta({ content: 'It says hello.' }, 'stop')]),
      () => sse([delta({ content: 'There is no b.txt.' }, 'stop')])
    )
    const { events, done } = run({ next, brisk: true })
    expect(await done).toBe('ok')
    expect(next).toHaveBeenCalledTimes(2)
    // The second request goes on from the first: its answer and the new request are in view.
    const second = bodies[2].messages
    expect(second.some((m: any) => m.role === 'assistant' && m.content === 'It says hello.')).toBe(true)
    expect(second.at(-1)).toMatchObject({ role: 'user', content: expect.stringContaining('Now open b.txt') })
    expect(events.filter((e) => e.type === 'retract')).toHaveLength(0)
  })

  it('skips the long-task check for a short request, and thinks after a step that failed on screen', async () => {
    const kit = {
      tools: [{ name: 'computer_click', description: 'click', inputSchema: { type: 'object', properties: {} } }],
      call: vi.fn(async () => ({ content: [{ type: 'text', text: 'No element [4] on screen now.' }], isError: true }))
    }
    stubFetch(
      () => sse(toolCall('c1', 'computer_click', { id: 4 })),
      () => sse([delta({ content: 'The button was gone.' }, 'stop')])
    )
    const { done } = run({ toolkit: kit as any, brisk: true, factCheck: true, live: () => ({ model: 'deepseek-flash', thinking: 'off' }) })
    expect(await done).toBe('ok')
    expect(bodies).toHaveLength(2) // no final check for a one-step request
    expect(bodies[0].thinking).toEqual({ type: 'disabled' })
    expect(bodies[1].thinking).toEqual({ type: 'enabled' })
    expect(bodies[1].reasoning_effort).toBe('low')
  })

  it('Live: plans a request with several parts before its first step, then goes at speed', async () => {
    const kit = {
      tools: [{ name: 'computer_click', description: 'click', inputSchema: { type: 'object', properties: {} } }],
      call: vi.fn(async () => ({ content: [{ type: 'text', text: 'Clicked button "File".' }] }))
    }
    stubFetch(
      () => sse(toolCall('c1', 'computer_click', { id: 4 })),
      () => sse([delta({ content: 'Saved it.' }, 'stop')])
    )
    const ask = 'Open the File menu, save this as notes.txt on the desktop and then close Notepad\n\nActive window: Notepad\n[4] MenuItem "File"'
    const { done } = run({ toolkit: kit as any, brisk: true, messages: [{ role: 'user', content: ask }], live: () => ({ model: 'deepseek-flash', thinking: 'off' }) })
    expect(await done).toBe('ok')
    expect(bodies[0].thinking).toEqual({ type: 'enabled' })
    expect(bodies[0].reasoning_effort).toBe('low')
    expect(bodies[1].thinking).toEqual({ type: 'disabled' })
  })

  it('Live: a one-step request goes at once, without a think', async () => {
    stubFetch(() => sse([delta({ content: 'Scrolled.' }, 'stop')]))
    const { done } = run({ brisk: true, messages: [{ role: 'user', content: 'scroll down\n\nActive window: Notepad, with, commas; and then more' }], live: () => ({ model: 'deepseek-flash', thinking: 'off' }) })
    expect(await done).toBe('ok')
    expect(bodies[0].thinking).toEqual({ type: 'disabled' })
  })
})

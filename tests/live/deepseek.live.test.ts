/**
 * Live checks against the real DeepSeek API: the models Worky names still exist, streaming,
 * thinking with tools across turns, a whole run that writes a file, a multi-part task, the
 * balance, and speech-to-text. They catch what the stubbed tests can't, like a retired model or a changed field.
 *
 * They run only with DEEPSEEK_API_KEY set (npm run test:live), and each call is kept small:
 * a full run costs well under one US cent.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, type AgentEvent } from '@shared/types'
import { DEEPSEEK_MODELS, apiModel } from '@shared/models'
import { TOOL_NAMES } from '@shared/steps'

const KEY = process.env.DEEPSEEK_API_KEY?.trim() ?? ''
const BASE = process.env.DEEPSEEK_BASE_URL?.trim()

vi.mock('../../src/main/settings', () => ({
  getSettings: () => ({ ...DEFAULT_SETTINGS, deepseek: { ...DEFAULT_SETTINGS.deepseek, ...(BASE ? { baseUrl: BASE } : {}) } })
}))
vi.mock('../../src/main/deepseek/key', () => ({ getDeepSeekKey: () => KEY || null, hasDeepSeekKey: () => !!KEY }))

const api = await import('../../src/main/deepseek/api')
const { runEngine } = await import('../../src/main/agent/engine')
const { planTask } = await import('../../src/main/agent/router')
const { workyInstructions, environmentLine } = await import('../../src/main/agent/prompts').then(async (p) => ({ ...p, ...(await import('../../src/main/agent/context')) }))

const signal = () => AbortSignal.timeout(90_000)
const noop = { text() {}, reasoning() {} }

describe.skipIf(!KEY)('DeepSeek, live', () => {
  let dir = ''
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'worky-live-'))
  })
  afterAll(() => {
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  it('accepts the key and still offers every model Worky uses', async () => {
    const models = await api.listDeepSeekModels(KEY)
    for (const m of DEEPSEEK_MODELS) expect(models, `DeepSeek no longer lists ${m.id}`).toContain(apiModel(m.id))
  })

  it('reads the balance in the shape Worky expects', async () => {
    const b = await api.getBalance(KEY)
    expect(b).not.toBeNull()
    expect(typeof b!.available).toBe('boolean')
    for (const a of b!.amounts) {
      expect(a.currency).toMatch(/^[A-Z]{3}$/)
      expect(Number.isFinite(a.total)).toBe(true)
    }
  })

  for (const m of DEEPSEEK_MODELS) {
    it(`streams a short answer from ${m.label} with thinking off`, async () => {
      let streamed = ''
      const r = await api.streamChat(
        { model: m.id, thinking: 'off', max_tokens: 20, messages: [{ role: 'user', content: 'Reply with the single word: pong' }] },
        { text: (d) => (streamed += d), reasoning() {} },
        signal()
      )
      expect(r.content.toLowerCase()).toContain('pong')
      expect(streamed).toBe(r.content)
      expect(r.finish).toBeTruthy()
      expect(r.usage?.prompt_tokens).toBeGreaterThan(0)
    })
  }

  it('thinks, calls a tool, and continues after the result with its reasoning passed back', async () => {
    const tools: import('../../src/main/deepseek/api').ToolSpec[] = [
      {
        type: 'function',
        function: {
          name: 'get_secret_number',
          description: 'Returns the secret number. Call it whenever the user asks for the secret number.',
          parameters: { type: 'object', properties: {}, additionalProperties: false }
        }
      }
    ]
    const messages: import('../../src/main/deepseek/api').ChatMessage[] = [{ role: 'user', content: 'What is the secret number? Use the tool, then answer with just the number.' }]
    let reasoning = ''
    const first = await api.streamChat({ model: 'deepseek-flash', thinking: 'low', max_tokens: 800, tools, tool_choice: 'auto', messages }, { text() {}, reasoning: (d) => (reasoning += d) }, signal())
    expect(first.toolCalls.length, 'the model should call the tool').toBeGreaterThan(0)
    expect(first.toolCalls[0].function.name).toBe('get_secret_number')
    expect(first.reasoning).toBe(reasoning)

    // With thinking on, DeepSeek wants the turn's reasoning back alongside its tool calls.
    messages.push({ role: 'assistant', content: first.content || null, tool_calls: first.toolCalls, reasoning_content: first.reasoning })
    for (const c of first.toolCalls) messages.push({ role: 'tool', tool_call_id: c.id, content: '4817' })
    const second = await api.streamChat({ model: 'deepseek-flash', thinking: 'low', max_tokens: 800, tools, tool_choice: 'auto', messages }, noop, signal())
    expect(second.toolCalls).toHaveLength(0)
    expect(second.content).toContain('4817')
  })

  it('answers in JSON when asked', async () => {
    const j = await api.completeJson<{ ok?: boolean; n?: number }>('deepseek-flash', 'Reply only with JSON.', 'Return {"ok": true, "n": 3}.')
    expect(j.ok).toBe(true)
    expect(j.n).toBe(3)
  })

  /** A whole run, as the app makes it: Worky's own brief, its native tools, a real folder. */
  function run(prompt: string, over: Partial<Parameters<typeof runEngine>[0]> = {}) {
    const events: AgentEvent[] = []
    const settings = { ...DEFAULT_SETTINGS, autonomy: 'full' as const }
    const plan = planTask({ runId: 'live', threadId: 'live', prompt, cwd: dir, workMode: 'cowork' }, settings)
    const system = workyInstructions({ mode: 'cowork', cwd: dir, plan, environment: environmentLine() })
    const done = runEngine({
      runId: 'live',
      model: 'deepseek-flash',
      thinking: 'off',
      cwd: dir,
      autonomy: 'full',
      approvals: false,
      system,
      messages: [{ role: 'user', content: prompt }],
      toolkit: null,
      connectors: [],
      maxSteps: 8,
      factCheck: true,
      signal: signal(),
      send: (e) => events.push(e),
      approve: async () => ({ behavior: 'allow' as const, updatedInput: {} }),
      ...over
    })
    return { events, done }
  }

  it('does a small task end to end: writes a file, reads it back and reports', async () => {
    const { events, done } = run('Create a file named hello.txt in the current folder containing exactly the text: hi from worky. Then read it back to check it.')
    const outcome = await done
    const errors = events.filter((e) => e.type === 'error')
    expect(errors, JSON.stringify(errors)).toHaveLength(0)
    expect(outcome).toBe('ok')
    expect(readFileSync(join(dir, 'hello.txt'), 'utf8').trim()).toBe('hi from worky')
    expect(events.some((e) => e.type === 'tool' && e.name === TOOL_NAMES.Write)).toBe(true)
  })

  /**
   * A small real coding task, as a measure of what the agent can do: a project with a bug and a
   * failing test. It passes only if the tests pass afterwards, whatever the agent says.
   */
  it('fixes a bug so a failing test passes', async () => {
    const proj = join(dir, 'cart')
    mkdirSync(proj, { recursive: true })
    writeFileSync(
      join(proj, 'cart.js'),
      [
        '// Totals for a shopping cart. Prices are in cents.',
        'function subtotal(items) {',
        '  return items.reduce((sum, it) => sum + it.price, 0)',
        '}',
        '',
        '// Percentage discount, e.g. 10 for 10% off, rounded to whole cents.',
        'function applyDiscount(cents, percent) {',
        '  return cents - percent',
        '}',
        '',
        'module.exports = { subtotal, applyDiscount }',
        ''
      ].join('\n')
    )
    writeFileSync(
      join(proj, 'test.js'),
      [
        "const assert = require('node:assert')",
        "const { subtotal, applyDiscount } = require('./cart')",
        'const items = [{ price: 1000, qty: 2 }, { price: 250, qty: 4 }]',
        'assert.strictEqual(subtotal(items), 3000, "subtotal counts each item\'s quantity")',
        'assert.strictEqual(applyDiscount(3000, 10), 2700, "10% off 3000 is 2700")',
        'assert.strictEqual(applyDiscount(999, 15), 849, "rounds to whole cents")',
        "console.log('all tests pass')",
        ''
      ].join('\n')
    )
    const settings = { ...DEFAULT_SETTINGS, autonomy: 'full' as const }
    const prompt = 'The tests in this folder fail. Run `node test.js`, find the bugs in cart.js and fix them so every test passes. Don’t change test.js.'
    const plan = planTask({ runId: 'eval', threadId: 'eval', prompt, cwd: proj, workMode: 'code' }, settings)
    const events: AgentEvent[] = []
    const outcome = await runEngine({
      runId: 'eval',
      model: plan.model ?? 'deepseek-flash',
      thinking: plan.thinking ?? 'off',
      cwd: proj,
      autonomy: 'full',
      approvals: false,
      system: workyInstructions({ mode: 'code', cwd: proj, plan, environment: environmentLine() }),
      messages: [{ role: 'user', content: prompt }],
      toolkit: null,
      connectors: [],
      maxSteps: 16,
      factCheck: true,
      signal: AbortSignal.timeout(170_000),
      send: (e) => events.push(e),
      approve: async () => ({ behavior: 'allow' as const, updatedInput: {} })
    })
    expect(outcome).toBe('ok')
    const out = execFileSync(process.execPath, ['test.js'], { cwd: proj, encoding: 'utf8' })
    expect(out).toContain('all tests pass')
    expect(readFileSync(join(proj, 'test.js'), 'utf8')).toContain('rounds to whole cents')
  })

  it('finishes every part of a multi-part request, and the final check reads its JSON', async () => {
    for (const n of ['a', 'b', 'c']) writeFileSync(join(dir, `${n}.txt`), `note ${n}\n`)
    const { events, done } = run('Organize the files in this folder: make a folder named notes, move every .txt file into it, then write notes/index.md listing the files in notes. Check the result.', {
      maxSteps: 14
    })
    expect(await done).toBe('ok')
    for (const n of ['a', 'b', 'c']) expect(readFileSync(join(dir, 'notes', `${n}.txt`), 'utf8')).toBe(`note ${n}\n`)
    expect(readFileSync(join(dir, 'notes', 'index.md'), 'utf8')).toMatch(/a\.txt[\s\S]*b\.txt[\s\S]*c\.txt/)
    expect(events.some((e) => e.type === 'log' && /final check didn.t run/.test(e.line)), 'the check should parse').toBe(false)
  })

  it('speech-to-text accepts the WAV voice mode sends', async () => {
    // Two seconds of a hummed tone: not words, so the transcript may be empty, but the request
    // (multipart "file", 16 kHz 16-bit mono WAV, the chat key) must be accepted.
    const { encodeWav } = await import('@shared/voice')
    const { transcribe } = await import('../../src/main/deepseek/asr')
    const tone = new Float32Array(32_000).map((_, i) => 0.2 * Math.sin((2 * Math.PI * 220 * i) / 16_000))
    const out = await transcribe(encodeWav(tone), signal())
    expect(typeof out.text).toBe('string')
    expect(out.durationMs).toBeGreaterThan(1_500)
    console.log(`speech-to-text answered in ${out.tookMs} ms for ${out.durationMs} ms of audio`)
  })
})

describe.runIf(!KEY)('DeepSeek, live (skipped)', () => {
  it('needs DEEPSEEK_API_KEY', () => {
    console.warn('DEEPSEEK_API_KEY is not set, so the live DeepSeek checks were skipped.')
  })
})

/**
 * Step and task timings, before and after a change. Run: npm run test:perf (PERF_LABEL=before|after).
 *
 * What this measures is Worky's own time: how long a computer action takes from the call to the
 * report the agent reads, on a pretend desktop whose apps react after a set delay and whose
 * accessibility reads cost 60 ms (about what UI Automation takes on a simple window); and how much
 * the agent loop adds per step with a model that answers instantly. DeepSeek's own response time is
 * not part of it: that needs the live API.
 */
import { afterAll, describe, expect, it, vi } from 'vitest'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, type AgentEvent } from '@shared/types'
import { FakeDesktop, type FakeOptions } from './fake-desktop'

vi.mock('electron', () => {
  const img = {
    isEmpty: () => false,
    getSize: () => ({ width: 480, height: 270 }),
    resize: () => ({ toBitmap: () => new Uint8Array(64 * 36 * 4) }),
    toJPEG: () => Buffer.from('jpeg'),
    toPNG: () => Buffer.from('png')
  }
  const display = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, size: { width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1 }
  return {
    desktopCapturer: { getSources: async () => [{ display_id: '1', thumbnail: img }] },
    globalShortcut: { register: () => true, unregister: () => {}, isRegistered: () => false },
    screen: {
      getPrimaryDisplay: () => display,
      getDisplayNearestPoint: () => display,
      dipToScreenPoint: (p: unknown) => p,
      screenToDipPoint: (p: unknown) => p,
      getCursorScreenPoint: () => fake?.cursor ?? { x: 5, y: 5 }
    },
    powerMonitor: { getSystemIdleTime: () => 600 },
    BrowserWindow: class {},
    app: { getPath: () => tmpdir(), getVersion: () => '0.0.0' }
  }
})
// The overlay draws on screen; here every call just resolves.
vi.mock('../../src/main/computer/overlay', () => ({
  ComputerOverlay: function () {
    return new Proxy({}, { get: (_t, p) => (p === 'hideForCapture' ? (fn: () => unknown) => fn() : p === 'supported' ? false : () => Promise.resolve(true)) })
  }
}))
let fake: FakeDesktop
vi.mock('../../src/main/computer/driver', async (orig) => ({ ...(await orig<object>()), createDriver: () => fake }))
vi.mock('../../src/main/settings', () => ({ getSettings: () => DEFAULT_SETTINGS }))
vi.mock('../../src/main/deepseek/key', () => ({ getDeepSeekKey: () => 'sk-test', hasDeepSeekKey: () => true }))

const { ComputerController } = await import('../../src/main/computer/controller')
const { runEngine } = await import('../../src/main/agent/engine')

const LABEL = process.env.PERF_LABEL || 'run'
const results: Record<string, unknown> = {}
const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]
const text = (r: { content: Array<{ type: string; text?: string }> }) => r.content.map((c) => c.text ?? '').join('\n')

function controller(o: FakeOptions) {
  fake = new FakeDesktop(o)
  const hooks = {
    window: () => null,
    enabled: () => true,
    stepAside: () => false,
    confirmRisky: () => false,
    label: () => 'Worky',
    threadFor: () => 't1',
    confirm: async () => 'allowed' as const,
    stop: () => {}
  }
  return new ComputerController(hooks as any)
}

async function idOf(c: InstanceType<typeof ComputerController>, name: string): Promise<number> {
  const r = text(await c.call('computer_find', { query: name }, 'r1'))
  const m = /\[(\d+)\]/.exec(r.split('\n').find((l) => /\[\d+\]/.test(l) && l.includes(`"${name}"`)) ?? '')
  if (!m) throw new Error(`no ${name} in ${r}`)
  return Number(m[1])
}

/** One action, timed from the call to the report the agent reads. */
async function timeAction(o: FakeOptions, act: (c: InstanceType<typeof ComputerController>) => Promise<{ content: any[] }>, n = 6) {
  const times: number[] = []
  let last = ''
  for (let i = 0; i < n; i++) {
    const c = controller(o)
    await c.call('computer_observe', {}, 'r1')
    const t0 = performance.now()
    last = text(await act(c))
    times.push(performance.now() - t0)
    c.end('r1')
    fake.dispose()
  }
  return { ms: Math.round(median(times)), report: last, actions: fake.actions }
}

describe(`computer actions (${LABEL})`, () => {
  it('measures a click that opens a dialog, a fill, typing, a dead control and a slow app', async () => {
    const save = (c: any) => idOf(c, 'Save').then((id) => c.call('computer_click', { id }, 'r1'))
    const rows: Record<string, unknown> = {}
    const open = await timeAction({ reactMs: 150 }, save)
    rows['click → dialog opens (app reacts in 150 ms)'] = { ms: open.ms, sawDialog: /Save As/.test(open.report) }
    const fill = await timeAction({ reactMs: 50 }, (c: any) => idOf(c, 'Search').then((id) => c.call('computer_set_value', { id, text: 'hello' }, 'r1')))
    rows['fill a field (app reacts in 50 ms)'] = { ms: fill.ms, sawValue: /hello/.test(fill.report) }
    const type = await timeAction({ reactMs: 50 }, (c: any) => c.call('computer_type', { text: 'Buy milk' }, 'r1'))
    rows['type into the editor (50 ms)'] = { ms: type.ms, sawText: /Buy milk/.test(type.report) }
    const dead = await timeAction({ reactMs: 150 }, (c: any) => idOf(c, 'Does nothing').then((id) => c.call('computer_click', { id }, 'r1')))
    rows['click on a control that does nothing'] = { ms: dead.ms, saidNoChange: /No visible change|did nothing|nothing changed/i.test(dead.report) }
    const slow = await timeAction({ reactMs: 900 }, save, 4)
    rows['click → dialog in a slow app (900 ms)'] = { ms: slow.ms, sawDialog: /Save As/.test(slow.report) }
    const deadClick = await timeAction({ reactMs: 150, deadClicks: true }, save, 3)
    rows['click a control that ignores mouse clicks'] = { ms: deadClick.ms, recovered: /Save As/.test(deadClick.report), actions: deadClick.actions.join(', ') }
    const lying = await timeAction({ reactMs: 50, lyingSetValue: true }, (c: any) => idOf(c, 'Search').then((id) => c.call('computer_set_value', { id, text: 'hello' }, 'r1')), 3)
    rows['fill a field that ignores the value'] = { ms: lying.ms, noticed: /didn.t take|did not take|still (shows|empty|has)/i.test(lying.report), fixed: lying.actions.some((x) => x.startsWith('type hello')), report: lying.report.split('\n').slice(0, 3).join(' | ') }
    results.computer = rows
    expect(open.ms).toBeGreaterThan(0)
  })
})

// ── the agent loop, with a model that answers instantly ──

function sse(chunks: unknown[]): Response {
  const body = chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('') + 'data: [DONE]\n\n'
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } })
}
const delta = (d: Record<string, unknown>, finish: string | null = null) => ({ choices: [{ index: 0, delta: d, finish_reason: finish }] })
const call = (id: string, name: string, args: unknown) => sse([delta({ tool_calls: [{ index: 0, id, type: 'function', function: { name, arguments: JSON.stringify(args) } }] }, 'tool_calls')])
const say = (t: string) => sse([delta({ content: t }, 'stop')])
const jsonReply = (v: unknown) => new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(v) } }], usage: { prompt_tokens: 10, completion_tokens: 10 } }), { status: 200 })

type Script = (body: any, n: number) => Response

async function runScripted(script: Script, opts: { maxSteps?: number; cwd: string; prompt: string }) {
  const bodies: any[] = []
  let n = 0
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : null
      bodies.push({ url, body })
      return script(body, n++)
    })
  )
  const events: AgentEvent[] = []
  const t0 = performance.now()
  const outcome = await runEngine({
    runId: 'r1',
    model: 'deepseek-flash',
    thinking: 'off',
    cwd: opts.cwd,
    autonomy: 'full',
    approvals: false,
    system: 'You are Worky.',
    messages: [{ role: 'user', content: opts.prompt }],
    toolkit: null,
    connectors: [],
    maxSteps: opts.maxSteps ?? 400,
    factCheck: false,
    signal: new AbortController().signal,
    send: (e: any) => events.push({ ...e, at: performance.now() }),
    approve: async () => ({ behavior: 'allow' as const, updatedInput: {} })
  } as any)
  vi.unstubAllGlobals()
  return { ms: performance.now() - t0, bodies, events, outcome }
}

describe(`agent loop (${LABEL})`, () => {
  const dir = mkdtempSync(join(tmpdir(), 'worky-perf-'))
  mkdirSync(join(dir, 'data'), { recursive: true })
  const filler = 'Lorem ipsum dolor sit amet, consectetur adipiscing elit. '.repeat(420)
  for (let i = 0; i < 160; i++) writeFileSync(join(dir, 'data', `part${i}.txt`), `${filler.slice(0, 11000)}\nPart ${i}: the total for region ${i} is ${1000 + i}.\n${filler.slice(0, 11000)}`)
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  it('measures what the loop adds per step', async () => {
    const steps = 30
    const r = await runScripted((body, n) => (body?.stream === false || !body?.stream ? jsonReply({ ok: true }) : n < steps ? call(`c${n}`, 'Read', { file_path: join(dir, 'data', `part${n}.txt`) }) : say('Done.')), {
      cwd: dir,
      prompt: 'Read the parts.'
    })
    const chatCalls = r.bodies.filter((b) => b.body?.stream).length
    results.loopOverhead = { steps, totalMs: Math.round(r.ms), perStepMs: +(r.ms / chatCalls).toFixed(1) }
  })

  it('measures what is still in view on a 150-step task', async () => {
    const steps = 150
    const plan = { todos: [{ content: 'Collect every region total from data/', status: 'in_progress' }, { content: 'Write the summary table', status: 'pending' }] }
    const r = await runScripted(
      (body, n) => {
        if (!body?.stream) return jsonReply({ summary: 'Read parts 0 to N of data/. Region totals so far are in the notes.', ok: true, done: true })
        if (n === 0) return call('plan', 'TodoWrite', plan)
        if (n === 1) return call('note', 'TaskNote', { note: 'Region 3 total is 1003 (from part3.txt)' })
        if (n < steps) return call(`c${n}`, 'Read', { file_path: join(dir, 'data', `part${n}.txt`) })
        return say('All region totals collected.')
      },
      { cwd: dir, prompt: 'GOAL-7f3: add up the region totals in data/ and write a summary table.' }
    )
    const chat = r.bodies.filter((b) => b.body?.stream)
    const last = JSON.stringify(chat[chat.length - 1].body.messages)
    const sizes = chat.map((b) => JSON.stringify(b.body.messages).length)
    results.longTask = {
      steps,
      totalMs: Math.round(r.ms),
      lastRequestKChars: Math.round(sizes[sizes.length - 1] / 1000),
      largestRequestKChars: Math.round(Math.max(...sizes) / 1000),
      goalInView: last.includes('GOAL-7f3'),
      planInView: last.includes('Write the summary table'),
      earlyFactInView: last.includes('region 3 is 1003'),
      notedFactInView: last.includes('Region 3 total is 1003'),
      part140InView: last.includes('region 140 is 1140'),
      // Since 0.9.5: older steps fold into a task state shown with the newest message.
      folds: r.events.filter((e: any) => e.type === 'log' && /^Folded/.test(e.line)).length,
      stateInView: last.includes('<task-state>'),
      currentPlanStatusInView: /\[>\] Collect every region total/.test(last)
    }
  })

  it('checks whether the loop stops with the plan unfinished', async () => {
    const plan = (s: string[]) => ({ todos: [{ content: 'Rename the photos', status: s[0] }, { content: 'Make the index page', status: s[1] }] })
    let answered = 0
    const r = await runScripted(
      (body, n) => {
        if (!body?.stream) return jsonReply({ ok: true, done: false, missing: ['Make the index page'] })
        if (n === 0) return call('p1', 'TodoWrite', plan(['in_progress', 'pending']))
        if (answered === 0 && n === 1) {
          answered++
          return say('I renamed the photos.')
        }
        if (n <= 3) return call(`p${n}`, 'TodoWrite', plan(['completed', n === 3 ? 'completed' : 'in_progress']))
        return say('Renamed the photos and made the index page.')
      },
      { cwd: dir, prompt: 'Rename the photos and make an index page.' }
    )
    const texts = r.events.filter((e) => e.type === 'text').map((e: any) => e.delta).join('')
    results.unfinished = { finishedThePlan: /index page/.test(texts.split('I renamed the photos.').pop() ?? '') && texts.includes('made the index page'), modelCalls: r.bodies.length }
  })

  it('measures when the first action starts while the model is still writing', async () => {
    // A model that starts answering after 400 ms and writes each of three actions over 300 ms
    // (about what DeepSeek Flash takes for a short tool call), then answers.
    const paced = (pieces: Array<[number, unknown]>) => {
      const enc = new TextEncoder()
      return new Response(
        new ReadableStream<Uint8Array>({
          async start(ctrl) {
            for (const [wait, chunk] of pieces) {
              await new Promise((r) => setTimeout(r, wait))
              ctrl.enqueue(enc.encode(`data: ${JSON.stringify(chunk)}\n\n`))
            }
            ctrl.enqueue(enc.encode('data: [DONE]\n\n'))
            ctrl.close()
          }
        }),
        { status: 200, headers: { 'content-type': 'text/event-stream' } }
      )
    }
    const files = [0, 1, 2].map((k) => join(dir, 'data', `part${k}.txt`))
    const actions = (): Array<[number, unknown]> =>
      files.flatMap((f, k): Array<[number, unknown]> => {
        const args = JSON.stringify({ command: `sleep 0.2 && head -c 20 ${JSON.stringify(f)}` })
        return [
          [k === 0 ? 400 : 150, delta({ tool_calls: [{ index: k, id: `s${k}`, type: 'function', function: { name: 'Bash', arguments: args.slice(0, 10) } }] })],
          [150, delta({ tool_calls: [{ index: k, function: { arguments: args.slice(10) } }] }, k === 2 ? 'tool_calls' : null)]
        ]
      })
    let t0 = 0
    const r = await runScripted(
      (body, n) => {
        if (!body?.stream) return jsonReply({ ok: true, done: true })
        if (n === 0) {
          t0 = performance.now()
          return paced(actions())
        }
        return say('Done.')
      },
      { cwd: dir, prompt: 'Run the three checks.' }
    )
    const starts: number[] = []
    const ends: number[] = []
    for (const e of r.events as any[]) if (e.type === 'tool' && e.at) (e.status === 'running' ? starts : ends).push(e.at - t0)
    results.streamedActions = {
      replyWritingMs: 400 + 300 * 3 - 150,
      firstActionStartsMs: Math.round(starts[0]),
      allActionsDoneMs: Math.round(Math.max(...ends)),
      actionsRun: ends.length
    }
  })

  afterAll(() => {
    const out = join(process.cwd(), 'tests', 'perf', `results-${LABEL}.json`)
    writeFileSync(out, JSON.stringify(results, null, 2))
    console.log(`\n── ${LABEL} ──\n${JSON.stringify(results, null, 2)}`)
  })
})

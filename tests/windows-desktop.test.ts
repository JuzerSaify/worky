/**
 * Computer use on a real Windows desktop: the helper that reads the screen and types, against
 * Notepad and File Explorer. Runs only on Windows (the "Windows desktop" CI job); everywhere else
 * it is skipped. It prints how long each read took, for the current helper and the old one.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { execFileSync, spawn } from 'node:child_process'
import { createDriver, type InputDriver, type UiElement } from '../src/main/computer/driver'

const onWindows = process.platform === 'win32'
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

async function until<T>(what: string, fn: () => Promise<T | null | undefined | false>, ms = 15_000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const v = await fn().catch(() => null)
    if (v) return v
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`)
    await sleep(250)
  }
}

async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  const t0 = performance.now()
  const out = await fn()
  console.log(`${label}: ${Math.round(performance.now() - t0)} ms`)
  return out
}

const kill = (image: string) => {
  try {
    execFileSync('taskkill', ['/F', '/IM', image], { stdio: 'ignore' })
  } catch {
    /* not running */
  }
}

describe.runIf(onWindows)('computer use on a real Windows desktop', () => {
  let d: InputDriver
  const show = (els: UiElement[] | null) => (els ?? []).slice(0, 40).map((e) => `${e.role} "${e.name}"${e.value ? ` = "${e.value.slice(0, 30)}"` : ''} @${e.x},${e.y} ${e.width}x${e.height}`)

  beforeAll(async () => {
    kill('notepad.exe')
    d = createDriver()
    expect(await timed('helper start', () => d.check())).toBeNull()
  }, 120_000)

  afterAll(() => {
    d?.dispose()
    kill('notepad.exe')
  })

  it('compiles the current helper, not the fallback', () => {
    expect((d as unknown as { mode: string }).mode).toBe('fast')
  })

  it('lists windows, brings Notepad to the front and reads it', async () => {
    spawn('notepad.exe', [], { detached: true, stdio: 'ignore' }).unref()
    const wins = await until('Notepad in the window list', async () => {
      const w = await d.windows()
      return w.some((x) => /notepad/i.test(x.app)) && w
    })
    console.log('windows:', JSON.stringify(wins))
    const title = await timed('focus', () => d.focus('Notepad'))
    expect(title).toMatch(/notepad/i)
    const front = await until('Notepad in front', async () => (await d.windows()).find((w) => w.active && /notepad/i.test(w.app)))
    expect(front.title).toMatch(/notepad/i)
    const els = await timed('read Notepad', () => d.elements())
    console.log(show(els).join('\n'))
    expect(els?.some((e) => /^(Edit|Document)$/.test(e.role))).toBe(true)
    // Scroll bar arrows are left out: they're noise to the agent.
    expect(els?.some((e) => /by small amount/i.test(e.name))).toBe(false)
    const again = await timed('read Notepad (again)', () => d.elements())
    expect(again?.length).toBe(els?.length)
    // Places are physical pixels on the screen.
    const field = els!.find((e) => /^(Edit|Document)$/.test(e.role))!
    expect(field.width).toBeGreaterThan(50)
    expect(field.height).toBeGreaterThan(20)
  }, 60_000)

  it('types into Notepad and reads the text back', async () => {
    await d.type('Hello from Worky 0.9.7')
    const els = await until('the typed text', async () => {
      const e = await d.elements()
      return e?.some((x) => (x.value ?? '').includes('Hello from Worky')) && e
    })
    expect(els.find((x) => (x.value ?? '').includes('Hello from Worky'))).toBeTruthy()
  }, 30_000)

  it('sees the items of a menu once it opens', async () => {
    await d.keys(['alt', 'f'], 1)
    const els = await until('menu items', async () => {
      const e = await d.elements()
      return e?.some((x) => x.role === 'MenuItem' && /save|open|new/i.test(x.name)) && e
    }, 8_000)
    console.log('menu:', show(els.filter((e) => e.role === 'MenuItem')).join(' | '))
    expect(els.filter((x) => x.role === 'MenuItem').length).toBeGreaterThan(3)
    // Each item once, though Windows shows an open menu both as a popup and under its menu bar item.
    expect(els.filter((x) => x.role === 'MenuItem' && x.name === 'Save')).toHaveLength(1)
    await d.keys(['esc'], 2)
  }, 30_000)

  it('clicks where a control is: the File menu opens', async () => {
    const els = await d.elements()
    const file = els!.find((e) => e.role === 'MenuItem' && e.name === 'File')!
    await d.click(file.x + file.width / 2, file.y + file.height / 2, 'left', 1, [])
    const after = await until('the menu, opened by a click', async () => {
      const e = await d.elements()
      return e?.some((x) => x.role === 'MenuItem' && /^save$/i.test(x.name)) && e
    }, 8_000)
    expect(after.some((x) => x.role === 'MenuItem' && /^exit$/i.test(x.name))).toBe(true)
    await d.keys(['esc'], 2)
  }, 30_000)

  it('reads a busy window quickly: File Explorer', async () => {
    spawn('explorer.exe', ['C:\\Windows'], { detached: true, stdio: 'ignore' }).unref()
    const ex = await until('Explorer open', async () => (await d.windows()).find((w) => /explorer/i.test(w.app) && /windows/i.test(w.title)), 20_000)
    await timed('windows', () => d.windows())
    expect(await d.focus(ex.title)).toBeTruthy()
    await until('Explorer in front', async () => (await d.windows()).find((w) => w.active && /explorer/i.test(w.app)), 10_000)
    await sleep(1_500)
    const first = await timed('read Explorer (first)', () => d.elements())
    const again = await timed('read Explorer (again)', () => d.elements())
    console.log(`Explorer: ${first?.length} then ${again?.length} elements`)
    console.log(show(again).filter((l) => l.startsWith('ListItem')).slice(0, 10).join(' | '))
    // The folder's own items, as a list (the ones scrolled out of view are left out).
    const items = again!.filter((e) => e.role === 'ListItem' && e.name.trim())
    console.log(`Explorer list items: ${items.length}; roles: ${[...new Set(again!.map((e) => e.role))].join(', ')}`)
    expect(items.length).toBeGreaterThan(5)
    await d.keys(['alt', 'f4'], 1)
  }, 60_000)
})

describe.runIf(onWindows)('the old helper, for comparison', () => {
  let d: InputDriver
  beforeAll(async () => {
    process.env.WORKY_WIN_HELPER = 'legacy'
    d = createDriver()
    expect(await d.check()).toBeNull()
    delete process.env.WORKY_WIN_HELPER
  }, 120_000)
  afterAll(() => {
    d?.dispose()
    kill('notepad.exe')
  })

  it('reads the same windows, slower', async () => {
    expect((d as unknown as { mode: string }).mode).toBe('legacy')
    spawn('explorer.exe', ['C:\\Windows'], { detached: true, stdio: 'ignore' }).unref()
    await until('Explorer in front', async () => (await d.windows()).find((w) => w.active && /explorer/i.test(w.app)), 20_000)
    await sleep(1_500)
    await timed('old helper: windows', () => d.windows())
    const els = await timed('old helper: read Explorer', () => d.elements())
    console.log(`old helper, Explorer: ${els?.length} elements`)
    await d.keys(['alt', 'f4'], 1)
  }, 60_000)
})

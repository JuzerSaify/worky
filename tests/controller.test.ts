/**
 * Live computer use on a pretend desktop (tests/perf/fake-desktop.ts): each step is checked and
 * recovered (b), and the person stays in charge (d): their mouse pauses Worky, Esc twice stops it,
 * a send or delete pauses on screen first, and the agent hears what changed between its steps.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import { DEFAULT_SETTINGS } from '@shared/types'
import { FakeDesktop, type FakeOptions } from './perf/fake-desktop'

const shortcuts = new Map<string, () => void>()
/** The brightness of every captured picture: change it to make the screen look different. */
let shade = 0
vi.mock('electron', () => {
  const img = {
    isEmpty: () => false,
    getSize: () => ({ width: 480, height: 270 }),
    resize: () => ({ toBitmap: () => new Uint8Array(64 * 36 * 4).fill(shade) }),
    toJPEG: () => Buffer.from('jpeg'),
    toPNG: () => Buffer.from('png')
  }
  const display = { id: 1, bounds: { x: 0, y: 0, width: 1920, height: 1080 }, size: { width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1040 }, scaleFactor: 1 }
  return {
    desktopCapturer: { getSources: async () => [{ display_id: '1', thumbnail: img }] },
    globalShortcut: {
      register: (acc: string, fn: () => void) => (shortcuts.set(acc, fn), true),
      unregister: (acc: string) => void shortcuts.delete(acc),
      isRegistered: (acc: string) => shortcuts.has(acc)
    },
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

/** The on-screen overlay, recorded: what it said, and how the person answers a pause. */
const overlay = { supported: false, said: [] as string[], asked: [] as any[], answer: 'go' as 'go' | 'stop', notes: [] as any[], cleared: 0 }
vi.mock('../src/main/computer/overlay', () => ({
  ComputerOverlay: function () {
    return new Proxy(
      {},
      {
        get: (_t, p) => {
          if (p === 'supported') return overlay.supported
          if (p === 'hideForCapture') return (fn: () => unknown) => fn()
          if (p === 'say') return (t: string) => (overlay.said.push(t), Promise.resolve(true))
          if (p === 'confirm') return (o: unknown) => (overlay.asked.push(o), Promise.resolve(overlay.answer))
          if (p === 'note') return (r: unknown, label: string, style: string) => (overlay.notes.push({ r, label, style }), Promise.resolve(true))
          if (p === 'clearNotes') return () => (overlay.cleared++, Promise.resolve(true))
          return () => Promise.resolve(true)
        }
      }
    )
  }
}))
let fake: FakeDesktop
vi.mock('../src/main/computer/driver', async (orig) => ({ ...(await orig<object>()), createDriver: () => fake }))
vi.mock('../src/main/settings', () => ({ getSettings: () => DEFAULT_SETTINGS }))

const { ComputerController } = await import('../src/main/computer/controller')
type Controller = InstanceType<typeof ComputerController>
const text = (r: { content: Array<{ type: string; text?: string }> }) => r.content.map((c) => c.text ?? '').join('\n')

let live: Controller | null = null
let stops: string[] = []
function controller(o: FakeOptions = {}, extra: Record<string, unknown> = {}) {
  fake = new FakeDesktop({ reactMs: 40, readMs: 5, ...o })
  stops = []
  live = new ComputerController({
    window: () => null,
    enabled: () => true,
    stepAside: () => false,
    confirmRisky: () => true,
    label: () => 'Worky',
    threadFor: () => 't1',
    confirm: async () => 'allowed' as const,
    stop: (runId: string) => stops.push(runId),
    mouseSpeed: () => 'instant',
    ...extra
  } as any)
  return live
}

async function idOf(c: Controller, name: string): Promise<number> {
  const r = text(await c.call('computer_find', { query: name }, 'r1'))
  const m = /\[(\d+)\]/.exec(r.split('\n').find((l) => /\[\d+\]/.test(l) && l.includes(`"${name}"`)) ?? '')
  if (!m) throw new Error(`no ${name} in ${r}`)
  return Number(m[1])
}

afterEach(() => {
  live?.end('r1')
  live = null
  fake?.dispose()
  overlay.supported = false
  overlay.said = []
  overlay.asked = []
  overlay.answer = 'go'
  overlay.notes = []
  overlay.cleared = 0
  shade = 0
})

describe('each step is checked, and recovered when it didn’t work (b)', () => {
  it('reports what a click changed as soon as the app has settled', async () => {
    const c = controller()
    const t0 = Date.now()
    const r = text(await c.call('computer_click', { id: await idOf(c, 'Save') }, 'r1'))
    expect(r).toMatch(/Clicked button "Save"/)
    expect(r).toMatch(/Save As/)
    expect(Date.now() - t0).toBeLessThan(1_000)
  })

  it('clicks a control by the name it shows, with no find step first', async () => {
    const c = controller()
    const r = text(await c.call('computer_click', { name: 'save' }, 'r1'))
    expect(fake.actions).toEqual(['click Save'])
    expect(r).toMatch(/Found button "Save" as \[\d+\]/)
    expect(r).toMatch(/Clicked button "Save"/)
  })

  it('fills a field named by part of its name', async () => {
    const c = controller()
    const r = text(await c.call('computer_set_value', { name: 'Searc', text: 'cats' }, 'r1'))
    expect(r).toMatch(/Filled field "Search" with "cats"/)
    expect(r).not.toMatch(/No control named/)
  })

  it('says when no control has the name, and clicks nothing', async () => {
    const c = controller()
    const miss = await c.call('computer_click', { name: 'Print' }, 'r1')
    expect(miss.isError).toBe(true)
    expect(text(miss)).toMatch(/No control named "Print"/)
    expect(fake.actions).toEqual([])
  })

  it('presses a control through accessibility when the mouse click did nothing', async () => {
    const c = controller({ deadClicks: true })
    const r = text(await c.call('computer_click', { id: await idOf(c, 'Save') }, 'r1'))
    expect(fake.actions).toEqual(['click Save', 'press Save'])
    expect(r).toMatch(/pressed it through accessibility instead, and that worked/)
    expect(r).toMatch(/Save As/)
  })

  it('says plainly when neither the click nor the press did anything', async () => {
    const c = controller()
    const r = text(await c.call('computer_click', { id: await idOf(c, 'Does nothing') }, 'r1'))
    expect(r).toMatch(/that did nothing either/)
    expect(r).toMatch(/No visible change/)
  })

  it('types the text in when setting a field directly didn’t take, and checks it', async () => {
    const c = controller({ lyingSetValue: true })
    const r = text(await c.call('computer_set_value', { id: await idOf(c, 'Search'), text: 'hello' }, 'r1'))
    expect(fake.actions[0]).toBe('setValue Search=hello')
    expect(fake.actions).toContain('type hello')
    expect(r).toMatch(/didn’t take, so Worky clicked it and typed the text instead/)
    expect(r).toMatch(/Checked: the field holds the text/)
  })

  it('confirms a direct fill that worked', async () => {
    const c = controller()
    const r = text(await c.call('computer_set_value', { id: await idOf(c, 'Search'), text: 'hello' }, 'r1'))
    expect(fake.actions).toEqual(['setValue Search=hello'])
    expect(r).toMatch(/Checked: the field holds the text/)
  })

  it('finds a control again when its id went stale', async () => {
    const c = controller()
    const id = await idOf(c, 'Does nothing')
    const button = fake.els.find((e) => e.key === 'nothing')!
    fake.els = fake.els.filter((e) => e !== button)
    await c.call('computer_observe', {}, 'r1')
    fake.els.push(button)
    const r = text(await c.call('computer_click', { id }, 'r1'))
    expect(r).toMatch(/The screen had changed: button "Does nothing" is now \[\d+\]/)
    expect(fake.actions[0]).toBe('click Does nothing')
  })

  it('says a control is gone rather than clicking something else', async () => {
    const c = controller()
    const id = await idOf(c, 'Does nothing')
    fake.els = fake.els.filter((e) => e.key !== 'nothing')
    await c.call('computer_observe', {}, 'r1')
    const r = await c.call('computer_click', { id }, 'r1')
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/No element \[\d+\] \(button "Does nothing"\) on screen now/)
    expect(fake.actions).toEqual([])
  })

  it('every look comes with a sharp picture of the screen as well as its controls', async () => {
    const c = controller()
    const look = await c.call('computer_observe', {}, 'r1')
    expect(look.content.find((p) => p.type === 'image')).toMatchObject({ detail: 'original' })
    expect(text(look)).toMatch(/\[\d+\] button "Save"/i)
    expect(text(look)).toMatch(/A picture of the screen is attached, 480×270 pixels/)
    // The older name gives the same look.
    expect(text(await c.call('computer_look', {}, 'r1'))).toMatch(/A picture of the screen is attached/)
  })

  it('takes no picture when the model can’t see one', async () => {
    const c = controller()
    const look = await c.call('computer_observe', { picture: false }, 'r1')
    expect(look.content.some((p) => p.type === 'image')).toBe(false)
    expect(text(look)).toMatch(/\[\d+\] button "Save"/i)
    expect(text(look)).not.toMatch(/picture of the screen is attached/)
  })
})

describe('the person stays in charge (d)', () => {
  it('pauses while the person uses the mouse, and doesn’t act blind afterwards', async () => {
    const c = controller()
    await c.call('computer_click', { id: await idOf(c, 'Search') }, 'r1')
    const before = fake.actions.length
    fake.cursor = { x: 1200, y: 800 } // the person grabs the mouse
    const r = text(await c.call('computer_type', { text: 'Buy milk' }, 'r1'))
    expect(r).toMatch(/Worky paused for \d+ s because the user was using the mouse or keyboard, and did not do this step/)
    expect(fake.actions.length).toBe(before)
    // Once they're done, the next step goes ahead from where they left the cursor.
    const next = text(await c.call('computer_type', { text: 'Buy milk' }, 'r1'))
    expect(next).toMatch(/Typed "Buy milk"/)
  }, 10_000)

  it('stops on Esc pressed twice, and a single Esc only warns', async () => {
    const c = controller()
    await c.call('computer_observe', {}, 'r1')
    const esc = shortcuts.get('Escape')
    expect(esc).toBeTypeOf('function')
    esc!()
    expect(overlay.said).toContain('Press Esc again to stop')
    expect(stops).toEqual([])
    esc!()
    expect(stops).toEqual(['r1'])
    expect(shortcuts.has('Escape')).toBe(false)
    const after = text(await c.call('computer_click', { id: 1 }, 'r1'))
    expect(after).toMatch(/took back control/)
  })

  it('hands Esc to the app when the agent presses it', async () => {
    const c = controller()
    await c.call('computer_observe', {}, 'r1')
    await c.call('computer_key', { keys: 'escape' }, 'r1')
    expect(fake.actions).toContain('keys esc')
    expect(shortcuts.has('Escape')).toBe(true)
    expect(stops).toEqual([])
  })

  it('pauses on screen before a delete, and doesn’t click when the person says stop', async () => {
    overlay.supported = true
    overlay.answer = 'stop'
    const c = controller()
    fake.els.push({ key: 'del', role: 'Button', name: 'Delete', x: 420, y: 20, width: 60, height: 24, enabled: true })
    const r = await c.call('computer_click', { id: await idOf(c, 'Delete') }, 'r1')
    expect(overlay.asked).toHaveLength(1)
    expect(overlay.asked[0]).toMatchObject({ kind: 'irreversible', ms: 4_000 })
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/The user stopped this step \(Delete\)/)
    expect(fake.actions).toEqual([])
  })

  it('goes ahead with the delete after the pause when the person lets it', async () => {
    overlay.supported = true
    overlay.answer = 'go'
    const c = controller()
    fake.els.push({ key: 'del', role: 'Button', name: 'Delete', x: 420, y: 20, width: 60, height: 24, enabled: true })
    await c.call('computer_click', { id: await idOf(c, 'Delete') }, 'r1')
    expect(fake.actions).toContain('click Delete')
  })

  it('waits for an explicit yes before paying', async () => {
    overlay.supported = true
    overlay.answer = 'stop'
    const c = controller()
    fake.els.push({ key: 'pay', role: 'Button', name: 'Place order', x: 420, y: 20, width: 80, height: 24, enabled: true })
    await c.call('computer_click', { id: await idOf(c, 'Place order') }, 'r1')
    expect(overlay.asked[0]).toMatchObject({ kind: 'pay', ms: 0 })
    expect(fake.actions).toEqual([])
  })

  it('pauses before Enter sends a message', async () => {
    overlay.supported = true
    overlay.answer = 'stop'
    const c = controller()
    fake.els = [{ key: 'msg', role: 'Edit', name: 'Type a message', value: '', x: 10, y: 600, width: 600, height: 30, enabled: true, focused: true }, ...fake.els.filter((e) => e.key !== 'editor')]
    await c.call('computer_observe', {}, 'r1')
    const r = await c.call('computer_type', { text: 'See you at 5', submit: true }, 'r1')
    expect(overlay.asked).toHaveLength(1)
    expect(fake.actions).toEqual(['type See you at 5'])
    expect(text(r)).toMatch(/did not press Enter/)
  })

  it('tells the agent what changed on screen while it was deciding', async () => {
    const c = controller()
    await c.call('computer_observe', {}, 'r1')
    fake.els.push({ key: 'toast', role: 'Text', name: 'Download complete', x: 10, y: 700, width: 200, height: 20, enabled: true })
    await new Promise((r) => setTimeout(r, 1_800))
    const r = text(await c.call('computer_find', { query: 'Save' }, 'r1'))
    expect(r).toMatch(/^While you were deciding, the screen changed:/)
    expect(r).toMatch(/Download complete/)
  }, 10_000)
})

describe('Live sessions (0.9.6)', () => {
  it('reads the screen when Live starts, and hands each request the screen as it is now', async () => {
    const c = controller()
    expect(await c.startLive('r1')).toBeNull()
    const first = await c.screenNow('r1')
    expect(first).toMatch(/The screen right now \(read just now: act on these ids directly/)
    expect(first).toMatch(/\[\d+\]/)
    expect(first).toContain('Save')
    // Only the session that's open gets the screen.
    expect(await c.screenNow('someone-else')).toBe('')
  })

  it('says what changed on screen since the last request', async () => {
    const c = controller()
    await c.startLive('r1')
    await c.screenNow('r1')
    await c.call('computer_click', { id: await idOf(c, 'Save') }, 'r1')
    const next = await c.screenNow('r1')
    expect(next).toContain('Save As')
  })

  it('points things out on screen with a circle, a box or an arrow, and clears them', async () => {
    overlay.supported = true
    const c = controller()
    await c.startLive('r1')
    const id = await idOf(c, 'Save')
    const r = text(await c.call('computer_point', { id, label: 'Save is here' }, 'r1'))
    expect(r).toMatch(/Marked button "Save" \[\d+\] with a circle and "Save is here"/)
    expect(overlay.notes).toEqual([{ r: expect.objectContaining({ width: expect.any(Number) }), label: 'Save is here', style: 'circle' }])
    await c.call('computer_point', { id, style: 'arrow' }, 'r1')
    expect(overlay.notes[1].style).toBe('arrow')
    // Pointing isn't an action: the marks stay until the next real one.
    const before = overlay.cleared
    await c.call('computer_point', { clear: true }, 'r1')
    expect(overlay.cleared).toBe(before + 1)
    await c.call('computer_click', { id }, 'r1')
    expect(overlay.cleared).toBe(before + 2)
  })

  it('says it can’t draw where the overlay isn’t available', async () => {
    const c = controller()
    await c.startLive('r1')
    const r = await c.call('computer_point', { id: await idOf(c, 'Save') }, 'r1')
    expect(text(r)).toMatch(/can't draw on this screen/)
    expect(overlay.notes).toEqual([])
  })

  it('waits while the person is typing in the Live bar before its next click', async () => {
    let typing = true
    const c = controller({}, { typing: () => typing })
    await c.startLive('r1')
    const id = await idOf(c, 'Save')
    setTimeout(() => (typing = false), 400)
    const t0 = Date.now()
    await c.call('computer_click', { id }, 'r1')
    expect(Date.now() - t0).toBeGreaterThanOrEqual(380)
    expect(fake.actions[0]).toBe('click Save')
  })

  it('gives Esc back to the person’s apps while Live waits, and takes it again for the next request', async () => {
    const c = controller()
    await c.startLive('r1')
    expect(shortcuts.has('Escape')).toBe(true)
    c.livePause('someone-else')
    expect(shortcuts.has('Escape')).toBe(true)
    c.livePause('r1')
    expect(shortcuts.has('Escape')).toBe(false)
    // No screen reads while it waits.
    const reads = fake.reads
    await new Promise((r) => setTimeout(r, 1_700))
    expect(fake.reads).toBe(reads)
    await c.screenNow('r1')
    expect(shortcuts.has('Escape')).toBe(true)
  })

  it('looks at the screen and clicks what it sees by its position in the picture', async () => {
    const c = controller()
    const look = await c.call('computer_look', {}, 'r1')
    expect(look.content.find((p) => p.type === 'image')).toMatchObject({ detail: 'original' })
    expect(text(look)).toMatch(/480×270 pixels/)
    // The picture is 480×270 of a 1920×1080 screen: (10, 8) is (40, 32), on Save.
    const r = text(await c.call('computer_click', { x: 10, y: 8, label: 'the Save button' }, 'r1'))
    expect(fake.actions).toEqual(['click Save'])
    expect(r).toMatch(/Clicked the Save button \(at 10, 8 in the picture\)/)
    expect(r).toMatch(/Save As/)
  })

  it('asks for a look before a click by position, and refuses a spot outside the picture', async () => {
    const c = controller()
    const blind = await c.call('computer_click', { x: 10, y: 8 }, 'r1')
    expect(blind.isError).toBe(true)
    expect(text(blind)).toMatch(/Look at the screen first/)
    await c.call('computer_look', {}, 'r1')
    const out = await c.call('computer_click', { x: 900, y: 8 }, 'r1')
    expect(out.isError).toBe(true)
    expect(text(out)).toMatch(/outside the picture, which is 480×270/)
    expect(fake.actions).toEqual([])
  })

  it('won’t click by position once the screen has changed since the picture', async () => {
    const c = controller()
    await c.call('computer_look', {}, 'r1')
    shade = 200
    const r = await c.call('computer_click', { x: 10, y: 8, label: 'Save' }, 'r1')
    expect(r.isError).toBe(true)
    expect(text(r)).toMatch(/screen has changed since your last look/)
    expect(fake.actions).toEqual([])
    // A fresh look makes it good again; after the click, the next one needs another look.
    await c.call('computer_look', {}, 'r1')
    await c.call('computer_click', { x: 10, y: 8, label: 'Save' }, 'r1')
    expect(fake.actions).toEqual(['click Save'])
    expect(text(await c.call('computer_click', { x: 10, y: 8 }, 'r1'))).toMatch(/Look at the screen first/)
  })

  it('pauses before a click by position that lands on Delete, whatever the label says', async () => {
    overlay.supported = true
    overlay.answer = 'stop'
    const c = controller()
    fake.els.push({ key: 'del', role: 'Button', name: 'Delete', x: 420, y: 20, width: 60, height: 24, enabled: true })
    await c.call('computer_look', {}, 'r1')
    const r = await c.call('computer_click', { x: 112, y: 8, label: 'that button' }, 'r1')
    expect(overlay.asked).toHaveLength(1)
    expect(r.isError).toBe(true)
    expect(fake.actions).toEqual([])
  })

  it('points out a spot it sees in the picture', async () => {
    overlay.supported = true
    const c = controller()
    await c.startLive('r1')
    await c.call('computer_look', {}, 'r1')
    const r = text(await c.call('computer_point', { x: 10, y: 8, label: 'Here', style: 'box' }, 'r1'))
    expect(r).toMatch(/Marked the spot at 10, 8 in the picture with a box and "Here"/)
    expect(overlay.notes[0]).toMatchObject({ r: { x: 10, y: 10 }, label: 'Here', style: 'box' })
  })

  it('reads and finds without waiting for the person to finish typing', async () => {
    const c = controller({}, { typing: () => true })
    await c.startLive('r1')
    const t0 = Date.now()
    await c.call('computer_find', { query: 'Save' }, 'r1')
    expect(Date.now() - t0).toBeLessThan(300)
  })
})

import type { Button, InputDriver, UiElement, WindowInfo } from '../../src/main/computer/driver'

/**
 * A pretend desktop for timing and behaviour tests: one Notepad-like window with a text area, a
 * Save button and a field. Apps react after a delay, like real ones, and reading the accessibility
 * tree costs time, like UI Automation does. Nothing here touches the real screen.
 */
export interface FakeOptions {
  /** How long the app takes to react to an action, in ms. */
  reactMs?: number
  /** How long one accessibility read takes, in ms. */
  readMs?: number
  /** Clicks at coordinates do nothing (a control that only responds to accessibility "invoke"). */
  deadClicks?: boolean
  /** setValue reports success but the field keeps its old value. */
  lyingSetValue?: boolean
}

interface El extends UiElement {
  key: string
}

export class FakeDesktop implements InputDriver {
  windows_: WindowInfo[] = [{ title: 'notes.txt - Notepad', app: 'notepad', active: true }]
  els: El[] = [
    { key: 'editor', role: 'Document', name: 'Text editor', value: '', x: 10, y: 60, width: 900, height: 600, enabled: true, focused: true },
    { key: 'save', role: 'Button', name: 'Save', x: 10, y: 20, width: 60, height: 24, enabled: true },
    { key: 'search', role: 'Edit', name: 'Search', value: '', x: 100, y: 20, width: 200, height: 24, enabled: true },
    { key: 'nothing', role: 'Button', name: 'Does nothing', x: 320, y: 20, width: 90, height: 24, enabled: true }
  ]
  reads = 0
  actions: string[] = []
  /** Where the mouse is: Worky's clicks move it; a test can move it to play the person. */
  cursor = { x: 5, y: 5 }
  private timers: NodeJS.Timeout[] = []

  constructor(public o: FakeOptions = {}) {}

  private later(fn: () => void) {
    this.timers.push(setTimeout(fn, this.o.reactMs ?? 150))
  }

  private at(x: number, y: number): El | undefined {
    return this.els.find((e) => x >= e.x && x <= e.x + e.width && y >= e.y && y <= e.y + e.height)
  }

  private activate(key: string) {
    const el = this.els.find((e) => e.key === key)
    if (!el) return
    if (key === 'save') {
      this.later(() => {
        this.windows_ = [{ title: 'Save As', app: 'notepad', active: true }, { ...this.windows_[0], active: false }]
        this.els = [
          { key: 'filename', role: 'Edit', name: 'File name', value: '*.txt', x: 200, y: 400, width: 300, height: 24, enabled: true, focused: true },
          { key: 'ok', role: 'Button', name: 'Save', x: 520, y: 400, width: 60, height: 24, enabled: true },
          { key: 'cancel', role: 'Button', name: 'Cancel', x: 590, y: 400, width: 60, height: 24, enabled: true }
        ]
      })
    } else if (key === 'search' || key === 'editor' || key === 'filename') {
      this.later(() => this.els.forEach((e) => (e.focused = e.key === key)))
    }
  }

  async check() {
    return null
  }
  async move(x: number, y: number) {
    this.cursor = { x, y }
  }
  async click(x: number, y: number, _b: Button, count: number) {
    this.cursor = { x, y }
    const el = this.at(x, y)
    this.actions.push(`click ${el?.name ?? `${x},${y}`}${count > 1 ? ' x2' : ''}`)
    if (el && !this.o.deadClicks) this.activate(el.key)
  }
  async drag() {}
  async type(text: string) {
    this.actions.push(`type ${text}`)
    this.later(() => {
      const f = this.els.find((e) => e.focused)
      if (f) f.value = (f.value ?? '') + text
    })
  }
  async keys(keys: string[]) {
    this.actions.push(`keys ${keys.join('+')}`)
    if (keys.includes('a') && (keys.includes('ctrl') || keys.includes('meta'))) {
      const f = this.els.find((e) => e.focused)
      if (f) f.value = ''
    }
  }
  async scroll(x?: number, y?: number) {
    if (typeof x === 'number' && typeof y === 'number') this.cursor = { x, y }
  }
  async open(target: string) {
    this.actions.push(`open ${target}`)
  }
  async focus(title: string) {
    const w = this.windows_.find((w) => w.title.toLowerCase().includes(title.toLowerCase()))
    return w?.title ?? null
  }
  async windows() {
    return this.windows_.map((w) => ({ ...w }))
  }
  async elements() {
    this.reads++
    await new Promise((r) => setTimeout(r, this.o.readMs ?? 60))
    return this.els.map(({ key: _k, ...e }) => ({ ...e }))
  }
  async setValue(index: number, text: string) {
    const el = this.els[index]
    if (!el) return false
    this.actions.push(`setValue ${el.name}=${text}`)
    if (!this.o.lyingSetValue) this.later(() => (el.value = text))
    return true
  }
  async press(index: number) {
    const el = this.els[index]
    if (!el) return false
    this.actions.push(`press ${el.name}`)
    this.activate(el.key)
    return true
  }
  dispose() {
    this.timers.forEach(clearTimeout)
  }
}

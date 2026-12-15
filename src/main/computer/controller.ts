import { desktopCapturer, globalShortcut, screen, type BrowserWindow, type NativeImage } from 'electron'
import { DESKTOP_RISK, frameDifference, parseKeys, shotSize, toGrey } from '@shared/computer'
import { assignIds, diffScreens, elementLine, isUnresponsive, nextLook, findElements, normalRole, readScreen, renderScreen, screenHas, type ScreenElement, type ScreenState } from '@shared/screen'
import type { ComputerActivity, ComputerState } from '@shared/types'
import type { ToolResult } from '../browser/controller'
import { createDriver, sleep, type Button, type InputDriver, type WindowInfo } from './driver'
import { ComputerOverlay } from './overlay'

/** What the app supplies: settings, the approval card, the run's chat and agent. */
export interface ComputerHooks {
  window(): BrowserWindow | null
  enabled(): boolean
  stepAside(): boolean
  confirmRisky(): boolean
  label(runId: string): string
  threadFor(runId: string): string | undefined
  /** Ask the user in the chat; resolves when they answer. */
  confirm(runId: string, request: { title: string; detail: string; reason?: string }): Promise<'allowed' | 'denied' | 'expired'>
  /** The user took back control: stop this run. */
  stop(runId: string): void
}

export const STOP_HOTKEY = process.platform === 'darwin' ? 'Command+Shift+Escape' : 'Control+Alt+Escape'
export const STOP_HOTKEY_LABEL = process.platform === 'darwin' ? '⌘⇧Esc' : 'Ctrl+Alt+Esc'

/** Whether the app told us where this element is (some report every element at 0,0). */
function placed(e: ScreenElement): boolean {
  return !(e.x <= 0 && e.y <= 0)
}

export class ComputerController {
  private driver: InputDriver | null = null
  private ready: string | null | undefined = undefined
  private overlay = new ComputerOverlay(() => this.userStop())
  private lastGrey: Uint8Array | null = null
  /** The last look at the screen, its elements by id, and each id's index in the driver's list. */
  private screen: ScreenState | null = null
  private elements = new Map<number, ScreenElement & { id: number }>()
  private index = new Map<number, number>()
  private ids = { byKey: new Map<string, number>(), next: 1 }
  private active: string | null = null
  private minimized = false
  private consented = new Set<string>()
  /** One consent card per chat, even when an agent calls several tools at once. */
  private asking = new Map<string, Promise<boolean>>()
  private stopped = new Set<string>()
  private steps = 0

  constructor(private hooks: ComputerHooks) {}

  state(): ComputerState {
    return { active: Boolean(this.active), runId: this.active ?? undefined, agent: this.active ? this.hooks.label(this.active) : undefined, hotkey: STOP_HOTKEY_LABEL, steps: this.steps }
  }

  private send(channel: string, payload: unknown) {
    const w = this.hooks.window()
    if (w && !w.isDestroyed()) w.webContents.send(channel, payload)
  }

  private activity(runId: string, text: string, thumb?: string) {
    const a: ComputerActivity = { runId, agent: this.hooks.label(runId), text, at: Date.now(), thumb }
    this.send('computer:activity', a)
    void this.overlay.say(text)
  }

  private get input(): InputDriver {
    this.driver ??= createDriver()
    return this.driver
  }

  /** Whether computer use can work on this machine, and if not, why. */
  async status(): Promise<{ ok: boolean; reason?: string }> {
    if (this.ready === undefined) this.ready = await this.input.check()
    return this.ready ? { ok: false, reason: this.ready } : { ok: true }
  }

  // ───────────── capture ─────────────

  private display() {
    return screen.getPrimaryDisplay()
  }

  /** Capture the primary display, the overlay left out. */
  private async grab(width: number, height: number): Promise<NativeImage> {
    const d = this.display()
    const sources = await this.overlay.hideForCapture(() => desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width, height } }))
    const src = sources.find((s) => s.display_id === String(d.id)) ?? sources[0]
    if (!src || src.thumbnail.isEmpty()) {
      throw new Error(
        process.platform === 'darwin'
          ? 'Could not see the screen. Allow Worky in System Settings → Privacy & Security → Screen Recording, then restart Worky.'
          : 'Could not capture the screen.'
      )
    }
    return src.thumbnail
  }

  /** DIP → the driver's native coordinates. */
  private native(p: { x: number; y: number }): { x: number; y: number } {
    if (process.platform === 'win32') return screen.dipToScreenPoint(p)
    if (process.platform === 'linux') {
      const sf = screen.getDisplayNearestPoint(p).scaleFactor
      return { x: Math.round(p.x * sf), y: Math.round(p.y * sf) }
    }
    return p
  }

  private dip(p: { x: number; y: number }): { x: number; y: number } {
    if (process.platform === 'win32') return screen.screenToDipPoint(p)
    if (process.platform === 'linux') {
      const sf = this.display().scaleFactor
      return { x: Math.round(p.x / sf), y: Math.round(p.y / sf) }
    }
    return p
  }

  // ───────────── session ─────────────

  private async begin(runId: string): Promise<string | null> {
    if (!this.hooks.enabled()) return 'Computer use is turned off in Worky (Settings → Computer). Tell the user if the task needs it.'
    if (this.stopped.has(runId)) return 'The user took back control of their computer. Do not use the computer_* tools again in this run; tell them what is left to do.'
    if (this.active && this.active !== runId) return `Another agent (${this.hooks.label(this.active)}) is using the computer right now. Try again when it is done, or do the task another way.`
    const status = await this.status()
    if (!status.ok) return status.reason!
    const thread = this.hooks.threadFor(runId) ?? runId
    if (!this.consented.has(thread)) {
      let ask = this.asking.get(thread)
      if (!ask) {
        this.restore()
        ask = this.hooks
          .confirm(runId, {
            title: `Let ${this.hooks.label(runId)} use your computer`,
            detail: `It will read what's on your screen and use the mouse and keyboard until this task is done. Press ${STOP_HOTKEY_LABEL} or Stop at the top of the screen to take back control at any time.`
          })
          .then((answer) => answer === 'allowed')
          .finally(() => this.asking.delete(thread))
        this.asking.set(thread, ask)
      }
      if (!(await ask)) return 'The user did not allow computer use for this task. Do not try again; do what you can another way or tell them what they would need to do.'
      this.consented.add(thread)
      if (this.stopped.has(runId)) return 'The user took back control of their computer.'
    }
    if (this.active !== runId) {
      this.active = runId
      this.steps = 0
      this.overlay.show(this.hooks.label(runId), STOP_HOTKEY_LABEL)
      try {
        globalShortcut.register(STOP_HOTKEY, () => this.userStop())
      } catch {
        /* another app holds the shortcut; the Stop pill still works */
      }
      this.send('computer:state', this.state())
    }
    this.stepAside()
    return null
  }

  /** Worky moves out of the way so the agent sees and clicks the user's apps, not Worky. */
  private stepAside() {
    const w = this.hooks.window()
    if (!this.hooks.stepAside() || !w || w.isDestroyed() || w.isMinimized() || !w.isVisible()) return
    w.minimize()
    this.minimized = true
  }

  private restore() {
    const w = this.hooks.window()
    if (this.minimized && w && !w.isDestroyed()) {
      w.restore()
      w.focus()
    }
    this.minimized = false
  }

  private userStop() {
    const runId = this.active
    if (!runId) return
    this.stopped.add(runId)
    this.activity(runId, 'You took back control')
    this.end(runId)
    this.hooks.stop(runId)
  }

  /** The run finished (or was stopped): put everything back. */
  end(runId: string) {
    if (this.active !== runId) return
    this.active = null
    this.overlay.hide()
    globalShortcut.unregister(STOP_HOTKEY)
    this.restore()
    this.elements.clear()
    this.index.clear()
    this.screen = null
    this.lastGrey = null
    this.send('computer:state', this.state())
  }

  /** The user's own screenshot (Share screen in the composer): Worky steps out of the frame for it. */
  async captureForUser(): Promise<Buffer> {
    const d = this.display()
    const w = this.hooks.window()
    const hide = w && !w.isDestroyed() && w.isVisible() && !w.isMinimized()
    const canFade = process.platform !== 'linux'
    if (hide) {
      if (canFade) w.setOpacity(0)
      else w.minimize()
      await sleep(canFade ? 120 : 450)
    }
    try {
      const want = shotSize({ width: d.size.width * d.scaleFactor, height: d.size.height * d.scaleFactor }, 2560)
      const img = await this.grab(want.width, want.height)
      return img.toPNG()
    } finally {
      if (hide && !w.isDestroyed()) {
        if (canFade) w.setOpacity(1)
        else w.restore()
      }
    }
  }

  // ───────────── tools ─────────────

  private text(text: string, isError = false): ToolResult {
    return { content: [{ type: 'text', text }], isError }
  }

  /** Read the screen through the accessibility tree; ids stay stable across looks. */
  private async observe(): Promise<ScreenState> {
    const windows = await this.input.windows().catch(() => [] as WindowInfo[])
    let raw = await this.input.elements().catch(() => null)
    // A busy app can miss one accessibility read; one more try usually gets it.
    if (!raw) raw = await sleep(500).then(() => this.input.elements().catch(() => null))
    const elements = raw
      ? assignIds(
          raw.map((e) => {
            const tl = this.dip({ x: e.x, y: e.y })
            const br = this.dip({ x: e.x + e.width, y: e.y + e.height })
            return { ...e, x: tl.x, y: tl.y, width: Math.max(1, br.x - tl.x), height: Math.max(1, br.y - tl.y) }
          }),
          this.ids
        )
      : null
    this.index = new Map((elements ?? []).map((e, i) => [e.id, i]))
    this.elements = new Map((elements ?? []).map((e) => [e.id, e]))
    return { windows: windows.map((w) => ({ title: w.title, app: w.app, active: w.active })), active: windows.find((w) => w.active), elements, at: Date.now() }
  }

  /** A small picture for the user's Screen tab (never sent to the agent), and whether the screen moved. */
  private async glance(): Promise<{ thumb?: string; moved: number }> {
    try {
      const d = this.display()
      const want = shotSize(d.size, 480)
      const img = await this.grab(want.width, want.height)
      const size = img.getSize()
      const grey = toGrey(new Uint8Array(img.resize({ width: 64, height: Math.max(1, Math.round((64 * size.height) / size.width)) }).toBitmap()))
      const moved = frameDifference(this.lastGrey, grey)
      this.lastGrey = grey
      return { thumb: 'data:image/jpeg;base64,' + img.toJPEG(70).toString('base64'), moved }
    } catch {
      return { moved: 0 }
    }
  }

  /**
   * After an action: look again and say what changed. A slow app gets two more looks before
   * Worky calls it "no change", and a hung one gets several seconds to come back, so the agent
   * doesn't repeat an action that was only late.
   */
  private async report(runId: string, lead: string, settleMs = 450): Promise<ToolResult> {
    await sleep(settleMs)
    const before = this.screen
    let after: ScreenState
    let moved = 0
    let thumb: string | undefined
    let changes: string[]
    let waited = 0
    for (let attempt = 0; ; attempt++) {
      const [state, look] = await Promise.all([this.observe(), this.glance()])
      after = state
      moved = Math.max(moved, look.moved)
      thumb = look.thumb ?? thumb
      changes = diffScreens(before, after)
      const wait = nextLook(attempt, { hung: isUnresponsive(after), quiet: !changes.length && moved < 0.35 })
      if (wait === null) break
      waited += wait
      await sleep(wait)
    }
    this.screen = after
    this.activity(runId, lead, thumb)
    const lines = [lead + '.']
    if (isUnresponsive(after))
      lines.push(`"${after.active?.title}" is not responding (Worky waited ${Math.round(waited / 1000)} s). Wait a little and call computer_observe, rather than clicking again; if it stays hung, tell the user.`)
    if (changes.length) lines.push('What changed:', ...changes.map((c) => `- ${c}`))
    else if (moved >= 0.35) lines.push('The screen changed, but no control or text that Worky can read did (an animation, a picture or a custom-drawn area). Observe again if you need to check.')
    else lines.push(`No visible change on screen${waited ? `, even after waiting ${(waited / 1000).toFixed(1)} s more` : ''}. The action may not have worked; check before going on, and try another way rather than repeating it.`)
    const bigChange = !before || before.active?.title !== after.active?.title || (before.elements === null) !== (after.elements === null)
    if (bigChange) lines.push('', renderScreen(after, 80))
    return this.text(lines.join('\n'))
  }

  private element(args: any): (ScreenElement & { id: number }) | string {
    const id = Number(args?.id)
    if (!Number.isFinite(id)) return 'Give the id of an element from computer_observe or computer_find.'
    const el = this.elements.get(id)
    if (!el) return `No element [${id}] on screen now. It may have closed or changed: call computer_observe again.`
    return el
  }

  private center(el: ScreenElement): { x: number; y: number } {
    return { x: Math.round(el.x + el.width / 2), y: Math.round(el.y + el.height / 2) }
  }

  /** Move the live cursor there, then act (the user always sees where the agent is working). */
  private async point(p: { x: number; y: number }) {
    void this.overlay.move(p.x, p.y)
    await sleep(320)
  }

  /** Clicks on things that buy, send or delete pause for the user's OK. */
  private async risky(runId: string, label: string | undefined, what: string): Promise<string | null> {
    if (!label || !this.hooks.confirmRisky() || !DESKTOP_RISK.test(label)) return null
    this.restore()
    const answer = await this.hooks.confirm(runId, { title: 'Click something that can’t be undone', detail: `${what}: ${label}` })
    this.stepAside()
    if (answer === 'allowed') return null
    return `The user declined this step (${label}). Do not try another way to do it; tell them it is ready for them to finish.`
  }

  async call(name: string, args: any, runId: string): Promise<ToolResult> {
    try {
      const blocked = await this.begin(runId)
      if (blocked) return this.text(blocked, true)
      this.steps++
      args = args ?? {}
      switch (name) {
        case 'computer_observe': {
          if (!this.screen) await sleep(350) // Worky just stepped aside
          this.screen = await this.observe()
          const look = await this.glance()
          this.activity(runId, 'Read the screen', look.thumb)
          return this.text(renderScreen(this.screen))
        }
        case 'computer_find': {
          const q = String(args.query ?? '').trim()
          if (!q) return this.text('query is required', true)
          this.screen = await this.observe()
          if (!this.screen.elements) return this.text(renderScreen(this.screen), true)
          const hits = findElements(this.screen.elements, q)
          this.activity(runId, `Looked for “${q}”`)
          if (!hits.length) return this.text(`Nothing matching "${q}" in "${this.screen.active?.title ?? 'the active window'}". It may be in a menu, another tab or further down: try computer_observe, open the menu, or scroll.`)
          return this.text([`Matches for "${q}":`, ...hits.map((e) => `  ${elementLine(e)}`)].join('\n'))
        }
        case 'computer_read': {
          this.screen = await this.observe()
          this.activity(runId, 'Read the text on screen')
          if (!this.screen.elements) return this.text(renderScreen(this.screen), true)
          const text = readScreen(this.screen)
          return this.text(`Text in "${this.screen.active?.title ?? 'the active window'}":\n${text || '(no readable text)'}`)
        }
        case 'computer_wait': {
          const secs = Math.max(0.5, Math.min(20, Number(args.seconds) || (args.until ? 10 : 2)))
          const until = typeof args.until === 'string' ? args.until.trim() : ''
          if (until) {
            const end = Date.now() + secs * 1000
            const before = this.screen
            while (Date.now() < end) {
              await sleep(700)
              const now = await this.observe()
              if (screenHas(now, until)) {
                this.screen = before
                return await this.report(runId, `“${until}” is on screen`, 0)
              }
            }
            this.screen = before
            return this.text(`Waited ${secs}s; "${until}" did not appear. Observe the screen to see what is there instead.`)
          }
          await sleep(secs * 1000)
          return await this.report(runId, `Waited ${secs}s`, 0)
        }
        case 'computer_click': {
          const el = this.element(args)
          if (typeof el === 'string') return this.text(el, true)
          const label = `${normalRole(el.role)} "${el.name || el.value || ''}"`
          const no = await this.risky(runId, el.name, 'Click')
          if (no) return this.text(no, true)
          const button = (['left', 'right', 'middle'].includes(args.button) ? args.button : 'left') as Button
          const index = this.index.get(el.id)
          if (!placed(el)) {
            // The app doesn't say where its controls are: press it through accessibility instead.
            if (index === undefined || button !== 'left' || !(await this.input.press(index).catch(() => false))) {
              return this.text(`Could not click ${label}: this app does not report where it is. Try the keyboard (Tab to it, then Enter or Space).`, true)
            }
          } else {
            const c = this.center(el)
            await this.point(c)
            void this.overlay.click(c.x, c.y)
            const n = this.native(c)
            const mods = args.modifiers ? parseKeys(String(args.modifiers)) : []
            await this.input.click(n.x, n.y, button, args.double ? 2 : 1, mods)
          }
          return await this.report(runId, `${args.double ? 'Double-clicked' : button === 'right' ? 'Right-clicked' : 'Clicked'} ${label}`)
        }
        case 'computer_set_value': {
          const el = this.element(args)
          if (typeof el === 'string') return this.text(el, true)
          const text = String(args.text ?? '')
          const c = this.center(el)
          await this.point(c)
          const index = this.index.get(el.id)
          const direct = index !== undefined && (await this.input.setValue(index, text).catch(() => false))
          if (!direct && !placed(el)) return this.text(`Could not fill ${normalRole(el.role)} "${el.name}": this app does not let Worky set it or say where it is. Focus it with Tab, then use computer_type.`, true)
          if (!direct) {
            const n = this.native(c)
            void this.overlay.click(c.x, c.y)
            await this.input.click(n.x, n.y, 'left', 1, [])
            await sleep(120)
            await this.input.keys([process.platform === 'darwin' ? 'meta' : 'ctrl', 'a'], 1)
            if (text) await this.input.type(text)
            else await this.input.keys(['backspace'], 1)
          }
          if (args.submit) await this.input.keys(['enter'], 1)
          return await this.report(runId, `Filled ${normalRole(el.role)} "${el.name}" with ${text.length > 40 ? `${text.slice(0, 40)}…` : `"${text}"`}${args.submit ? ' and pressed Enter' : ''}`)
        }
        case 'computer_type': {
          const text = String(args.text ?? '')
          if (!text) return this.text('text is required', true)
          await this.input.type(text)
          if (args.submit) await this.input.keys(['enter'], 1)
          return await this.report(runId, `Typed ${text.length > 40 ? `${text.slice(0, 40)}…` : `"${text}"`}${args.submit ? ' and pressed Enter' : ''}`, 350)
        }
        case 'computer_key': {
          const keys = parseKeys(String(args.keys ?? ''))
          if (!keys.length) return this.text('keys is required, e.g. "ctrl+s"', true)
          const repeat = Math.max(1, Math.min(30, Math.round(Number(args.repeat) || 1)))
          await this.input.keys(keys, repeat)
          return await this.report(runId, `Pressed ${keys.join('+')}${repeat > 1 ? ` ×${repeat}` : ''}`, 400)
        }
        case 'computer_scroll': {
          const dir = (['up', 'down', 'left', 'right'].includes(args.direction) ? args.direction : 'down') as 'up' | 'down' | 'left' | 'right'
          let at: { x: number; y: number }
          const target = args.id != null ? this.element(args) : null
          if (typeof target === 'string') return this.text(target, true)
          if (target && placed(target)) {
            at = this.center(target)
          } else {
            const b = this.display().bounds
            at = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
          }
          const amount = Math.max(1, Math.min(30, Math.round(Number(args.amount) || 5)))
          await this.point(at)
          const n = this.native(at)
          await this.input.scroll(n.x, n.y, dir, amount)
          return await this.report(runId, `Scrolled ${dir}`, 350)
        }
        case 'computer_open': {
          const target = String(args.target ?? '').trim()
          if (!target) return this.text('target is required', true)
          await this.input.open(target)
          return await this.report(runId, `Opened ${target}`, 1600)
        }
        case 'computer_focus': {
          const title = String(args.window ?? '').trim()
          const hit = title ? await this.input.focus(title) : null
          if (!hit) return this.text(`No window matches "${title}". Call computer_observe to list the open windows.`, true)
          return await this.report(runId, `Switched to "${hit}"`, 400)
        }
      }
      return this.text(`Unknown tool ${name}`, true)
    } catch (err: any) {
      return this.text(`Computer use failed: ${err?.message ?? err}`, true)
    }
  }

  dispose() {
    if (this.active) this.end(this.active)
    this.driver?.dispose()
  }
}

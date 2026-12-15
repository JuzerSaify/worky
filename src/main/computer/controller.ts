import { desktopCapturer, globalShortcut, screen, type BrowserWindow, type NativeImage } from 'electron'
import { DESKTOP_RISK, frameDifference, parseKeys, shotSize, shotToDisplay, toGrey } from '@shared/computer'
import type { ComputerActivity, ComputerState } from '@shared/types'
import type { ToolResult } from '../browser/controller'
import { createDriver, sleep, type Button, type InputDriver, type UiElement } from './driver'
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

interface Shot {
  width: number
  height: number
  /** The display in DIPs. */
  bounds: { x: number; y: number; width: number; height: number }
  scale: number
}

export const STOP_HOTKEY = process.platform === 'darwin' ? 'Command+Shift+Escape' : 'Control+Alt+Escape'
export const STOP_HOTKEY_LABEL = process.platform === 'darwin' ? '⌘⇧Esc' : 'Ctrl+Alt+Esc'

const MAX_EDGE = 1280

export class ComputerController {
  private driver: InputDriver | null = null
  private ready: string | null | undefined = undefined
  private overlay = new ComputerOverlay(() => this.userStop())
  private lastShot: Shot | null = null
  private lastGrey: Uint8Array | null = null
  private elements = new Map<number, { el: UiElement; center: { x: number; y: number } }>()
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

  /** Capture and compare with the last frame the agent actually saw (it only becomes that once sent). */
  private async capture(): Promise<{ image: NativeImage; shot: Shot; changed: number; grey: Uint8Array }> {
    const d = this.display()
    const want = shotSize(d.size, MAX_EDGE)
    const image = await this.grab(want.width, want.height)
    const size = image.getSize()
    const shot: Shot = { width: size.width, height: size.height, bounds: d.bounds, scale: d.scaleFactor }
    const grey = toGrey(new Uint8Array(image.resize({ width: 64, height: Math.max(1, Math.round((64 * size.height) / size.width)) }).toBitmap()))
    const changed = frameDifference(this.lastGrey, grey)
    this.lastShot = shot
    return { image, shot, changed, grey }
  }

  private cursorInShot(shot: Shot): { x: number; y: number } {
    const p = screen.getCursorScreenPoint()
    return { x: Math.round(((p.x - shot.bounds.x) * shot.width) / shot.bounds.width), y: Math.round(((p.y - shot.bounds.y) * shot.height) / shot.bounds.height) }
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

  private toShot(p: { x: number; y: number }, shot: Shot) {
    return { x: Math.round(((p.x - shot.bounds.x) * shot.width) / shot.bounds.width), y: Math.round(((p.y - shot.bounds.y) * shot.height) / shot.bounds.height) }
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
            detail: `It will see your screen and use the mouse and keyboard until this task is done. Press ${STOP_HOTKEY_LABEL} or Stop at the top of the screen to take back control at any time.`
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

  private async look(runId: string, lead: string, opts: { force?: boolean; image?: boolean; windows?: boolean } = {}): Promise<ToolResult> {
    const { image, shot, changed, grey } = await this.capture()
    const cursor = this.cursorInShot(shot)
    // Listing windows costs a little; only a full look reports the active one.
    const active = opts.windows
      ? await this.input
          .windows()
          .then((ws) => ws.find((w) => w.active))
          .catch(() => undefined)
      : undefined
    const facts = [`Screen ${shot.width}×${shot.height} (screenshot pixels).`, `Mouse at (${cursor.x}, ${cursor.y}).`, active ? `Active window: "${active.title}"${active.app ? ` (${active.app})` : ''}.` : '']
      .filter(Boolean)
      .join(' ')
    const small = image.resize({ width: 480, quality: 'good' })
    this.activity(runId, lead, 'data:image/jpeg;base64,' + small.toJPEG(70).toString('base64'))
    if (opts.image === false) return this.text(`${lead}\n${facts}`)
    if (!opts.force && changed < 0.35) return this.text(`${lead}\nThe screen looks the same as in your last screenshot. ${facts}`)
    this.lastGrey = grey
    return {
      content: [
        { type: 'text', text: `${lead}\n${facts}` },
        { type: 'image', data: image.toJPEG(72).toString('base64'), mimeType: 'image/jpeg' }
      ]
    }
  }

  /** A target from {id} or {x,y} (screenshot pixels), in DIPs, with its label when known. */
  private async target(args: any): Promise<{ x: number; y: number; label?: string } | string> {
    if (args.id != null && args.id !== '') {
      const hit = this.elements.get(Number(args.id))
      if (!hit) return `No element [${args.id}]. Call computer_snapshot again: ids change when the window changes.`
      return { ...hit.center, label: `${hit.el.role} "${hit.el.name}"` }
    }
    if (typeof args.x !== 'number' || typeof args.y !== 'number') return 'Give x and y (screenshot pixels) or an element id.'
    if (!this.lastShot) await this.capture()
    return shotToDisplay({ x: args.x, y: args.y }, this.lastShot!, this.lastShot!.bounds)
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
      const shotWanted = args?.screenshot !== false
      switch (name) {
        case 'computer_screenshot':
          return await this.look(runId, 'Looked at the screen', { force: args?.force === true, windows: true })
        case 'computer_wait': {
          const s = Math.max(0.5, Math.min(15, Number(args?.seconds) || 2))
          await sleep(s * 1000)
          return await this.look(runId, `Waited ${s}s`)
        }
        case 'computer_zoom': {
          if (!this.lastShot) await this.capture()
          const shot = this.lastShot!
          const d = this.display()
          const full = await this.grab(Math.round(d.size.width * d.scaleFactor), Math.round(d.size.height * d.scaleFactor))
          const fs = full.getSize()
          const k = fs.width / shot.width
          const x = Math.max(0, Math.round(Number(args.x) * k))
          const y = Math.max(0, Math.round(Number(args.y) * k))
          const width = Math.max(8, Math.min(fs.width - x, Math.round(Number(args.width) * k)))
          const height = Math.max(8, Math.min(fs.height - y, Math.round(Number(args.height) * k)))
          let crop = full.crop({ x, y, width, height })
          if (width > MAX_EDGE || height > MAX_EDGE) crop = crop.resize(width >= height ? { width: MAX_EDGE } : { height: MAX_EDGE })
          this.activity(runId, 'Zoomed in to read the screen')
          return {
            content: [
              { type: 'text', text: `Region (${args.x}, ${args.y}) ${args.width}×${args.height} of the screenshot, at full detail. Coordinates for clicks are still screenshot pixels.` },
              { type: 'image', data: crop.toJPEG(85).toString('base64'), mimeType: 'image/jpeg' }
            ]
          }
        }
        case 'computer_snapshot': {
          const shot = this.lastShot ?? (await this.capture()).shot
          const windows = await this.input.windows().catch(() => [])
          const els = await this.input.elements().catch(() => null)
          this.elements.clear()
          const lines = ['Open windows:', ...(windows.length ? windows.slice(0, 30).map((w) => `  ${w.active ? '▶' : '·'} "${w.title}"${w.app ? ` (${w.app})` : ''}`) : ['  (none found)'])]
          if (els === null) {
            lines.push('', 'This platform does not expose window controls to Worky. Use computer_screenshot and click by pixels.')
          } else {
            lines.push('', `Controls in the active window (${els.length}), as [id] role "name" value @(x,y) in screenshot pixels:`)
            els.forEach((el, i) => {
              const id = i + 1
              const c = this.dip({ x: el.x + el.width / 2, y: el.y + el.height / 2 })
              this.elements.set(id, { el, center: c })
              const p = this.toShot(c, shot)
              lines.push(`[${id}] ${el.role} "${el.name.slice(0, 80)}"${el.value ? ` value="${el.value}"` : ''} @(${p.x},${p.y})${el.enabled ? '' : ' [disabled]'}${el.focused ? ' [focused]' : ''}`)
            })
            if (!els.length) lines.push('  (none: the app may draw its own UI; use computer_screenshot)')
          }
          this.activity(runId, 'Read the window’s controls')
          return this.text(lines.join('\n'))
        }
        case 'computer_click':
        case 'computer_move': {
          const t = await this.target(args ?? {})
          if (typeof t === 'string') return this.text(t, true)
          const verb = name === 'computer_move' ? 'Moved to' : args.double ? 'Double-clicked' : args.button === 'right' ? 'Right-clicked' : 'Clicked'
          if (name === 'computer_click') {
            const no = await this.risky(runId, t.label, 'Click')
            if (no) return this.text(no, true)
          }
          void this.overlay.move(t.x, t.y)
          await sleep(380)
          const n = this.native(t)
          if (name === 'computer_move') await this.input.move(n.x, n.y)
          else {
            void this.overlay.click(t.x, t.y)
            const mods = args.modifiers ? parseKeys(String(args.modifiers)) : []
            await this.input.click(n.x, n.y, (['left', 'right', 'middle'].includes(args.button) ? args.button : 'left') as Button, args.double ? 2 : 1, mods)
          }
          await sleep(450)
          const where = t.label ?? (args.x != null ? `(${args.x}, ${args.y})` : '')
          return await this.look(runId, `${verb} ${where}`.trim(), { image: shotWanted })
        }
        case 'computer_drag': {
          if (!this.lastShot) await this.capture()
          const s = this.lastShot!
          const a = shotToDisplay({ x: Number(args.from_x), y: Number(args.from_y) }, s, s.bounds)
          const b = shotToDisplay({ x: Number(args.to_x), y: Number(args.to_y) }, s, s.bounds)
          void this.overlay.move(a.x, a.y)
          await sleep(380)
          const na = this.native(a)
          const nb = this.native(b)
          void this.overlay.move(b.x, b.y)
          await this.input.drag(na.x, na.y, nb.x, nb.y)
          await sleep(400)
          return await this.look(runId, `Dragged from (${args.from_x}, ${args.from_y}) to (${args.to_x}, ${args.to_y})`, { image: shotWanted })
        }
        case 'computer_type': {
          const text = String(args?.text ?? '')
          if (!text) return this.text('text is required', true)
          await this.input.type(text)
          if (args.submit) await this.input.keys(['enter'], 1)
          await sleep(350)
          return await this.look(runId, `Typed ${text.length > 40 ? `${text.slice(0, 40)}…` : `"${text}"`}${args.submit ? ' and pressed Enter' : ''}`, { image: shotWanted })
        }
        case 'computer_key': {
          const keys = parseKeys(String(args?.keys ?? ''))
          if (!keys.length) return this.text('keys is required, e.g. "ctrl+s"', true)
          const repeat = Math.max(1, Math.min(30, Math.round(Number(args.repeat) || 1)))
          await this.input.keys(keys, repeat)
          await sleep(400)
          return await this.look(runId, `Pressed ${keys.join('+')}${repeat > 1 ? ` ×${repeat}` : ''}`, { image: shotWanted })
        }
        case 'computer_scroll': {
          const dir = (['up', 'down', 'left', 'right'].includes(args?.direction) ? args.direction : 'down') as 'up' | 'down' | 'left' | 'right'
          let t: { x: number; y: number }
          if (args.id != null || typeof args.x === 'number') {
            const r = await this.target(args)
            if (typeof r === 'string') return this.text(r, true)
            t = r
          } else {
            const b = this.display().bounds
            t = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
          }
          const amount = Math.max(1, Math.min(30, Math.round(Number(args.amount) || 5)))
          void this.overlay.move(t.x, t.y)
          const n = this.native(t)
          await this.input.scroll(n.x, n.y, dir, amount)
          await sleep(350)
          return await this.look(runId, `Scrolled ${dir}`, { image: shotWanted })
        }
        case 'computer_open': {
          const target = String(args?.target ?? '').trim()
          if (!target) return this.text('target is required', true)
          await this.input.open(target)
          await sleep(1600)
          return await this.look(runId, `Opened ${target}`, { image: shotWanted })
        }
        case 'computer_focus': {
          const title = String(args?.window ?? '').trim()
          const hit = title ? await this.input.focus(title) : null
          if (!hit) return this.text(`No window matches "${title}". Call computer_snapshot to list the open windows.`, true)
          await sleep(400)
          return await this.look(runId, `Switched to "${hit}"`, { image: shotWanted })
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

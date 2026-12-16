import { desktopCapturer, globalShortcut, powerMonitor, screen, type BrowserWindow, type NativeImage } from 'electron'
import { elementAt, frameDifference, parseKeys, shotSize, shotToDisplay, toGrey } from '@shared/computer'
import { assignIds, diffScreens, elementLine, isUnresponsive, findElements, normalRole, readScreen, renderScreen, screenHas, type ScreenElement, type ScreenState } from '@shared/screen'
import { MOUSE_GLIDE_MS, QUIET_MS, RISK_PAUSE_MS, escPress, mergeChanges, needsFrame, nextPoll, pickByName, refind, riskOf, screenSignature, sendsOnEnter, userIsActive, valueTook, type MouseSpeed } from '@shared/live'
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
  /** How fast the cursor glides to its target before acting (Settings → Computer). */
  mouseSpeed?(): MouseSpeed
  /** The person is typing in Worky's Live bar: keys and clicks wait until they're done. */
  typing?(): boolean
}

type El = ScreenElement & { id: number }

/** What an action led to: the screen after it, what changed, how long the app took. */
interface Outcome {
  after: ScreenState
  changes: string[]
  waited: number
  moved: number
  thumb?: string
}

export const STOP_HOTKEY = process.platform === 'darwin' ? 'Command+Shift+Escape' : 'Control+Alt+Escape'
export const STOP_HOTKEY_LABEL = process.platform === 'darwin' ? '⌘⇧Esc' : 'Ctrl+Alt+Esc'

/** Whether the app told us where this element is (some report every element at 0,0). */
function placed(e: ScreenElement): boolean {
  return !(e.x <= 0 && e.y <= 0)
}

/** A 64-pixel-wide greyscale copy of a capture, to tell whether the screen moved. */
function thumbGrey(img: NativeImage): Uint8Array {
  const { width, height } = img.getSize()
  return toGrey(new Uint8Array(img.resize({ width: 64, height: Math.max(1, Math.round((64 * height) / width)) }).toBitmap()))
}

/** How much the screen may change (frameDifference) before a position in the last picture is stale. */
const STALE_PICTURE = 1.2

export class ComputerController {
  private driver: InputDriver | null = null
  private ready: string | null | undefined = undefined
  private overlay = new ComputerOverlay(() => this.userStop())
  private lastGrey: Uint8Array | null = null
  private greyAt = 0
  /** The last picture the agent was shown: x and y it gives are in this picture's pixels. */
  private shot: { width: number; height: number; bounds: { x: number; y: number; width: number; height: number }; at: number; grey: Uint8Array } | null = null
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
  /** Each id's role and name as last seen, to find a control again when the screen moved under it. */
  private known = new Map<number, Pick<ScreenElement, 'role' | 'name'>>()
  /** Where Worky last put the cursor (DIP), and when it last sent input of its own. */
  private pointer: { x: number; y: number } | null = null
  private ownInputAt = 0
  /** The live view: what changed on screen between the agent's steps. */
  private watcher: NodeJS.Timeout | null = null
  private watching: Promise<void> | null = null
  private changesSince: string[] = []
  private busy = false
  /** Esc twice stops: when the first press came, and whether Escape is registered right now. */
  private escAt: number | null = null
  private escHeld = false
  /** A pause before an irreversible click, waiting on the person: Esc cancels it. */
  private pending: ((answer: 'go' | 'stop') => void) | null = null
  /** The Live session that holds the computer, if any: it keeps it between requests. */
  private live: string | null = null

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
      this.overlay.show(this.hooks.label(runId), STOP_HOTKEY_LABEL, { live: this.live === runId })
      try {
        globalShortcut.register(STOP_HOTKEY, () => this.userStop())
      } catch {
        /* another app holds the shortcut; the Stop pill still works */
      }
      this.holdEsc(true)
      this.startWatching()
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

  /** Esc is Worky's while it uses the computer: press it twice to stop (once cancels a pending pause). */
  private holdEsc(on: boolean) {
    if (on === this.escHeld) return
    try {
      if (on) this.escHeld = globalShortcut.register('Escape', () => this.onEsc())
      else {
        globalShortcut.unregister('Escape')
        this.escHeld = false
      }
    } catch {
      this.escHeld = false
    }
  }

  private onEsc() {
    const runId = this.active
    if (!runId) return
    if (this.pending) return this.pending('stop')
    const press = escPress(this.escAt, Date.now())
    this.escAt = press.armedAt
    if (press.stop) this.userStop()
    else void this.overlay.say('Press Esc again to stop')
  }

  /** Between steps, keep reading the screen and note what changes, for the agent's next step. */
  private startWatching() {
    this.stopWatching()
    this.watcher = setInterval(() => {
      if (this.busy || this.watching || !this.screen || !this.active) return
      this.watching = (async () => {
        const before = this.screen
        const now = await this.observe().catch(() => null)
        if (!now || this.busy || this.screen !== before) return
        const changes = diffScreens(before, now)
        if (changes.length) {
          this.changesSince = mergeChanges(this.changesSince, changes)
          this.screen = now
        }
      })().finally(() => (this.watching = null))
    }, 1_500)
  }

  private stopWatching() {
    if (this.watcher) clearInterval(this.watcher)
    this.watcher = null
    this.changesSince = []
  }

  /** What the person said (voice mode), shown by Worky's cursor while it works. */
  heard(text: string) {
    if (this.active && this.overlay.supported) void this.overlay.heard(text)
  }

  /**
   * A Live session starts: opening Live is the person's go-ahead to use the computer, so there is
   * no card to answer first. Worky steps aside and reads the screen at once, and keeps watching it
   * between requests. Resolves why it can't start, or null.
   */
  async startLive(runId: string): Promise<string | null> {
    this.consented.add(this.hooks.threadFor(runId) ?? runId)
    this.live = runId
    this.busy = true
    try {
      const blocked = await this.begin(runId)
      if (blocked) {
        this.live = null
        return blocked
      }
      await sleep(350) // Worky just stepped aside
      this.screen = await this.observe()
      return null
    } catch (err: any) {
      return `Couldn't read the screen: ${err?.message ?? err}`
    } finally {
      this.busy = false
    }
  }

  /**
   * Live: the screen as it is now, read fresh, with what changed since the last step, for the
   * next request. The agent can act on these ids straight away instead of looking first.
   */
  async screenNow(runId: string): Promise<string> {
    if (this.active !== runId) return ''
    this.busy = true
    try {
      await this.watching
      // Back at work: Esc twice stops Worky again, and it keeps watching between steps.
      this.holdEsc(true)
      if (!this.watcher) this.startWatching()
      const before = this.screen
      this.screen = await this.observe()
      const changes = mergeChanges(this.changesSince, before ? diffScreens(before, this.screen) : [])
      this.changesSince = []
      void this.overlay.clearNotes()
      return [
        changes.length ? `What changed on screen since your last step:\n${changes.slice(0, 12).map((c) => `- ${c}`).join('\n')}\n` : '',
        `The screen right now (read just now: act on these ids directly, no need to observe first):\n${renderScreen(this.screen, 80)}`
      ]
        .filter(Boolean)
        .join('\n')
    } catch {
      return ''
    } finally {
      this.busy = false
    }
  }

  /**
   * Live is waiting for the next request: the person has the computer back. Esc reaches their
   * apps again and Worky stops reading the screen until they ask for something (screenNow).
   * The marks it drew stay, and so does the session.
   */
  livePause(runId: string) {
    if (this.active !== runId || this.live !== runId) return
    this.holdEsc(false)
    this.escAt = null
    if (this.watcher) clearInterval(this.watcher)
    this.watcher = null
  }

  /** The run finished (or was stopped): put everything back. */
  end(runId: string) {
    if (this.active !== runId) return
    if (this.live === runId) this.live = null
    this.active = null
    this.stopWatching()
    this.pending?.('stop')
    this.holdEsc(false)
    this.escAt = null
    this.overlay.hide()
    globalShortcut.unregister(STOP_HOTKEY)
    this.restore()
    this.elements.clear()
    this.index.clear()
    this.known.clear()
    this.pointer = null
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
    for (const e of elements ?? []) this.known.set(e.id, { role: e.role, name: e.name })
    if (this.known.size > 4000) for (const k of [...this.known.keys()].slice(0, 1000)) this.known.delete(k)
    return { windows: windows.map((w) => ({ title: w.title, app: w.app, active: w.active })), active: windows.find((w) => w.active), elements, at: Date.now() }
  }

  /** A small picture for the user's Screen tab (never sent to the agent), and whether the screen moved. */
  private async glance(): Promise<{ thumb?: string; moved: number }> {
    try {
      const d = this.display()
      const want = shotSize(d.size, 480)
      const img = await this.grab(want.width, want.height)
      const grey = thumbGrey(img)
      // No earlier picture to compare with: "moved" is unknown, not "everything moved".
      const moved = this.lastGrey ? frameDifference(this.lastGrey, grey) : 0
      this.lastGrey = grey
      this.greyAt = Date.now()
      return { thumb: 'data:image/jpeg;base64,' + img.toJPEG(70).toString('base64'), moved }
    } catch {
      return { moved: 0 }
    }
  }

  /**
   * After an action: read the screen until the app has reacted and settled, then report. No fixed
   * sleep: a quick app is reported in a few hundred ms, a slow one gets up to `quietMs` to start
   * reacting, a hung one up to 8 s.
   */
  private async look(quietMs: number): Promise<Outcome> {
    const before = this.screen
    const from = screenSignature(before)
    const t0 = Date.now()
    let prev = ''
    let after: ScreenState
    for (;;) {
      after = await this.observe()
      const sig = screenSignature(after)
      const changed = sig !== from
      const wait = nextPoll({ elapsed: Date.now() - t0, changed, stable: changed && sig === prev, hung: isUnresponsive(after), quietMs })
      prev = sig
      if (wait === null) break
      await sleep(wait)
    }
    const glance = await this.glance()
    this.screen = after
    return { after, changes: diffScreens(before, after), waited: Date.now() - t0, moved: glance.moved, thumb: glance.thumb }
  }

  /** The report the agent reads: what it did, what changed, and the screen when much changed. */
  private async describe(runId: string, lead: string, o: Outcome, before: ScreenState | null, notes: string[] = []): Promise<ToolResult> {
    this.activity(runId, lead, o.thumb)
    const lines = [lead + '.', ...notes]
    const { after, changes } = o
    if (isUnresponsive(after))
      lines.push(`"${after.active?.title}" is not responding (Worky waited ${Math.round(o.waited / 1000)} s). Wait a little and call computer_observe, rather than clicking again; if it stays hung, tell the user.`)
    if (changes.length) lines.push('What changed:', ...changes.map((c) => `- ${c}`))
    else if (o.moved >= 0.35) lines.push('The screen changed, but no control or text that Worky can read did (an animation, a picture or a custom-drawn area). Observe again if you need to check.')
    else lines.push(`No visible change on screen after ${(o.waited / 1000).toFixed(1)} s. The action may not have worked; check before going on, and try another way rather than repeating it.`)
    const bigChange = !before || before.active?.title !== after.active?.title || (before.elements === null) !== (after.elements === null)
    if (bigChange) lines.push('', renderScreen(after, 80))
    return this.withFrame(this.text(lines.join('\n')), after)
  }

  /** Act, then look. The common path for actions with nothing to verify beyond "what changed". */
  private async report(runId: string, lead: string, quietMs: number): Promise<ToolResult> {
    const before = this.screen
    return this.describe(runId, lead, await this.look(quietMs), before)
  }

  /**
   * Apps that show nothing through accessibility (a game, a canvas, a remote desktop) get one small
   * picture of the screen, which DeepSeek Flash can read at low detail. Everything else stays text.
   */
  private async withFrame(result: ToolResult, s: ScreenState): Promise<ToolResult> {
    if (!needsFrame(s)) return result
    try {
      const pic = await this.picture()
      result.content.push(pic.image)
      result.content[0] = {
        type: 'text',
        text: `${(result.content[0] as { text: string }).text}\n\n(This window shows little through accessibility, so a picture of the screen is attached, ${pic.width}×${pic.height} pixels. To click or mark something in it, give computer_click or computer_point its x and y in the picture's pixels, with a label.)`
      }
    } catch {
      /* no picture: the text stands */
    }
    return result
  }

  /**
   * A picture of the screen sharp enough to point into (DeepSeek Flash reads it at original detail,
   * up to about 1300 pixels a side). Positions the agent gives next are read against it.
   */
  private async picture(): Promise<{ image: any; width: number; height: number }> {
    const d = this.display()
    const want = shotSize(d.size, 1280)
    const img = await this.grab(want.width, want.height)
    const { width, height } = img.getSize()
    this.shot = { width, height, bounds: d.bounds, at: Date.now(), grey: thumbGrey(img) }
    return { image: { type: 'image', data: img.toJPEG(70).toString('base64'), mimeType: 'image/jpeg', detail: 'original' }, width, height }
  }

  /**
   * A position in the last picture, on the screen: where a click by x and y lands, and the
   * control there when accessibility knows it.
   */
  private spot(args: any): { p: { x: number; y: number }; label: string; under?: El; at: string } | string {
    const shot = this.shot
    if (!shot || Date.now() - shot.at > 10 * 60_000) return 'Call computer_look first: x and y are positions in its picture.'
    const x = Number(args?.x)
    const y = Number(args?.y)
    if (!Number.isFinite(x) || !Number.isFinite(y)) return 'Give the id of a control, or x and y in the computer_look picture.'
    if (x < 0 || y < 0 || x > shot.width || y > shot.height) return `(${Math.round(x)}, ${Math.round(y)}) is outside the picture, which is ${shot.width}×${shot.height} pixels.`
    const p = shotToDisplay({ x, y }, shot, shot.bounds)
    const under = elementAt([...this.elements.values()].filter(placed), p)
    const named = String(args?.label ?? '').trim().slice(0, 80)
    const label = named || (under ? `${normalRole(under.role)} "${under.name || under.value || ''}"` : 'the spot')
    return { p, label, under, at: `${Math.round(x)}, ${Math.round(y)}` }
  }

  /** The person is using the mouse or keyboard: wait until they stop, and tell the agent. */
  private async yieldToUser(runId: string): Promise<string | null> {
    const presence = () => ({
      cursor: screen.getCursorScreenPoint(),
      expected: this.pointer,
      idleSeconds: powerMonitor.getSystemIdleTime(),
      sinceOwnInput: Date.now() - this.ownInputAt
    })
    if (!userIsActive(presence())) return null
    const t0 = Date.now()
    this.activity(runId, 'Paused while you use the computer')
    void this.overlay.say('Paused while you use the mouse or keyboard')
    let quietSince = Date.now()
    while (Date.now() - t0 < 120_000) {
      await sleep(250)
      if (this.stopped.has(runId) || this.active !== runId) return 'The user took back control of their computer.'
      const p = presence()
      // Wherever they left the cursor is the new normal.
      if (userIsActive(p)) {
        this.pointer = p.cursor
        quietSince = Date.now()
      } else if (Date.now() - quietSince > 1_500) break
    }
    this.pointer = screen.getCursorScreenPoint()
    const secs = Math.round((Date.now() - t0) / 1000)
    void this.overlay.say('Carrying on')
    this.screen = await this.observe()
    return `Worky paused for ${secs} s because the user was using the mouse or keyboard, and did not do this step. The screen may have changed: here it is now. Decide the step again from this.\n\n${renderScreen(this.screen, 80)}`
  }

  /** The element an id names, found again by role and name if the screen moved under it. */
  private async target(args: any): Promise<{ el: El; note?: string } | string> {
    const id = Number(args?.id)
    if (args?.id == null && typeof args?.name === 'string' && args.name.trim()) return this.byName(args.name)
    if (!Number.isFinite(id)) return 'Give the id of an element from computer_observe or computer_find.'
    const el = this.elements.get(id)
    if (el) return { el }
    const known = this.known.get(id)
    if (known) {
      this.screen = await this.observe()
      const again = refind(known, this.screen.elements)
      if (again) return { el: again, note: `The screen had changed: ${normalRole(known.role)} "${known.name}" is now [${again.id}].` }
      return `No element [${id}] (${normalRole(known.role)} "${known.name}") on screen now. It may have closed or changed: call computer_observe again.`
    }
    return `No element [${id}] on screen now. It may have closed or changed: call computer_observe again.`
  }

  /**
   * A control by the name it shows, when the agent has no id for it: saves a computer_find step.
   * Only a clear match is used; several of the same name come back as a choice of ids.
   */
  private async byName(raw: string): Promise<{ el: El; note?: string } | string> {
    if (!this.elements.size) {
      this.screen = await this.observe()
    }
    const pick = pickByName([...this.elements.values()], raw)
    if (pick.el) return { el: pick.el, note: `Found ${normalRole(pick.el.role)} "${pick.el.name}" as [${pick.el.id}].` }
    if (pick.several?.length)
      return `Several controls match "${raw.trim()}": ${pick.several
        .slice(0, 6)
        .map((e) => `[${e.id}] ${normalRole(e.role)} "${e.name}"`)
        .join(', ')}. Give the id of the one you mean.`
    return `No control named "${raw.trim()}" on screen now. Use computer_find to look for it, or computer_observe.`
  }

  /** The control with keyboard focus, as last read. */
  private focused(): ScreenElement | undefined {
    return this.screen?.elements?.find((e) => e.focused)
  }

  private center(el: ScreenElement): { x: number; y: number } {
    return { x: Math.round(el.x + el.width / 2), y: Math.round(el.y + el.height / 2) }
  }

  /** Move the live cursor there, then act (the user always sees where the agent is working). */
  private async point(p: { x: number; y: number }, target?: ScreenElement) {
    this.pointer = p
    if (!this.overlay.supported) return
    void this.overlay.mark(target && placed(target) ? target : null)
    const glide = MOUSE_GLIDE_MS[this.hooks.mouseSpeed?.() ?? 'normal'] ?? MOUSE_GLIDE_MS.normal
    void this.overlay.move(p.x, p.y, glide)
    if (glide) await sleep(glide)
  }

  /** Worky's own input, so the person's can be told apart from it. */
  private mine<T>(p: Promise<T>): Promise<T> {
    this.ownInputAt = Date.now()
    return p.finally(() => (this.ownInputAt = Date.now()))
  }

  /**
   * Clicks that can't be undone pause first. On screen (Windows and macOS): a payment waits for
   * Allow; a send or delete counts down a few seconds with Stop and Go now, and Esc cancels it.
   * Elsewhere the question goes to the chat.
   */
  /** A click at a position in the last picture, for what accessibility doesn't name. */
  private async clickAt(runId: string, args: any): Promise<ToolResult> {
    const s = this.spot(args)
    if (typeof s === 'string') return this.text(s, true)
    // What the click lands on decides whether it pauses first: the label Worky gave it, or the
    // control under the point when accessibility knows one there.
    const named = riskOf(s.label) ? s.label : s.under && riskOf(s.under.name) ? s.under.name : null
    if (named) {
      const no = await this.risky(runId, named, 'Click', { x: s.p.x - 30, y: s.p.y - 22, width: 60, height: 44 })
      if (no) return this.text(no, true)
    }
    // A position is only good for the screen it was seen on: if that moved, look again.
    const shot = this.shot!
    // Captured at the picture's own size, so the two small copies line up.
    const now = await this.grab(shot.width, shot.height).then(thumbGrey, () => null)
    if (now && frameDifference(shot.grey, now) > STALE_PICTURE) {
      this.shot = null
      return this.text('The screen has changed since your last computer_look, so that position may now be something else. Call computer_look again and click by the new picture.', true)
    }
    const button = (['left', 'right', 'middle'].includes(args.button) ? args.button : 'left') as Button
    const before = this.screen
    if (!this.lastGrey || Date.now() - this.greyAt > 2_500) await this.glance()
    await this.point(s.p, s.under)
    void this.overlay.click(s.p.x, s.p.y)
    const n = this.native(s.p)
    const mods = args.modifiers ? parseKeys(String(args.modifiers)) : []
    await this.mine(this.input.click(n.x, n.y, button, args.double ? 2 : 1, mods))
    const verb = args.double ? 'Double-clicked' : button === 'right' ? 'Right-clicked' : 'Clicked'
    const out = await this.look(QUIET_MS.click)
    this.shot = null // what it showed may have moved: the next click by position needs a new look
    return this.describe(runId, `${verb} ${s.label} (at ${s.at} in the picture)`, out, before, ['To click by position again, call computer_look first: the screen may have changed.'])
  }

  private async risky(runId: string, label: string | undefined, what: string, rect?: { x: number; y: number; width: number; height: number }): Promise<string | null> {
    const kind = riskOf(label)
    if (!kind || !this.hooks.confirmRisky()) return null
    const declined = `The user stopped this step (${label}). Do not try another way to do it; tell them it is ready for them to finish.`
    if (this.overlay.supported) {
      this.activity(runId, kind === 'pay' ? `Waiting for your OK: ${what} ${label}` : `About to ${what.toLowerCase()} ${label}`)
      const answer = await new Promise<'go' | 'stop'>((resolve) => {
        this.pending = resolve
        void this.overlay.confirm({ title: `${what} “${label}”`, kind, ms: kind === 'pay' ? 0 : RISK_PAUSE_MS, rect }).then(resolve)
      })
      this.pending = null
      return answer === 'go' ? null : declined
    }
    this.restore()
    const answer = await this.hooks.confirm(runId, { title: 'Click something that can’t be undone', detail: `${what}: ${label}` })
    this.stepAside()
    return answer === 'allowed' ? null : declined
  }

  async call(name: string, args: any, runId: string): Promise<ToolResult> {
    this.busy = true
    try {
      const blocked = await this.begin(runId)
      if (blocked) return this.text(blocked, true)
      // A look already under way finishes first, so ids and indexes stay those of one read.
      await this.watching
      this.steps++
      args = args ?? {}
      const between = this.changesSince
      this.changesSince = []
      const result = await this.act(name, args, runId)
      if (between.length && result.content[0]?.type === 'text') {
        result.content[0] = { type: 'text', text: `While you were deciding, the screen changed:\n${between.map((c) => `- ${c}`).join('\n')}\n\n${(result.content[0] as { text: string }).text}` }
      }
      return result
    } catch (err: any) {
      return this.text(`Computer use failed: ${err?.message ?? err}`, true)
    } finally {
      this.busy = false
    }
  }

  private async act(name: string, args: any, runId: string): Promise<ToolResult> {
    {
      // Anything that uses the mouse or keyboard waits while the person is using them.
      if (!/^computer_(observe|find|read|look|wait|point)$/.test(name)) {
        // Typing in the Live bar: wait until they send it (their words come in as an addition).
        for (const t0 = Date.now(); this.hooks.typing?.() && Date.now() - t0 < 120_000; ) await sleep(150)
        const paused = await this.yieldToUser(runId)
        if (paused) return this.text(paused)
        // Marks from computer_point were for before this action.
        void this.overlay.clearNotes()
      }
      switch (name) {
        case 'computer_observe': {
          if (!this.screen) await sleep(350) // Worky just stepped aside
          this.screen = await this.observe()
          const look = await this.glance()
          this.activity(runId, 'Read the screen', look.thumb)
          return this.withFrame(this.text(renderScreen(this.screen)), this.screen)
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
                return await this.report(runId, `“${until}” is on screen`, QUIET_MS.wait)
              }
            }
            this.screen = before
            return this.text(`Waited ${secs}s; "${until}" did not appear. Observe the screen to see what is there instead.`)
          }
          await sleep(secs * 1000)
          return await this.report(runId, `Waited ${secs}s`, QUIET_MS.wait)
        }
        case 'computer_click': {
          if (args.id == null && args.x != null) return await this.clickAt(runId, args)
          const t = await this.target(args)
          if (typeof t === 'string') return this.text(t, true)
          const { el } = t
          const label = `${normalRole(el.role)} "${el.name || el.value || ''}"`
          const no = await this.risky(runId, el.name, 'Click', placed(el) ? el : undefined)
          if (no) return this.text(no, true)
          const button = (['left', 'right', 'middle'].includes(args.button) ? args.button : 'left') as Button
          const before = this.screen
          const notes = t.note ? [t.note] : []
          if (!placed(el)) {
            // The app doesn't say where its controls are: press it through accessibility instead.
            const index = this.index.get(el.id)
            if (index === undefined || button !== 'left' || !(await this.mine(this.input.press(index)).catch(() => false))) {
              return this.text(`Could not click ${label}: this app does not report where it is. Try the keyboard (Tab to it, then Enter or Space).`, true)
            }
            return this.describe(runId, `Pressed ${label}`, await this.look(QUIET_MS.click), before, notes)
          }
          const c = this.center(el)
          // A fresh picture to compare with, so "nothing happened" means this click did nothing.
          if (!this.lastGrey || Date.now() - this.greyAt > 2_500) await this.glance()
          await this.point(c, el)
          void this.overlay.click(c.x, c.y)
          const n = this.native(c)
          const mods = args.modifiers ? parseKeys(String(args.modifiers)) : []
          await this.mine(this.input.click(n.x, n.y, button, args.double ? 2 : 1, mods))
          let out = await this.look(QUIET_MS.click)
          let lead = `${args.double ? 'Double-clicked' : button === 'right' ? 'Right-clicked' : 'Clicked'} ${label}`
          // Nothing happened: some controls only answer to accessibility's "invoke". Try that once.
          if (!out.changes.length && out.moved < 0.35 && button === 'left' && !args.double) {
            const index = this.index.get(el.id)
            if (index !== undefined && (await this.mine(this.input.press(index)).catch(() => false))) {
              const second = await this.look(QUIET_MS.fill)
              if (second.changes.length || second.moved >= 0.35) {
                out = { ...second, waited: out.waited + second.waited }
                lead = `Clicked ${label}`
                notes.push('The mouse click did nothing, so Worky pressed it through accessibility instead, and that worked.')
              } else notes.push('Worky also tried pressing it through accessibility; that did nothing either.')
            }
          }
          return this.describe(runId, lead, out, before, notes)
        }
        case 'computer_set_value': {
          const t = await this.target(args)
          if (typeof t === 'string') return this.text(t, true)
          const { el } = t
          const text = String(args.text ?? '')
          const what = `${normalRole(el.role)} "${el.name}"`
          const before = this.screen
          const notes = t.note ? [t.note] : []
          const c = this.center(el)
          await this.point(c, el)
          const typeIn = async () => {
            const n = this.native(c)
            void this.overlay.click(c.x, c.y)
            await this.mine(this.input.click(n.x, n.y, 'left', 1, []))
            await sleep(120)
            await this.mine(this.input.keys([process.platform === 'darwin' ? 'meta' : 'ctrl', 'a'], 1))
            if (text) await this.mine(this.input.type(text))
            else await this.mine(this.input.keys(['backspace'], 1))
          }
          const index = this.index.get(el.id)
          const direct = index !== undefined && (await this.mine(this.input.setValue(index, text)).catch(() => false))
          if (!direct && !placed(el)) return this.text(`Could not fill ${what}: this app does not let Worky set it or say where it is. Focus it with Tab, then use computer_type.`, true)
          if (!direct) await typeIn()
          let out = await this.look(direct ? QUIET_MS.fill : QUIET_MS.type)
          // Check the field really holds the text; if setting it didn't take, type it instead.
          const holds = () => {
            const now = this.elements.get(el.id) ?? refind(el, this.screen?.elements ?? null)
            return now ? valueTook(now.value, text) : null
          }
          if (direct && holds() === false && placed(el)) {
            await typeIn()
            const second = await this.look(QUIET_MS.type)
            out = { ...second, changes: [...new Set([...out.changes, ...second.changes])], waited: out.waited + second.waited }
            notes.push('Setting the field directly didn’t take, so Worky clicked it and typed the text instead.')
          }
          const ok = holds()
          if (ok === false) {
            const now = this.elements.get(el.id) ?? refind(el, this.screen?.elements ?? null)
            notes.push(`Check: the field shows "${(now?.value ?? '').slice(0, 80)}", not the text Worky entered. Look at it before going on.`)
          } else if (ok) notes.push('Checked: the field holds the text.')
          if (args.submit) {
            const stop = sendsOnEnter(['enter'], el) ? await this.risky(runId, 'Send message', 'Press Enter to') : null
            if (stop) return this.text(`Filled ${what}, but did not press Enter. ${stop}`, true)
            await this.mine(this.input.keys(['enter'], 1))
            const sub = await this.look(QUIET_MS.key)
            out = { ...sub, changes: [...new Set([...out.changes, ...sub.changes])], waited: out.waited + sub.waited }
          }
          return this.describe(runId, `Filled ${what} with ${text.length > 40 ? `${text.slice(0, 40)}…` : `"${text}"`}${args.submit ? ' and pressed Enter' : ''}`, out, before, notes)
        }
        case 'computer_type': {
          const text = String(args.text ?? '')
          if (!text) return this.text('text is required', true)
          await this.mine(this.input.type(text))
          if (args.submit) {
            const stop = sendsOnEnter(['enter'], this.focused()) ? await this.risky(runId, 'Send message', 'Press Enter to') : null
            if (stop) return this.text(`Typed the text, but did not press Enter. ${stop}`, true)
            await this.mine(this.input.keys(['enter'], 1))
          }
          return await this.report(runId, `Typed ${text.length > 40 ? `${text.slice(0, 40)}…` : `"${text}"`}${args.submit ? ' and pressed Enter' : ''}`, QUIET_MS.type)
        }
        case 'computer_key': {
          const keys = parseKeys(String(args.keys ?? ''))
          if (!keys.length) return this.text('keys is required, e.g. "ctrl+s"', true)
          const repeat = Math.max(1, Math.min(30, Math.round(Number(args.repeat) || 1)))
          const no = await this.risky(runId, keys.includes('delete') && keys.includes('shift') ? 'Delete permanently' : sendsOnEnter(keys, this.focused()) ? 'Send message' : undefined, 'Press')
          if (no) return this.text(no, true)
          // Worky's own Esc goes to the app, not to its stop shortcut.
          const esc = keys.includes('escape') || keys.includes('esc')
          if (esc) this.holdEsc(false)
          try {
            await this.mine(this.input.keys(keys, repeat))
          } finally {
            if (esc && this.active) this.holdEsc(true)
          }
          return await this.report(runId, `Pressed ${keys.join('+')}${repeat > 1 ? ` ×${repeat}` : ''}`, QUIET_MS.key)
        }
        case 'computer_scroll': {
          const dir = (['up', 'down', 'left', 'right'].includes(args.direction) ? args.direction : 'down') as 'up' | 'down' | 'left' | 'right'
          let at: { x: number; y: number }
          const found = args.id != null ? await this.target(args) : null
          if (typeof found === 'string') return this.text(found, true)
          const target = found?.el
          if (target && placed(target)) {
            at = this.center(target)
          } else {
            const b = this.display().bounds
            at = { x: b.x + b.width / 2, y: b.y + b.height / 2 }
          }
          const amount = Math.max(1, Math.min(30, Math.round(Number(args.amount) || 5)))
          await this.point(at)
          const n = this.native(at)
          await this.mine(this.input.scroll(n.x, n.y, dir, amount))
          return await this.report(runId, `Scrolled ${dir}`, QUIET_MS.scroll)
        }
        case 'computer_open': {
          const target = String(args.target ?? '').trim()
          if (!target) return this.text('target is required', true)
          await this.mine(this.input.open(target))
          return await this.report(runId, `Opened ${target}`, QUIET_MS.open)
        }
        case 'computer_point': {
          if (args.clear === true) {
            void this.overlay.clearNotes()
            return this.text('Cleared the marks on screen.')
          }
          if (!this.overlay.supported) return this.text("Worky can't draw on this screen (marks work on Windows and macOS). Describe where it is instead.", true)
          const style = (['circle', 'box', 'arrow'].includes(args.style) ? args.style : 'circle') as 'circle' | 'box' | 'arrow'
          const label = String(args.label ?? '').trim().slice(0, 80)
          if (args.id == null && args.x != null) {
            const s = this.spot(args)
            if (typeof s === 'string') return this.text(s, true)
            void this.overlay.note({ x: s.p.x - 30, y: s.p.y - 22, width: 60, height: 44 }, label, style)
            this.activity(runId, label ? `Pointed out: ${label}` : 'Pointed something out')
            return this.text(`Marked the spot at ${s.at} in the picture with a ${style}${label ? ` and "${label}"` : ''}. The user sees it now; it stays until your next action or their next request.`)
          }
          const found = await this.target(args)
          if (typeof found === 'string') return this.text(found, true)
          const { el } = found
          if (!placed(el)) return this.text(`${normalRole(el.role)} "${el.name}" [${el.id}] doesn't report where it is on screen, so it can't be marked. Describe where it is instead.`, true)
          void this.overlay.note({ x: el.x, y: el.y, width: el.width, height: el.height }, label, style)
          this.activity(runId, label ? `Pointed out ${el.name || normalRole(el.role)}: ${label}` : `Pointed out ${el.name || normalRole(el.role)}`)
          return this.text(`Marked ${normalRole(el.role)} "${el.name}" [${el.id}] with a ${style}${label ? ` and "${label}"` : ''}. The user sees it now; it stays until your next action or their next request.`)
        }
        case 'computer_look': {
          if (!this.screen) await sleep(350) // Worky just stepped aside
          // The picture and the accessibility read together: a click by position then knows the
          // control it lands on, for the pause before a send or a delete.
          const [pic, screen] = await Promise.all([this.picture(), this.observe()])
          this.screen = screen
          const active = screen.active?.title
          this.activity(runId, 'Looked at the screen')
          return {
            content: [
              {
                type: 'text',
                text: `A picture of the screen${active ? ` ("${active}" in front)` : ''}, ${pic.width}×${pic.height} pixels. To click or mark something you see, give computer_click or computer_point its x and y in these pixels, with a label. Use ids from computer_observe instead whenever the control has one.`
              },
              pic.image
            ]
          } as ToolResult
        }
        case 'computer_focus': {
          const title = String(args.window ?? '').trim()
          const hit = title ? await this.input.focus(title) : null
          if (!hit) return this.text(`No window matches "${title}". Call computer_observe to list the open windows.`, true)
          const out = await this.report(runId, `Switched to "${hit}"`, QUIET_MS.focus)
          const front = this.screen?.active?.title ?? ''
          if (front && front !== hit && !front.includes(hit) && !hit.includes(front))
            out.content[0] = { type: 'text', text: `${(out.content[0] as { text: string }).text}\n\nNote: "${front}" is still in front, so the switch didn't take. Try computer_open with the app's name, or click the window if you can see it.` }
          return out
        }
      }
      return this.text(`Unknown tool ${name}`, true)
    }
  }

  dispose() {
    if (this.active) this.end(this.active)
    this.driver?.dispose()
  }
}

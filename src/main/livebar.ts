import { BrowserWindow, globalShortcut, ipcMain, screen } from 'electron'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, type AgentEvent, type Settings } from '@shared/types'
import { foldLive, LIVE_IDLE, type LiveView } from '@shared/livebar'

/**
 * Live: a small bar at the bottom of the screen, over any app. Press the shortcut (or Live in
 * Worky) and type or talk: Worky starts on your screen at once while you watch, answers in the bar,
 * points things out on screen, and waits for the next request with the screen kept in view. The
 * same shortcut, Stop, or Esc twice ends the session. The bar is left out of screen captures and
 * gives the keyboard back to your app after each request, so Worky never types into it.
 */

const WIDTH = 640
const MIN_HEIGHT = 92
const MAX_HEIGHT = 360
const MARGIN = 28

export interface LiveHooks {
  /** The chat of the session that's open, if any. */
  thread(): string | undefined
  /** Hand words to the open session (its next request, or an addition to the one under way). */
  say(threadId: string, text: string): boolean
  /** End the open session. */
  end(): boolean
}

let bar: BrowserWindow | null = null
let registered: string | null = null
let main: () => BrowserWindow | null = () => null
let hooks: LiveHooks | null = null
let view: LiveView = { ...LIVE_IDLE }
let height = MIN_HEIGHT
let typing = false
let hideTimer: NodeJS.Timeout | null = null

function create(): BrowserWindow {
  const w = new BrowserWindow({
    width: WIDTH,
    height,
    show: false,
    frame: false,
    transparent: true,
    resizable: false,
    movable: true,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    title: 'Worky Live',
    // On a Mac the bar takes typing without pulling the app you're in to the background.
    ...(process.platform === 'darwin' ? { type: 'panel' as const } : {}),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  })
  w.setAlwaysOnTop(true, 'screen-saver')
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  // Worky reads the screen while you watch: the bar is never part of what it sees.
  w.setContentProtection(true)
  w.on('closed', () => {
    bar = null
  })
  w.on('blur', () => setTyping(false))
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}#live`)
  else void w.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'live' })
  return w
}

/** Bottom centre of the screen the pointer is on, sized to what the bar shows. */
function place() {
  if (!bar || bar.isDestroyed()) return
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const { x, y, width, height: h } = display.workArea
  bar.setBounds({ x: Math.round(x + (width - WIDTH) / 2), y: Math.round(y + h - height - MARGIN), width: WIDTH, height })
}

function push() {
  if (bar && !bar.isDestroyed()) bar.webContents.send('live:state', view)
  const w = main()
  if (w && !w.isDestroyed()) w.webContents.send('live:state', view)
}

function setTyping(on: boolean) {
  typing = on
}

/**
 * Open the bar, ready to type (and listening, if that's on). Opened from Worky, Worky steps aside.
 * With a request (an example picked in Worky), the bar shows without taking the keyboard and
 * the request starts at once.
 */
export function openLive(opts: { listen?: boolean; fromApp?: boolean; request?: string; quiet?: boolean } = {}) {
  if (hideTimer) clearTimeout(hideTimer)
  hideTimer = null
  bar ??= create()
  if (!hooks?.thread() && (view.phase === 'ended' || view.error)) view = { ...LIVE_IDLE }
  if (opts.fromApp) {
    const w = main()
    if (w && !w.isDestroyed() && !w.isMinimized()) w.minimize()
  }
  place()
  const reveal = () => {
    if (!bar || bar.isDestroyed()) return
    if (opts.request) {
      bar.showInactive()
      push()
      submit(opts.request, false)
      return
    }
    // A session that Worky's window starts itself: the bar shows it, without taking the keyboard.
    if (opts.quiet) {
      bar.showInactive()
      push()
      return
    }
    bar.show()
    bar.focus()
    bar.webContents.send('live:shown', { listen: opts.listen ?? false })
    push()
  }
  if (bar.webContents.isLoading()) bar.webContents.once('did-finish-load', reveal)
  else reveal()
}

/** Close the bar, ending the session if one is open. */
export function closeLive() {
  hooks?.end()
  setTyping(false)
  if (bar && !bar.isDestroyed() && bar.isVisible()) bar.hide()
  view = { ...LIVE_IDLE }
  push()
}

/** The shortcut: opens Live, or ends it when it's open (Skydive-style: the same key both ways). */
function toggle() {
  if (bar && !bar.isDestroyed() && bar.isVisible()) closeLive()
  else openLive({ listen: currentSettings().live?.listen !== false })
}

let currentSettings: () => Settings = () => DEFAULT_SETTINGS

/**
 * After a request is sent, the keyboard goes back to the app you were in: Worky's keys and clicks
 * must land there, not in the bar. The bar stays on screen without taking focus.
 */
function giveBackFocus() {
  if (!bar || bar.isDestroyed() || !bar.isFocused()) return
  setTyping(false)
  bar.hide()
  setTimeout(() => {
    if (bar && !bar.isDestroyed()) bar.showInactive()
  }, 40)
}

/** The person is typing in the bar: Worky's next key or click waits until they send it. */
export function liveTyping(): boolean {
  return typing && Boolean(bar && !bar.isDestroyed() && bar.isFocused())
}

/** A Live session's events, folded into what the bar shows. */
export function liveEvent(e: AgentEvent) {
  view = foldLive(view, e)
  push()
  if (e.type === 'live' && e.state === 'ended' && !view.error) {
    // The session is over: the bar says so for a moment, then gets out of the way.
    if (hideTimer) clearTimeout(hideTimer)
    hideTimer = setTimeout(() => {
      hideTimer = null
      if (hooks?.thread()) return
      if (bar && !bar.isDestroyed() && bar.isVisible() && !bar.isFocused()) bar.hide()
      view = { ...LIVE_IDLE }
      push()
    }, 2_500)
  }
}

/** Registers the shortcut from settings (again when it changes). Says why it couldn't. */
export function applyLive(settings: Settings): { ok: boolean; error?: string } {
  currentSettings = () => settings
  const live = { ...DEFAULT_SETTINGS.live, ...(settings.live ?? {}) }
  const want = live.enabled ? live.hotkey.trim() : ''
  if (registered && registered !== want) {
    globalShortcut.unregister(registered)
    registered = null
  }
  if (!want || registered === want) return { ok: true }
  try {
    if (globalShortcut.register(want, toggle)) {
      registered = want
      return { ok: true }
    }
    return { ok: false, error: `${want} is already used by another app. Pick another shortcut.` }
  } catch {
    return { ok: false, error: `${want} isn't a shortcut Worky can use.` }
  }
}

/** A request (typed, or a phrase heard): to the open session, or the start of a new one. */
function submit(raw: unknown, voice: boolean): boolean {
  const text = String(raw ?? '').trim().slice(0, 8000)
  if (!text) return false
  if (hideTimer) clearTimeout(hideTimer)
  hideTimer = null
  giveBackFocus()
  view = { ...view, phase: 'working', request: text, caption: '', step: '', steps: 0, note: undefined, error: undefined, approval: undefined }
  push()
  const thread = hooks?.thread()
  if (thread && hooks?.say(thread, text)) return true
  const w = main()
  if (!w || w.isDestroyed()) {
    view = { ...view, phase: 'ready', error: 'Worky’s window is closed. Open Worky and try again.' }
    push()
    return false
  }
  // The main window starts the session (it keeps the chat); it stays out of the way meanwhile.
  w.webContents.send('live:start', { text, voice })
  return true
}

export function initLive(getMain: () => BrowserWindow | null, settings: Settings, h: LiveHooks, getSettings: () => Settings) {
  main = getMain
  hooks = h
  currentSettings = getSettings
  ipcMain.handle('live:open', (_e, opts?: { listen?: boolean; fromApp?: boolean; request?: string; quiet?: boolean }) =>
    openLive({
      listen: opts?.listen === true,
      fromApp: opts?.fromApp === true,
      quiet: opts?.quiet === true,
      ...(typeof opts?.request === 'string' && opts.request.trim() ? { request: opts.request } : {})
    })
  )
  ipcMain.handle('live:close', () => closeLive())
  ipcMain.handle('live:get', () => view)
  ipcMain.handle('live:typing', (_e, on: boolean) => setTyping(on === true))
  ipcMain.handle('live:resize', (_e, h: number) => {
    const want = Math.round(Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, Number(h) || MIN_HEIGHT)))
    if (want === height) return
    height = want
    place()
  })
  ipcMain.handle('live:submit', (_e, raw: string, voice?: boolean) => submit(raw, voice === true))
  setTimeout(() => {
    bar ??= create()
  }, 5000)
  return applyLive(settings)
}

export function disposeLive() {
  if (registered) globalShortcut.unregister(registered)
  registered = null
  if (hideTimer) clearTimeout(hideTimer)
  if (bar && !bar.isDestroyed()) bar.destroy()
  bar = null
}

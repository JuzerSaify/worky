import { BrowserWindow, globalShortcut, ipcMain, screen } from 'electron'
import { join } from 'node:path'
import { DEFAULT_SETTINGS, type Settings } from '@shared/types'

/**
 * The quick-ask bar: a global hotkey opens a small Worky box over whatever app is in front.
 * What you type starts a new chat in the main window, which comes forward to show the work.
 * The bar hides when it loses focus, on Esc, or when you send.
 */

const WIDTH = 680
const HEIGHT = 168

let bar: BrowserWindow | null = null
let registered: string | null = null
let mainWindow: () => BrowserWindow | null = () => null

function create(): BrowserWindow {
  const w = new BrowserWindow({
    width: WIDTH,
    height: HEIGHT,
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
    title: 'Ask Worky',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true
    }
  })
  w.setAlwaysOnTop(true, 'floating')
  w.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  w.on('blur', () => hide())
  w.on('closed', () => {
    bar = null
  })
  w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  w.webContents.on('will-navigate', (e) => e.preventDefault())
  if (process.env.ELECTRON_RENDERER_URL) void w.loadURL(`${process.env.ELECTRON_RENDERER_URL}#quick`)
  else void w.loadFile(join(__dirname, '../renderer/index.html'), { hash: 'quick' })
  return w
}

/** Show the bar on the screen the pointer is on, a third of the way down. */
export function showQuickAsk() {
  bar ??= create()
  const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  const { x, y, width, height } = display.workArea
  bar.setBounds({ x: Math.round(x + (width - WIDTH) / 2), y: Math.round(y + height * 0.24), width: WIDTH, height: HEIGHT })
  const reveal = () => {
    bar?.show()
    bar?.focus()
    bar?.webContents.send('quick:shown')
  }
  if (bar.webContents.isLoading()) bar.webContents.once('did-finish-load', reveal)
  else reveal()
}

function hide() {
  if (bar && !bar.isDestroyed() && bar.isVisible()) bar.hide()
}

function toggle() {
  if (bar && !bar.isDestroyed() && bar.isVisible() && bar.isFocused()) hide()
  else showQuickAsk()
}

/**
 * Registers the hotkey from settings (again when it changes). Returns why it couldn't be used:
 * another app may already own the combination.
 */
export function applyQuickAsk(settings: Settings): { ok: boolean; error?: string } {
  const qa = { ...DEFAULT_SETTINGS.quickAsk, ...(settings.quickAsk ?? {}) }
  const want = qa.enabled ? qa.hotkey.trim() : ''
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

export function initQuickAsk(getMain: () => BrowserWindow | null, settings: Settings) {
  mainWindow = getMain
  ipcMain.handle('quick:submit', (_e, prompt: string) => {
    const text = String(prompt ?? '').trim().slice(0, 20_000)
    hide()
    if (!text) return false
    const w = mainWindow()
    if (!w || w.isDestroyed()) return false
    if (w.isMinimized()) w.restore()
    w.show()
    w.focus()
    w.webContents.send('quick:ask', text)
    return true
  })
  ipcMain.handle('quick:hide', () => hide())
  ipcMain.handle('quick:open', () => showQuickAsk())
  // Warm the bar up so the first press opens it instantly.
  setTimeout(() => {
    bar ??= create()
  }, 4000)
  return applyQuickAsk(settings)
}

export function disposeQuickAsk() {
  if (registered) globalShortcut.unregister(registered)
  registered = null
  if (bar && !bar.isDestroyed()) bar.destroy()
  bar = null
}

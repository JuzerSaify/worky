import type { Preferences } from '@shared/types'

/**
 * What closing the window does, and how Worky comes back.
 *
 * Before 0.9.4, the quick-ask bar (a hidden window) kept Worky running after the main window
 * closed, and a second launch went to that running copy, which ignored it because it had no main
 * window. Now closing always ends in one clear state, and every way back (launching Worky again,
 * the Dock, the tray, a notification) shows and focuses the main window, making a new one if needed.
 *
 * The decisions are plain functions so they can be tested without Electron.
 */

/** Set in Settings → Preferences. macOS keeps its own convention (see below). */
export type CloseMode = Preferences['onClose']

/**
 * - `close`: let the window close (Worky is quitting).
 * - `quit`: quit Worky.
 * - `hide`: hide the window; Worky stays in the Dock (macOS).
 * - `tray`: hide the window; Worky stays in the tray, with Open and Quit.
 * - `ask`: a task is running; ask whether to quit and stop it, or keep it running in the tray.
 */
export type CloseDecision = 'close' | 'quit' | 'hide' | 'tray' | 'ask'

export function decideClose(o: { quitting: boolean; mac: boolean; mode: CloseMode | undefined; activeRuns: number }): CloseDecision {
  if (o.quitting) return 'close'
  // On macOS, closing a window doesn't quit an app; its Dock icon opens it again, as it was.
  if (o.mac) return 'hide'
  if (o.mode === 'tray') return 'tray'
  return o.activeRuns > 0 ? 'ask' : 'quit'
}

/** The parts of a BrowserWindow that bringing it back needs. */
export interface Showable {
  isDestroyed(): boolean
  isMinimized(): boolean
  isVisible(): boolean
  restore(): void
  show(): void
  focus(): void
}

/** Show and focus the main window, making a new one when there is none. Returns the window. */
export function bringToFront<W extends Showable>(current: W | null | undefined, create: () => W): W {
  const w = current && !current.isDestroyed() ? current : create()
  if (w.isMinimized()) w.restore()
  if (!w.isVisible()) w.show()
  w.focus()
  return w
}

export interface TrayActions {
  open: () => void
  newChat: () => void
  /** Open the Live bar. */
  live?: () => void
  quit: () => void
}

/** The tray icon's menu, as Electron menu items. */
export function trayMenu(a: TrayActions): Array<{ label?: string; type?: 'separator'; click?: () => void }> {
  return [
    { label: 'Open Worky', click: a.open },
    ...(a.live ? [{ label: 'Start Live', click: a.live }] : []),
    { label: 'New chat', click: a.newChat },
    { type: 'separator' },
    { label: 'Quit Worky', click: a.quit }
  ]
}

/** The buttons of the question asked when the window closes while a task runs, in order. */
export const ASK_BUTTONS = ['Quit and stop', 'Keep running in the tray', 'Cancel'] as const
export type AskAnswer = 'quit' | 'tray' | 'cancel'
export function askAnswer(index: number): AskAnswer {
  return index === 0 ? 'quit' : index === 1 ? 'tray' : 'cancel'
}

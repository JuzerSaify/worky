import { BrowserWindow, globalShortcut, ipcMain, systemPreferences } from 'electron'
import { DEFAULT_SETTINGS, type Settings } from '@shared/types'
import { AsrError, transcribe } from './deepseek/asr'

/**
 * Voice mode: a global shortcut starts and stops listening, from any app. The microphone is read
 * in Worky's window (even when it's minimized or in the tray); each phrase comes here to be
 * transcribed by DeepSeek, and what was heard shows on screen next to Worky's cursor.
 */

let registered: string | null = null
let mainWindow: () => BrowserWindow | null = () => null
let showHeard: (text: string) => void = () => {}

function toggle() {
  const w = mainWindow()
  if (!w || w.isDestroyed()) return
  w.webContents.send('voice:toggle')
}

/** Registers the shortcut from settings (again when it changes). Says why it couldn't. */
export function applyVoice(settings: Settings): { ok: boolean; error?: string } {
  const v = { ...DEFAULT_SETTINGS.voice, ...(settings.voice ?? {}) }
  const want = v.enabled ? v.hotkey.trim() : ''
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

export function initVoice(getMain: () => BrowserWindow | null, settings: Settings, heard: (text: string) => void) {
  mainWindow = getMain
  showHeard = heard
  ipcMain.handle('voice:transcribe', async (_e, bytes: Uint8Array) => {
    try {
      const wav = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes as ArrayBuffer)
      return { ok: true as const, ...(await transcribe(wav)) }
    } catch (err) {
      return { ok: false as const, error: err instanceof AsrError ? err.message : String((err as Error)?.message ?? err), status: err instanceof AsrError ? err.status : 0 }
    }
  })
  // macOS asks once for the microphone; elsewhere the OS settings decide.
  ipcMain.handle('voice:permission', async () => {
    if (process.platform !== 'darwin') return true
    const status = systemPreferences.getMediaAccessStatus('microphone')
    if (status === 'granted') return true
    if (status === 'denied' || status === 'restricted') return false
    return systemPreferences.askForMediaAccess('microphone').catch(() => false)
  })
  ipcMain.handle('voice:heard', (_e, text: string) => showHeard(String(text ?? '').slice(0, 400)))
  return applyVoice(settings)
}

export function disposeVoice() {
  if (registered) globalShortcut.unregister(registered)
  registered = null
}

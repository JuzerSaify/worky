import { BrowserWindow, ipcMain, systemPreferences } from 'electron'
import type { Settings } from '@shared/types'
import { AsrError, transcribe } from './deepseek/asr'

/**
 * Voice: each phrase comes here to be transcribed by DeepSeek, and what was heard shows on screen
 * next to Worky's cursor. Since 0.9.6 the voice shortcut opens Live (livebar.ts), which listens
 * from any app; the mic in a chat's composer still talks to that chat.
 */

let showHeard: (text: string) => void = () => {}

/**
 * The voice shortcut belongs to Live since 0.9.6 (it opens the Live bar, listening), so voice has
 * no global shortcut of its own any more.
 */
export function applyVoice(_settings: Settings): { ok: boolean; error?: string } {
  return { ok: true }
}

export function initVoice(getMain: () => BrowserWindow | null, settings: Settings, heard: (text: string) => void) {
  void getMain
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

export function disposeVoice() {}

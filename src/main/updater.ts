import { app } from 'electron'
import electronUpdater from 'electron-updater'
import type { UpdateState } from '@shared/types'
import { getSettings } from './settings'

/**
 * Updates from GitHub Releases (the installer's latest.yml). The installed build checks shortly
 * after launch and every six hours, downloads in the background when allowed, and installs
 * when the app quits or the user picks "Restart to update". Prerelease builds follow prereleases.
 */

const { autoUpdater } = electronUpdater
const CHECK_EVERY = 6 * 60 * 60_000

let state: UpdateState = { status: 'idle' }
let notify: (s: UpdateState) => void = () => {}
let started = false

function set(patch: Partial<UpdateState>) {
  state = { ...state, ...patch }
  notify(state)
}

function unsupportedReason(): string | null {
  if (!app.isPackaged) return 'Updates are off in development builds.'
  if (process.env.PORTABLE_EXECUTABLE_DIR) return 'The portable version doesn’t update itself. Download the new version from GitHub, or use the installer.'
  if (process.platform === 'linux' && !process.env.APPIMAGE) return 'Install updates with your package manager.'
  return null
}

export function updateState(): UpdateState {
  return state
}

export function initUpdater(onChange: (s: UpdateState) => void) {
  notify = onChange
  const reason = unsupportedReason()
  if (reason) {
    state = { status: 'unsupported', reason }
    return
  }
  if (started) return
  started = true
  autoUpdater.logger = null
  autoUpdater.allowPrerelease = app.getVersion().includes('-')
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: undefined }))
  autoUpdater.on('update-available', (info) => set({ status: 'available', version: info.version, checkedAt: Date.now() }))
  autoUpdater.on('update-not-available', () => set({ status: 'latest', version: undefined, checkedAt: Date.now() }))
  autoUpdater.on('download-progress', (p) => set({ status: 'downloading', percent: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (info) => set({ status: 'ready', version: info.version, percent: 100 }))
  autoUpdater.on('error', (err) => set({ status: 'error', error: String(err?.message ?? err).split('\n')[0].slice(0, 200), checkedAt: Date.now() }))
  setTimeout(() => void checkForUpdates(), 15_000)
  setInterval(() => void checkForUpdates(), CHECK_EVERY).unref()
}

export async function checkForUpdates(): Promise<UpdateState> {
  if (state.status === 'unsupported' || state.status === 'downloading' || state.status === 'ready') return state
  autoUpdater.autoDownload = getSettings().autoUpdate !== false
  try {
    await autoUpdater.checkForUpdates()
  } catch (err: any) {
    set({ status: 'error', error: String(err?.message ?? err).split('\n')[0].slice(0, 200), checkedAt: Date.now() })
  }
  return state
}

/** Download an update the user chose to get (when automatic downloads are off). */
export async function downloadUpdate(): Promise<void> {
  if (state.status !== 'available') return
  set({ status: 'downloading', percent: 0 })
  try {
    await autoUpdater.downloadUpdate()
  } catch (err: any) {
    set({ status: 'error', error: String(err?.message ?? err).split('\n')[0].slice(0, 200) })
  }
}

export function installUpdate() {
  if (state.status === 'ready') autoUpdater.quitAndInstall(false, true)
}

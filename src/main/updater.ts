import { app, powerMonitor, type BrowserWindow } from 'electron'
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import electronUpdater, { type UpdateInfo } from 'electron-updater'
import type { UpdateState } from '@shared/types'
import { canInstallQuietly, htmlToText, notesFromReleaseBody, parseVersion, releaseNotesFor, updateKind } from '@shared/update'
import { getSettings } from './settings'

/**
 * Updates from GitHub Releases (latest.yml + blockmap, so only changed blocks download).
 *
 * Small updates (patch releases) are silent: they download in the background and install with the
 * installer's silent mode when Worky quits, or while the person is away and no agent is working,
 * reopening Worky in the background where it was. Normal updates show what's new, ask before
 * restarting, wait for running tasks if asked to, and say what changed after the restart.
 */

const { autoUpdater } = electronUpdater
const REPO = 'JuzerSaify/worky'
const CHECK_EVERY = 4 * 60 * 60_000
const RETRY_AFTER = [10 * 60_000, 30 * 60_000, 2 * 60 * 60_000]

interface Hooks {
  /** Agent runs in progress. */
  activeRuns: () => number
  /** An approval card, browser confirmation or sign-in hand-off is waiting on the person. */
  waitingOnPerson: () => boolean
  window: () => BrowserWindow | null
}

interface Marker {
  from: string
  to: string
  quiet: boolean
  window: 'normal' | 'background' | 'minimized'
  at: number
}

let state: UpdateState = { status: 'idle' }
let notify: (s: UpdateState) => void = () => {}
let hooks: Hooks = { activeRuns: () => 0, waitingOnPerson: () => false, window: () => null }
let started = false
let retries = 0
let retryTimer: NodeJS.Timeout | null = null

const markerFile = () => join(app.getPath('userData'), 'update-pending.json')
const failedFile = () => join(app.getPath('userData'), 'update-failed.json')
const versionFile = () => join(app.getPath('userData'), 'last-version.json')

function set(patch: Partial<UpdateState>) {
  state = { ...state, ...patch }
  notify(state)
}

function readJson<T>(file: string): T | null {
  try {
    return existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as T) : null
  } catch {
    return null
  }
}

function unsupportedReason(): string | null {
  if (!app.isPackaged) return 'Updates are off in development builds.'
  if (process.env.PORTABLE_EXECUTABLE_DIR) return 'The portable version doesn’t update itself. Download the new version from GitHub, or use the installer.'
  if (process.platform === 'linux' && !process.env.APPIMAGE) return 'Install updates with your package manager.'
  return null
}

/** How the window should open on this launch: in the background after a quiet update. */
export function startupWindowMode(): Marker['window'] {
  const m = readJson<Marker>(markerFile())
  if (!m || Date.now() - m.at > 15 * 60_000 || m.to !== app.getVersion()) return 'normal'
  return m.window
}

export function updateState(): UpdateState {
  return state
}

/** The notes for a version: the bundled changelog for this build, else the GitHub release. */
export async function releaseNotes(version: string, fallback?: UpdateInfo['releaseNotes']): Promise<string | undefined> {
  if (version === app.getVersion()) {
    for (const dir of [app.getAppPath(), process.cwd()]) {
      try {
        const notes = releaseNotesFor(readFileSync(join(dir, 'CHANGELOG.md'), 'utf8'), version)
        if (notes) return notes
      } catch {
        /* not bundled here */
      }
    }
  }
  try {
    const r = await fetch(`https://api.github.com/repos/${REPO}/releases/tags/v${version}`, {
      headers: { accept: 'application/vnd.github+json', 'user-agent': 'Worky-Updater' },
      signal: AbortSignal.timeout(8000)
    })
    if (r.ok) {
      const notes = notesFromReleaseBody(((await r.json()) as { body?: string }).body)
      if (notes) return notes
    }
  } catch {
    /* offline: fall back to the feed's notes */
  }
  if (typeof fallback === 'string') return notesFromReleaseBody(htmlToText(fallback)) ?? undefined
  if (Array.isArray(fallback)) return fallback.map((n) => htmlToText(n.note ?? '')).filter(Boolean).join('\n\n') || undefined
  return undefined
}

/** What happened since the last launch: an update that installed (or one that didn't). */
function readLastUpdate() {
  const now = app.getVersion()
  const last = readJson<{ version: string }>(versionFile())?.version
  try {
    writeFileSync(versionFile(), JSON.stringify({ version: now }))
  } catch {
    /* read-only data folder */
  }
  const m = readJson<Marker>(markerFile())
  if (!m) {
    // Installed on quit (or by hand): still say what's new after a normal update.
    if (last && last !== now && updateKind(last, now) === 'normal' && isNewer(now, last)) {
      state = { ...state, justUpdated: { from: last, to: now, quiet: false } }
      void releaseNotes(now).then((notes) => notes && state.justUpdated && set({ justUpdated: { ...state.justUpdated, notes } }))
    }
    return
  }
  rmSync(markerFile(), { force: true })
  if (m.to === app.getVersion()) {
    rmSync(failedFile(), { force: true })
    // A quiet (small) update stays quiet; a normal one says what changed.
    state = { ...state, justUpdated: { from: m.from, to: m.to, quiet: m.quiet } }
    if (!m.quiet) void releaseNotes(m.to).then((notes) => notes && state.justUpdated && set({ justUpdated: { ...state.justUpdated, notes } }))
  } else if (m.from === app.getVersion()) {
    // Still on the old version: the installer didn't finish. Don't try this one silently again.
    writeFileSync(failedFile(), JSON.stringify({ version: m.to, at: Date.now() }))
    state = { ...state, error: `Worky ${m.to} didn’t finish installing. It will try again when you quit Worky.` }
  }
}

function isNewer(a: string, b: string): boolean {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) return false
  const d = x.major - y.major || x.minor - y.minor || x.patch - y.patch
  return d ? d > 0 : Boolean(y.pre && !x.pre)
}

function failedBefore(version?: string): boolean {
  return Boolean(version) && readJson<{ version: string }>(failedFile())?.version === version
}

function sizeOf(info: UpdateInfo): number | undefined {
  const files = info.files ?? []
  const exe = files.find((f) => /\.exe$|\.AppImage$|\.dmg$|\.zip$/i.test(f.url)) ?? files[0]
  return exe?.size
}

function scheduleRetry() {
  if (retryTimer) clearTimeout(retryTimer)
  const wait = RETRY_AFTER[Math.min(retries, RETRY_AFTER.length - 1)]
  retries++
  retryTimer = setTimeout(() => void checkForUpdates(), wait)
  retryTimer.unref?.()
}

const errText = (err: unknown) => String((err as Error)?.message ?? err).split('\n')[0].slice(0, 200)

export function initUpdater(onChange: (s: UpdateState) => void, h: Hooks) {
  notify = onChange
  hooks = h
  readLastUpdate()
  // Development only: WORKY_FAKE_UPDATE=0.6.1 (small) or 0.7.0 (normal) walks the update flow
  // without a packaged build, so its screens can be checked.
  const fake = !app.isPackaged ? process.env.WORKY_FAKE_UPDATE : undefined
  if (fake) return simulate(fake)
  const reason = unsupportedReason()
  if (reason) {
    state = { ...state, status: 'unsupported', reason }
    return
  }
  if (started) return
  started = true
  autoUpdater.logger = null
  autoUpdater.autoInstallOnAppQuit = true // silent installer on quit
  configureChannel()
  autoUpdater.on('checking-for-update', () => set({ status: 'checking', error: undefined }))
  autoUpdater.on('update-available', (info) => {
    retries = 0
    const kind = updateKind(app.getVersion(), info.version)
    set({ status: 'available', version: info.version, kind, total: sizeOf(info), notes: undefined, checkedAt: Date.now() })
    void releaseNotes(info.version, info.releaseNotes).then((notes) => notes && state.version === info.version && set({ notes }))
  })
  autoUpdater.on('update-not-available', () => {
    retries = 0
    set({ status: 'latest', version: undefined, kind: undefined, notes: undefined, checkedAt: Date.now() })
  })
  autoUpdater.on('download-progress', (p) =>
    set({ status: 'downloading', percent: Math.round(p.percent), transferred: p.transferred, total: p.total, bytesPerSecond: p.bytesPerSecond })
  )
  autoUpdater.on('update-downloaded', (info) => set({ status: 'ready', version: info.version, kind: updateKind(app.getVersion(), info.version), percent: 100 }))
  autoUpdater.on('error', (err) => {
    // A failed download keeps the offer; a failed check is retried with backoff.
    set({ status: state.status === 'downloading' ? 'available' : 'error', error: errText(err), checkedAt: Date.now() })
    scheduleRetry()
  })
  setTimeout(() => void checkForUpdates(), 10_000)
  setInterval(() => void checkForUpdates(), CHECK_EVERY).unref()
  // Back from sleep: check if it's been a while.
  powerMonitor.on('resume', () => {
    if (!state.checkedAt || Date.now() - state.checkedAt > 60 * 60_000) setTimeout(() => void checkForUpdates(), 20_000)
  })
  // Small updates install while the person is away; a restart someone asked for waits for tasks.
  setInterval(tick, 60_000).unref()
}

function configureChannel() {
  autoUpdater.allowPrerelease = getSettings().updateChannel === 'beta' || app.getVersion().includes('-')
  autoUpdater.allowDowngrade = false
}

function tick() {
  if (state.status !== 'ready') return
  const busy = hooks.activeRuns() > 0 || hooks.waitingOnPerson()
  if (state.waiting) {
    if (!busy) installNow(false)
    return
  }
  const win = hooks.window()
  const quiet = canInstallQuietly({
    kind: state.kind,
    silentOn: getSettings().silentUpdates !== false,
    activeRuns: hooks.activeRuns(),
    waitingOnPerson: hooks.waitingOnPerson(),
    idleSeconds: powerMonitor.getSystemIdleTime(),
    locked: powerMonitor.getSystemIdleState(60) === 'locked',
    minimized: Boolean(win?.isMinimized() || (win && !win.isVisible())),
    failedBefore: failedBefore(state.version)
  })
  if (quiet) installNow(true)
}

export async function checkForUpdates(): Promise<UpdateState> {
  if (state.status === 'unsupported' || state.status === 'downloading' || state.status === 'ready' || state.status === 'checking') return state
  configureChannel()
  autoUpdater.autoDownload = getSettings().autoUpdate !== false
  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    set({ status: 'error', error: errText(err), checkedAt: Date.now() })
    scheduleRetry()
  }
  return state
}

/** The person switched channel or turned automatic downloads on: look again now. */
export function settingsChanged() {
  if (state.status === 'unsupported' || state.status === 'downloading' || state.status === 'ready') return
  void checkForUpdates()
}

/** Download an update the person chose to get (when automatic downloads are off). */
export async function downloadUpdate(): Promise<void> {
  if (state.status !== 'available') return
  set({ status: 'downloading', percent: 0, error: undefined })
  try {
    await autoUpdater.downloadUpdate()
  } catch (err) {
    set({ status: 'available', error: errText(err) })
  }
}

/**
 * Restart into the downloaded version. With agents still working, wait for them unless the
 * person chose to restart anyway.
 */
export function installUpdate(opts: { force?: boolean } = {}): UpdateState {
  if (state.status !== 'ready') return state
  if (!opts.force && (hooks.activeRuns() > 0 || hooks.waitingOnPerson())) {
    set({ waiting: true })
    return state
  }
  installNow(false)
  return state
}

export function cancelWaiting() {
  if (state.waiting) set({ waiting: false })
}

/** The person has seen "what's new". */
export function seenUpdate() {
  if (state.justUpdated) set({ justUpdated: undefined })
}

function installNow(quiet: boolean) {
  if (!app.isPackaged) {
    console.log(`[updater] would install ${state.version} (${quiet ? 'quietly' : 'restart'}) in a packaged build`)
    return set({ waiting: false })
  }
  const win = hooks.window()
  const marker: Marker = {
    from: app.getVersion(),
    to: state.version ?? '',
    quiet,
    window: !quiet ? 'normal' : win?.isMinimized() || (win && !win.isVisible()) ? 'minimized' : 'background',
    at: Date.now()
  }
  try {
    writeFileSync(markerFile(), JSON.stringify(marker))
  } catch {
    /* the update still installs; it just won't reopen in the background */
  }
  // Silent installer (no setup wizard), then start the new version.
  setImmediate(() => autoUpdater.quitAndInstall(true, true))
}

function simulate(version: string) {
  const kind = updateKind(app.getVersion(), version)
  const total = 98_400_000
  setTimeout(() => {
    set({ status: 'available', version, kind, total, checkedAt: Date.now() })
    void releaseNotes(app.getVersion()).then((notes) => set({ notes: notes ?? 'Fixes and improvements.' }))
    let got = 0
    const tick = setInterval(() => {
      got = Math.min(total, got + 9_800_000)
      set({ status: 'downloading', transferred: got, total, bytesPerSecond: 9_800_000, percent: Math.round((got / total) * 100) })
      if (got >= total) {
        clearInterval(tick)
        set({ status: 'ready', percent: 100 })
      }
    }, Number(process.env.WORKY_FAKE_UPDATE_STEP ?? 400))
  }, 1500)
}

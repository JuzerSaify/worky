import { app, type BrowserWindow } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { homedir, release, userInfo } from 'node:os'
import { join } from 'node:path'
import { osLabel, redact, type CrashRecord, type DiagnosticsSnapshot, type ErrorNote } from '@shared/diagnostics'
import { getSettings } from './settings'

/**
 * Crashes and recent errors, kept on this computer for problem reports. Nothing leaves it unless
 * the person reads the report and chooses to open or copy it.
 */

interface Saved {
  crashes: CrashRecord[]
  errors: ErrorNote[]
}

const MAX_CRASHES = 20
const MAX_ERRORS = 40

let saved: Saved = { crashes: [], errors: [] }
let loaded = false
let onCrash: (c: CrashRecord) => void = () => {}

const file = () => join(app.getPath('userData'), 'diagnostics.json')
const who = () => {
  let user: string | undefined
  try {
    user = userInfo().username
  } catch {
    /* no user name */
  }
  return { home: homedir(), user }
}
const clean = (s: string) => redact(s, who())

/** Text the window wants to put in a report, with this computer's user name and home folder taken out. */
export const redactLocal = (s: string) => clean(s).slice(0, 20_000)

function load() {
  if (loaded) return
  loaded = true
  try {
    if (existsSync(file())) {
      const j = JSON.parse(readFileSync(file(), 'utf8'))
      saved = { crashes: Array.isArray(j?.crashes) ? j.crashes : [], errors: Array.isArray(j?.errors) ? j.errors : [] }
    }
  } catch {
    /* start fresh */
  }
}

let timer: ReturnType<typeof setTimeout> | null = null
function persist(now = false) {
  const write = () => {
    timer = null
    saved.crashes = saved.crashes.slice(-MAX_CRASHES)
    saved.errors = saved.errors.slice(-MAX_ERRORS)
    const tmp = file() + '.tmp'
    return writeFile(tmp, JSON.stringify(saved))
      .then(() => rename(tmp, file()))
      .catch(() => {})
  }
  if (now) return void write()
  if (!timer) timer = setTimeout(write, 1000)
}

/** A run failed or something went wrong: remembered (redacted) for the next problem report. */
export function noteError(source: string, message: string) {
  load()
  const text = clean(String(message ?? '')).slice(0, 600)
  const last = saved.errors[saved.errors.length - 1]
  if (last && last.message === text && last.source === source) return
  saved.errors.push({ at: Date.now(), source, message: text })
  persist()
}

export function recordCrash(kind: CrashRecord['kind'], message: string, stack?: string) {
  load()
  const c: CrashRecord = {
    id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    at: Date.now(),
    kind,
    message: clean(message).slice(0, 600),
    stack: stack ? clean(stack).slice(0, 4000) : undefined,
    version: app.getVersion()
  }
  saved.crashes.push(c)
  persist(true)
  onCrash(c)
}

/** Crashes the person hasn't been told about yet. */
export function unseenCrashes(): CrashRecord[] {
  load()
  return saved.crashes.filter((c) => !c.seen)
}

export function markCrashesSeen() {
  load()
  for (const c of saved.crashes) c.seen = true
  persist()
}

export function diagnosticsSnapshot(): DiagnosticsSnapshot {
  load()
  const s = getSettings()
  const mac = process.platform === 'darwin' ? (process as NodeJS.Process & { getSystemVersion?: () => string }).getSystemVersion?.() : undefined
  return {
    version: app.getVersion(),
    electron: process.versions.electron,
    os: osLabel(process.platform, release(), mac),
    arch: process.arch,
    locale: app.getLocale(),
    settings: {
      Model: s.deepseek?.model ?? 'auto',
      Effort: s.effort,
      Permissions: s.autonomy,
      'Plan first': s.deepseek?.planFirst ?? 'auto',
      'Computer use': s.computerUse?.enabled === false ? 'off' : 'on',
      'Custom API endpoint': s.deepseek?.baseUrl && !/^https:\/\/api\.deepseek\.com\/?$/.test(s.deepseek.baseUrl) ? 'yes' : 'no'
    },
    errors: saved.errors.slice(-10),
    crashes: saved.crashes.slice(-3)
  }
}

/**
 * Watches for crashes: errors nothing caught in the main process, a window's page dying or
 * freezing, and helper processes (GPU, network) crashing. A dead page is reloaded.
 */
export function initDiagnostics(notify: (c: CrashRecord) => void) {
  load()
  onCrash = notify
  process.on('uncaughtException', (err) => {
    console.error(err)
    recordCrash('main', err?.message ?? String(err), err?.stack)
  })
  process.on('unhandledRejection', (reason) => {
    console.error(reason)
    noteError('main', reason instanceof Error ? reason.message : String(reason))
  })
  app.on('render-process-gone', (_e, contents, details) => {
    if (details.reason === 'clean-exit') return
    recordCrash('window', `The window's page ${details.reason === 'oom' ? 'ran out of memory' : details.reason === 'killed' ? 'was ended' : 'crashed'} (${details.reason}, exit code ${details.exitCode}).`)
    // Bring the window back rather than leaving it blank.
    if (!contents.isDestroyed()) setTimeout(() => !contents.isDestroyed() && contents.reload(), 500)
  })
  app.on('child-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit' || details.reason === 'killed') return
    recordCrash('process', `${details.name ?? details.type} process ${details.reason} (exit code ${details.exitCode}).`)
  })
}

/** A window that stops responding for a while counts as a problem worth reporting. */
export function watchWindow(win: BrowserWindow) {
  let since = 0
  win.on('unresponsive', () => {
    since = Date.now()
  })
  win.on('responsive', () => {
    if (since && Date.now() - since > 5_000) noteError('window', `The window stopped responding for ${Math.round((Date.now() - since) / 1000)} s.`)
    since = 0
  })
}

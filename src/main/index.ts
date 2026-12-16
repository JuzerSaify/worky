import { app, BrowserWindow, powerMonitor, ipcMain, dialog, shell, nativeImage, nativeTheme, Menu, Notification, session, desktopCapturer, globalShortcut, screen, clipboard, type WebContents } from 'electron'
import { applyQuickAsk, disposeQuickAsk, initQuickAsk } from './quickask'
import { applyVoice, disposeVoice, initVoice } from './voice'
import { applyLive, disposeLive, initLive, liveEvent, liveTyping, openLive } from './livebar'
import { join, isAbsolute, resolve } from 'node:path'
import { existsSync, statSync, readFileSync, mkdirSync, readdirSync, openSync, readSync, closeSync } from 'node:fs'
import { writeFile, rename } from 'node:fs/promises'
import { ARTIFACT_TYPES, type AppInfo, type Attachment, type ApprovalAnswer, type ArtifactType, type RunRequest, type Settings, type ThemePref } from '@shared/types'
import { getSettings, updateSettings, resetSettings } from './settings'
import { clearDeepSeekKey, getDeepSeekKey, hasDeepSeekKey, keyHint, setDeepSeekKey } from './deepseek/key'
import { keyHintOf, looksLikeDeepSeekKey } from '@shared/balance'
import { DeepSeekError, getBalance, verifyKey } from './deepseek/api'
import { redactLocal, diagnosticsSnapshot, initDiagnostics, markCrashesSeen, noteError, unseenCrashes, watchWindow } from './diagnostics'
import { proactiveBrief } from './proactive'
import { diffFile, initCheckpoints, undoRun } from './checkpoints'
import { cancelWaiting, checkForUpdates, downloadUpdate, initUpdater, installUpdate, releaseNotes, seenUpdate, settingsChanged, startupWindowMode, updateState } from './updater'
import { BrowserController } from './browser/controller'
import { Toolkit } from './agent/toolkit'
import { activeRunCount, browserForRun, computerForRun, confirmForRun, cancelAll, cancelRun, cwdForRun, endLive, labelForRun, liveThread, sendForRun, setThreadEffort, startRun, steerThread, threadForRun } from './agent/runner'
import { ComputerController } from './computer/controller'
import { artifactFromArgs } from './artifacts/tool'
import { initArtifactProtocol, registerArtifactScheme, serveArtifact } from './artifacts/protocol'
import { answerApproval, anyPendingApproval } from './agent/approvals'
import { blockedBy } from './browser/guard'
import type { ApprovalRequest, EffortLevel } from '@shared/types'
import { initUsage, usageSnapshot } from './usage'
import { editMemory, forget, forgetAll, initMemory, remember, snapshot as memorySnapshot } from './memory'
import { discoverSkills } from './skills'
import { gitBranch, searchFiles } from './files'
import { homedir } from 'node:os'
import { addCustom, cancel as cancelConnect, connect, disconnect, initConnectors, removeCustom, setEnabled, shutdownConnectors, snapshot as connectorSnapshot, test as testConnector } from './connectors'
import { isDocument, readDocument } from './agent/documents'
import { ASK_BUTTONS, askAnswer, bringToFront, decideClose } from './lifecycle'
import { destroyTray, showTray } from './tray'
import appIcon from '../../build/icon.png?asset'

let win: BrowserWindow | null = null
const browser = new BrowserController(() => win)
browser.setGuard({
  blockedSites: () => getSettings().blockedSites ?? [],
  confirmEnabled: () => getSettings().browserConfirm !== false,
  confirm: (runId, request) => confirmForRun(runId, request, (r) => notifyApproval(runId, r)),
  handoff: (runId, request) => confirmForRun(runId, { ...request, kind: 'handoff' }, (r) => notifyApproval(runId, r))
})

/** The user may be in another app while a long run waits on them. */
function notifyApproval(runId: string, request: ApprovalRequest) {
  if (!win || win.isFocused() || !Notification.isSupported()) return
  const n = new Notification({ title: `${labelForRun(runId)} needs your OK`, body: `${request.title}: ${request.detail.split('\n')[0].slice(0, 120)}` })
  n.on('click', () => {
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  n.show()
}
/** Computer use: the agent sees the screen and uses the mouse and keyboard, with the user's OK. */
const computer = new ComputerController({
  window: () => win,
  enabled: () => getSettings().computerUse?.enabled !== false,
  stepAside: () => getSettings().computerUse?.stepAside !== false,
  confirmRisky: () => getSettings().computerUse?.confirmRisky !== false,
  label: labelForRun,
  threadFor: threadForRun,
  confirm: (runId, request) => confirmForRun(runId, { ...request, kind: 'computer' }, (r) => notifyApproval(runId, r)),
  stop: (runId) => void cancelRun(runId),
  mouseSpeed: () => getSettings().computerUse?.mouseSpeed ?? 'normal',
  typing: liveTyping
})

// End-to-end tests drive the controller directly.
if (process.env.WORKY_E2E === '1') (globalThis as any).__workyComputer = computer

const toolkit = new Toolkit(browser, {
  labelForRun,
  browserForRun,
  computerForRun,
  async callWorkyTool(name: string, args: any, runId: string) {
    const reply = (text: string, isError = false) => ({ content: [{ type: 'text' as const, text }], isError })
    if (name === 'worky_open_file') {
      const raw = String(args.path ?? '')
      if (!raw) return reply('path is required', true)
      const file = isAbsolute(raw) ? raw : resolve(cwdForRun(runId), raw)
      if (!existsSync(file)) return reply(`File not found: ${file}`, true)
      win?.webContents.send('panel:open-file', file)
      return reply(`Showing ${file} in the Files panel.`)
    }
    if (name === 'worky_artifact') {
      const artifact = artifactFromArgs(args ?? {}, cwdForRun(runId))
      if ('error' in artifact) return reply(artifact.error, true)
      if (!sendForRun(runId, { type: 'artifact', runId, artifact })) return reply('This run has ended.', true)
      return reply(`Published “${artifact.title}” (${artifact.type}, id "${artifact.id}") to the user's Artifacts panel. Reuse the id to publish a new version.`)
    }
    if (name === 'worky_remember') {
      const settings = getSettings()
      if (settings.memory?.enabled === false || settings.memory?.autoSave === false) return reply('Memory saving is turned off in Worky settings, so nothing was saved.')
      const scope = args.scope === 'project' ? 'project' : 'global'
      const project = cwdForRun(runId)
      const hasProject = Boolean(project) && project !== homedir()
      const res = remember(String(args.text ?? ''), scope === 'project' && hasProject ? 'project' : 'global', { project: hasProject ? project : null, source: 'agent' })
      if (res.error) return reply(res.error, true)
      return reply(res.updated ? 'Already in memory; refreshed it.' : `Saved to ${scope === 'project' && hasProject ? 'project' : 'user'} memory.`)
    }
    if (name === 'worky_notify') {
      if (!Notification.isSupported()) return reply('Notifications are not supported on this system.')
      new Notification({ title: String(args.title ?? 'Worky'), body: String(args.message ?? '') }).show()
      return reply('Notification sent.')
    }
    return reply(`Unknown tool ${name}`, true)
  }
}, computer)

const AGENT_PARTITION = 'persist:worky-agent'
const isMac = process.platform === 'darwin'

// Title bar overlay (Windows): matches the canvas token in each theme.
const CHROME = {
  light: { bg: '#fdfdfe', symbol: '#3b3d41' },
  dark: { bg: '#131416', symbol: '#c9cbcf' }
}

function effectiveDark(pref: ThemePref): boolean {
  return pref === 'dark' || (pref === 'system' && nativeTheme.shouldUseDarkColors)
}

function applyTheme(pref: ThemePref) {
  nativeTheme.themeSource = pref
  if (!win || win.isDestroyed()) return
  const c = effectiveDark(pref) ? CHROME.dark : CHROME.light
  win.setBackgroundColor(c.bg)
  if (!isMac) {
    try {
      win.setTitleBarOverlay({ color: c.bg, symbolColor: c.symbol, height: 48 })
    } catch {
      /* overlay unsupported on this platform */
    }
  }
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp)$/i

/** A small JPEG preview of an image file, or undefined when it can't be read. */
function thumbnail(path: string): string | undefined {
  try {
    const img = nativeImage.createFromPath(path)
    if (img.isEmpty()) return undefined
    const { width, height } = img.getSize()
    const scale = Math.min(1, 480 / Math.max(width, height))
    const small = scale < 1 ? img.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'good' }) : img
    return 'data:image/jpeg;base64,' + small.toJPEG(82).toString('base64')
  } catch {
    return undefined
  }
}

function describeAttachment(path: string): Attachment {
  const name = path.split(/[\\/]/).pop() || path
  const image = IMAGE_EXT.test(path)
  return { path, name, image, thumb: image ? thumbnail(path) : undefined }
}

/** Save a pasted image (a screenshot from the clipboard) so agents can open it by path. */
async function saveImage(bytes: Uint8Array, ext: string): Promise<Attachment> {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength > 25 * 1024 * 1024) throw new Error('That image is too large (25 MB at most).')
  const dir = join(app.getPath('userData'), 'attachments')
  mkdirSync(dir, { recursive: true })
  const safe = /^(png|jpe?g|gif|webp)$/i.test(ext) ? ext.toLowerCase() : 'png'
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)
  const path = join(dir, `pasted-${stamp}-${Math.random().toString(36).slice(2, 6)}.${safe}`)
  await writeFile(path, Buffer.from(bytes))
  return { ...describeAttachment(path), name: `Pasted image.${safe}` }
}

/** Preferences that live in the main process: interface size, spell check, open at sign-in. */
function applyPrefs(prefs: Settings['prefs'], changed?: Partial<Settings['prefs']>) {
  if (win && !win.isDestroyed()) {
    win.webContents.setZoomFactor(Math.min(1.5, Math.max(0.75, prefs.zoom || 1)))
    win.webContents.session.setSpellCheckerEnabled(prefs.spellcheck !== false)
  }
  // Only an installed build registers itself; a development build would register Electron.
  if (app.isPackaged && (!changed || 'launchAtLogin' in changed)) app.setLoginItemSettings({ openAtLogin: prefs.launchAtLogin === true })
}

function notifyFinished(req: RunRequest, status: string, agent: string) {
  const when = getSettings().prefs?.notify ?? 'background'
  if (when === 'off' || !win || win.isDestroyed() || !Notification.isSupported()) return
  if (when === 'background' && win.isFocused()) return
  const task = req.prompt.replace(/\s+/g, ' ').trim()
  const n = new Notification({
    title: status === 'error' ? `${agent} stopped with an error` : `${agent} finished`,
    body: task.length > 110 ? task.slice(0, 107) + '…' : task,
    silent: false
  })
  n.on('click', () => void showMain())
  n.show()
}

let quickStatus: { ok: boolean; error?: string } = { ok: true }
let voiceStatus: { ok: boolean; error?: string } = { ok: true }
let liveStatus: { ok: boolean; error?: string } = { ok: true }

/** Set once Worky is really quitting, so closing the window no longer hides it. */
let quitting = false

/** Show and focus the main window, making a new one if it was closed. Every way back into Worky uses this. */
function showMain(): BrowserWindow {
  return bringToFront(win, () => createWindow())
}

const trayActions = {
  open: () => void showMain(),
  newChat: () => showMain().webContents.send('app:shortcut', 'new-chat'),
  live: () => openLive({ listen: getSettings().live?.listen !== false }),
  quit: () => app.quit()
}

/** The tray icon is there whenever closing keeps Worky running in it, so there's always a visible way back and a way to quit. */
function syncTray() {
  if (isMac) return
  if (getSettings().prefs?.onClose === 'tray') showTray(trayActions)
  else if (!win || win.isVisible()) destroyTray()
}

function hideToTray(w: BrowserWindow) {
  showTray(trayActions)
  w.hide()
  // Say once where Worky went, so it doesn't look like it quit.
  if (getSettings().prefs?.trayHintShown) return
  updateSettings({ prefs: { ...getSettings().prefs, trayHintShown: true } })
  if (!Notification.isSupported()) return
  const n = new Notification({ title: 'Worky is still running', body: 'It’s in the tray by the clock. Click its icon to open Worky, or right-click it to quit.', silent: true })
  n.on('click', () => void showMain())
  n.show()
}

function onCloseRequest(e: Electron.Event, w: BrowserWindow) {
  const decision = decideClose({ quitting, mac: isMac, mode: getSettings().prefs?.onClose, activeRuns: activeRunCount() })
  if (decision === 'close') return
  e.preventDefault()
  if (decision === 'hide') {
    // macOS: leave full screen first, or hiding leaves a black space behind.
    if (w.isFullScreen()) {
      w.once('leave-full-screen', () => w.hide())
      w.setFullScreen(false)
    } else w.hide()
  } else if (decision === 'tray') hideToTray(w)
  else if (decision === 'quit') app.quit()
  else {
    const n = activeRunCount()
    void dialog
      .showMessageBox(w, {
        type: 'question',
        buttons: [...ASK_BUTTONS],
        defaultId: 1,
        cancelId: 2,
        noLink: true,
        title: 'Worky',
        message: n === 1 ? 'Worky is still working on a task' : `Worky is still working on ${n} tasks`,
        detail: 'Quitting stops it now. Keep Worky running in the tray to let it finish; click the tray icon to come back.'
      })
      .then(({ response }) => {
        const a = askAnswer(response)
        if (a === 'quit') app.quit()
        else if (a === 'tray' && !w.isDestroyed()) hideToTray(w)
      })
  }
}

function createWindow(startup = false): BrowserWindow {
  const settings = getSettings()
  const c = effectiveDark(settings.theme) ? CHROME.dark : CHROME.light
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 980,
    minHeight: 640,
    show: false,
    title: 'Worky',
    backgroundColor: c.bg,
    titleBarStyle: 'hidden',
    ...(isMac
      ? { trafficLightPosition: { x: 16, y: 17 } }
      : { titleBarOverlay: { color: c.bg, symbolColor: c.symbol, height: 48 } }),
    ...(isMac ? {} : { icon: appIcon }),
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webviewTag: true,
      spellcheck: true
    }
  })
  const w = win
  watchWindow(w)
  w.on('close', (e) => onCloseRequest(e, w))
  // Windows is signing out or shutting down: quit instead of hiding.
  w.on('session-end', () => {
    quitting = true
  })

  // After a quiet update, reopen the way Worky was left: minimized, or shown without taking focus.
  const mode = startup ? startupWindowMode() : 'normal'
  win.webContents.on('did-finish-load', () => applyPrefs(getSettings().prefs, {}))
  win.once('ready-to-show', () => {
    if (mode === 'minimized') win?.minimize()
    else if (mode === 'background') win?.showInactive()
    else win?.show()
  })

  // App shortcuts are routed from main: Chromium reserves some (Ctrl/Cmd+N) before the page sees them.
  const SHORTCUTS: Record<string, string> = { n: 'new-chat', k: 'palette', b: 'sidebar', j: 'panel', ',': 'settings', '/': 'shortcuts' }
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown' || !(input.control || input.meta) || input.alt || input.shift) return
    const action = SHORTCUTS[input.key.toLowerCase()]
    if (!action) return
    e.preventDefault()
    win?.webContents.send('app:shortcut', action)
  })
  w.on('closed', () => {
    if (win === w) win = null
  })

  // External links from the app UI open in the user's default browser.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url)
    return { action: 'deny' }
  })
  win.webContents.on('will-navigate', (e, url) => {
    const devUrl = process.env.ELECTRON_RENDERER_URL
    if (devUrl && url.startsWith(devUrl)) return
    if (url.startsWith('file:')) return
    e.preventDefault()
    if (/^https?:/i.test(url)) shell.openExternal(url)
  })

  // Lock down the agent browser <webview>: no node, no preload, isolated persistent profile.
  win.webContents.on('will-attach-webview', (_e, prefs, params) => {
    delete (prefs as any).preload
    prefs.nodeIntegration = false
    prefs.contextIsolation = true
    prefs.sandbox = true
    params.partition = AGENT_PARTITION
  })

  if (process.env.ELECTRON_RENDERER_URL) w.loadURL(process.env.ELECTRON_RENDERER_URL)
  else w.loadFile(join(__dirname, '../renderer/index.html'))
  return w
}

function guardWebview(contents: WebContents) {
  if (contents.getType() !== 'webview') return
  // Sites the user blocked stay blocked, however the page gets there (links, redirects, scripts).
  const blocked = (url: string) => {
    const site = blockedBy(url, getSettings().blockedSites ?? [])
    if (site) {
      browser.noteBlocked(site)
      win?.webContents.send('browser:blocked', site)
    }
    return site
  }
  const guard = (e: Electron.Event, url: string) => {
    if (blocked(url)) e.preventDefault()
  }
  contents.on('will-navigate', guard)
  contents.on('will-redirect', guard)
  // Popups and target=_blank links stay inside the agent browser.
  contents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url) && !blocked(url)) contents.loadURL(url)
    return { action: 'deny' }
  })
}

function registerIpc() {
  ipcMain.handle('settings:get', () => getSettings())
  ipcMain.handle('settings:update', (_e, patch: Partial<Settings>) => {
    const next = updateSettings(patch)
    if (patch.theme) applyTheme(next.theme)
    if (patch.prefs) applyPrefs(next.prefs, patch.prefs)
    if (patch.prefs && 'onClose' in patch.prefs) syncTray()
    if (patch.updateChannel !== undefined || patch.autoUpdate === true) settingsChanged()
    if (patch.quickAsk) quickStatus = applyQuickAsk(next)
    if (patch.voice) voiceStatus = applyVoice(next)
    if (patch.live) liveStatus = applyLive(next)
    return next
  })
  ipcMain.handle('settings:reset', () => {
    const next = resetSettings()
    applyTheme(next.theme)
    quickStatus = applyQuickAsk(next)
    voiceStatus = applyVoice(next)
    liveStatus = applyLive(next)
    return next
  })

  ipcMain.handle('checkpoint:diff', (_e, runId: string, path: string) => diffFile(String(runId), String(path)))
  ipcMain.handle('checkpoint:undo', (_e, runId: string, opts?: { paths?: string[]; force?: boolean }) =>
    undoRun(String(runId), { paths: Array.isArray(opts?.paths) ? opts!.paths.map(String) : undefined, force: Boolean(opts?.force) })
  )
  ipcMain.handle('agent:run', (e, req: RunRequest) => {
    const sender = e.sender
    void startRun(
      req,
      (event) => {
        if (!sender.isDestroyed()) sender.send('agent:event', event)
        // Failures are remembered (redacted, on this computer) for the next problem report.
        if (event.type === 'error') noteError(event.code ?? 'run', event.message)
        if (req.live) {
          // Live: the bar follows the session; the computer is given back only when it ends.
          liveEvent(event)
          if (event.type === 'live' && event.state === 'ended') computer.end(req.runId)
          return
        }
        // The run is over: give the computer back (overlay off, Worky restored).
        if (event.type === 'done') computer.end(req.runId)
        // A long run that ends while Worky is in the background gets a desktop notification.
        if (event.type === 'done' && event.durationMs > 20_000 && event.status !== 'canceled') notifyFinished(req, event.status, labelForRun(req.runId))
      },
      toolkit
    )
    return true
  })
  ipcMain.handle('agent:cancel', (_e, runId: string) => cancelRun(runId))
  // The effort control changed while a task runs in this chat: its next step uses the new level.
  ipcMain.handle('agent:setEffort', (_e, threadId: string, effort: EffortLevel) => setThreadEffort(String(threadId), effort))
  ipcMain.handle('agent:steer', (_e, threadId: string, text: string) => steerThread(String(threadId), String(text ?? '')))
  // DeepSeek: the key is checked against the API, then sealed in the keychain; the UI only sees a hint.
  const pushStatus = () => {
    if (win && !win.isDestroyed()) win.webContents.send('deepseek:changed', { hasKey: hasDeepSeekKey(), hint: keyHint() })
  }
  // Problem reports: the window reads a redacted summary and the crashes it hasn't shown yet.
  ipcMain.handle('diagnostics:snapshot', () => diagnosticsSnapshot())
  ipcMain.handle('diagnostics:pending', () => (getSettings().prefs?.crashPrompt === false ? [] : unseenCrashes()))
  ipcMain.handle('diagnostics:seen', () => markCrashesSeen())
  ipcMain.handle('diagnostics:redact', (_e, text: unknown) => redactLocal(String(text ?? '')))
  let pageErrors = 0
  setInterval(() => (pageErrors = 0), 60_000).unref?.()
  ipcMain.on('diagnostics:pageError', (_e, message: unknown) => {
    if (++pageErrors <= 5) noteError('window', String(message ?? '').slice(0, 600))
  })
  ipcMain.handle('deepseek:status', () => ({ hasKey: hasDeepSeekKey(), hint: keyHint() }))
  const connectKey = async (key: string) => {
    const k = String(key ?? '').trim()
    if (!/^[\x21-\x7e]{8,200}$/.test(k)) return { ok: false, error: 'That doesn’t look like an API key. DeepSeek keys start with sk-.' }
    try {
      const models = await verifyKey(k)
      setDeepSeekKey(k)
      pushStatus()
      // The balance tells the person whether they still need to top up; it's fine if it's unknown.
      const balance = await getBalance(k).catch(() => null)
      return { ok: true, models, balance }
    } catch (err) {
      const kind = err instanceof DeepSeekError ? err.kind : 'network'
      return { ok: false, kind, error: err instanceof DeepSeekError ? err.message : String((err as Error)?.message ?? err) }
    }
  }
  ipcMain.handle('deepseek:setKey', (_e, key: string) => connectKey(key))
  ipcMain.handle('deepseek:balance', async () => {
    try {
      return { ok: true, balance: await getBalance() }
    } catch (err) {
      return { ok: false, kind: err instanceof DeepSeekError ? err.kind : 'network', error: String((err as Error)?.message ?? err) }
    }
  })
  // A key copied from DeepSeek's site: the window learns only that there is one and its hint,
  // and the key itself goes from the clipboard to the keychain without passing through the page.
  ipcMain.handle('deepseek:clipboard', async () => {
    const text = String(await clipboard.readText()).trim()
    return looksLikeDeepSeekKey(text) && text !== getDeepSeekKey() ? { found: true, hint: keyHintOf(text) } : { found: false }
  })
  ipcMain.handle('deepseek:useClipboard', async () => {
    const text = String(await clipboard.readText()).trim()
    return looksLikeDeepSeekKey(text) ? connectKey(text) : { ok: false, error: 'There’s no DeepSeek key on the clipboard any more. Copy it again.' }
  })
  ipcMain.handle('deepseek:clearKey', async () => {
    clearDeepSeekKey()
    pushStatus()
  })
  ipcMain.handle('proactive:brief', (_e, input) =>
    proactiveBrief({
      workspace: typeof input?.workspace === 'string' ? input.workspace : null,
      recent: Array.isArray(input?.recent) ? input.recent.slice(0, 12).map((r: any) => ({ title: String(r?.title ?? '').slice(0, 120), status: r?.status ? String(r.status) : undefined, ago: String(r?.ago ?? '') })) : [],
      hour: Number.isFinite(input?.hour) ? Number(input.hour) : new Date().getHours(),
      userName: typeof input?.userName === 'string' ? input.userName : undefined,
      force: input?.force === true
    })
  )
  ipcMain.handle('artifact:serve', (_e, type: ArtifactType, content: string, theme: 'light' | 'dark') => {
    if (!ARTIFACT_TYPES.includes(type) || typeof content !== 'string') throw new Error('Invalid artifact')
    return serveArtifact(type, content.slice(0, 2_000_000), theme === 'dark' ? 'dark' : 'light')
  })
  ipcMain.handle('artifact:save', async (_e, name: string, content: string) => {
    if (!win) return null
    const res = await dialog.showSaveDialog(win, { defaultPath: String(name).replace(/[\\/:*?"<>|]+/g, '-'), title: 'Save artifact' })
    if (res.canceled || !res.filePath) return null
    await writeFile(res.filePath, String(content), 'utf8')
    return res.filePath
  })
  ipcMain.handle('updater:state', () => updateState())
  ipcMain.handle('updater:check', () => checkForUpdates())
  ipcMain.handle('updater:download', () => downloadUpdate())
  ipcMain.handle('updater:install', (_e, force?: boolean) => installUpdate({ force: force === true }))
  ipcMain.handle('updater:cancelWait', () => cancelWaiting())
  ipcMain.handle('updater:seen', () => seenUpdate())
  ipcMain.handle('updater:notes', (_e, version: string) => releaseNotes(String(version ?? '')))
  // Connectors: sign-in happens in the person's browser; errors come back as { error } so the
  // renderer can show them inline instead of as an unhandled rejection.
  const settle = async <T>(p: Promise<T>) => {
    try {
      return { ok: await p }
    } catch (e) {
      return { error: String((e as Error)?.message ?? e) }
    }
  }
  ipcMain.handle('attach:saveImage', async (_e, bytes: Uint8Array, ext: string) => saveImage(bytes, ext))
  ipcMain.handle('attach:describe', (_e, paths: string[]) => (Array.isArray(paths) ? paths.slice(0, 20).map((p) => describeAttachment(String(p))) : []))
  ipcMain.handle('memory:list', () => memorySnapshot())
  ipcMain.handle('memory:add', (_e, scope: 'global' | 'project', text: string, project?: string) => remember(String(text ?? ''), scope === 'project' ? 'project' : 'global', { project: project ?? null, source: 'user' }))
  ipcMain.handle('memory:edit', (_e, id: string, text: string) => editMemory(String(id), String(text ?? '')))
  ipcMain.handle('memory:forget', (_e, id: string) => forget(String(id)))
  ipcMain.handle('memory:clear', (_e, scope: 'global' | 'all') => forgetAll(scope === 'all' ? 'all' : 'global'))
  ipcMain.handle('skills:list', (_e, project?: string | null, force?: boolean) => discoverSkills(project ?? null, force === true))
  ipcMain.handle('usage:get', () => usageSnapshot())
  ipcMain.handle('connectors:list', () => connectorSnapshot())
  ipcMain.handle('connectors:connect', async (_e, id: string) => {
    const r = await settle(connect(String(id)))
    // Bring Worky back to the front once the browser hands control back.
    if (win && !win.isDestroyed()) {
      if (win.isMinimized()) win.restore()
      win.show()
      win.focus()
    }
    return r
  })
  ipcMain.handle('connectors:cancel', (_e, id: string) => cancelConnect(String(id)))
  ipcMain.handle('connectors:disconnect', (_e, id: string) => settle(disconnect(String(id))))
  ipcMain.handle('connectors:enable', (_e, id: string, on: boolean) => setEnabled(String(id), on === true))
  ipcMain.handle('connectors:test', (_e, id: string) => settle(testConnector(String(id))))
  ipcMain.handle('connectors:addCustom', (_e, name: string, url: string) => settle(addCustom(String(name ?? ''), String(url ?? ''))))
  ipcMain.handle('connectors:removeCustom', (_e, id: string) => settle(removeCustom(String(id))))

  ipcMain.handle('agent:approve', (_e, id: string, answer: ApprovalAnswer) => answerApproval(String(id), { allow: answer?.allow === true, remember: answer?.remember === true, ...(typeof answer?.note === 'string' && answer.note.trim() ? { note: answer.note.trim().slice(0, 2000) } : {}) }))

  ipcMain.handle('dialog:pickFiles', async (_e, defaultPath?: string) => {
    if (!win) return []
    const res = await dialog.showOpenDialog(win, {
      properties: ['openFile', 'multiSelections'],
      title: 'Add files to the message',
      ...(typeof defaultPath === 'string' && defaultPath ? { defaultPath } : {})
    })
    return res.canceled ? [] : res.filePaths.slice(0, 20)
  })
  ipcMain.handle('dialog:pickFolder', async () => {
    if (!win) return null
    const res = await dialog.showOpenDialog(win, { properties: ['openDirectory', 'createDirectory'], title: 'Choose a workspace folder' })
    return res.canceled ? null : res.filePaths[0] ?? null
  })
  ipcMain.handle('fs:isDir', (_e, p: string) => {
    try {
      return existsSync(p) && statSync(p).isDirectory()
    } catch {
      return false
    }
  })
  // Files panel: list a directory and read a file for preview.
  const HIDDEN = new Set(['.git', '.DS_Store', 'Thumbs.db', 'desktop.ini'])
  ipcMain.handle('fs:search', (_e, root: string, query: string) => searchFiles(String(root ?? ''), String(query ?? '')))
  ipcMain.handle('git:branch', (_e, root: string) => gitBranch(String(root ?? '')))
  ipcMain.handle('fs:list', (_e, dir: string) => {
    try {
      return readdirSync(dir, { withFileTypes: true })
        .filter((d) => !HIDDEN.has(d.name))
        .map((d) => ({ name: d.name, path: join(dir, d.name), dir: d.isDirectory() }))
        .sort((a, b) => (a.dir === b.dir ? a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }) : a.dir ? -1 : 1))
    } catch {
      return []
    }
  })
  ipcMain.handle('fs:read', (_e, file: string) => {
    const LIMIT = 256 * 1024
    try {
      const size = statSync(file).size
      const fd = openSync(file, 'r')
      const buf = Buffer.alloc(Math.min(size, LIMIT))
      readSync(fd, buf, 0, buf.length, 0)
      closeSync(fd)
      const binary = buf.subarray(0, 8000).includes(0)
      return { size, truncated: size > LIMIT, binary, text: binary ? '' : buf.toString('utf8') }
    } catch (err: any) {
      return { size: 0, truncated: false, binary: false, text: '', error: String(err?.message ?? err) }
    }
  })
  // Word, Excel and PDF files as text (Markdown tables for sheets), for the Files panel's preview.
  ipcMain.handle('fs:readDocument', async (_e, file: string) => {
    const path = String(file ?? '')
    if (!isDocument(path)) return { text: '', error: 'Not a document.' }
    try {
      if (statSync(path).size > 60_000_000) return { text: '', error: 'This document is too large to preview.' }
      const text = await readDocument(path)
      return { text: text.length > 400_000 ? text.slice(0, 400_000) : text, truncated: text.length > 400_000 }
    } catch (err: any) {
      return { text: '', error: String(err?.message ?? err) }
    }
  })
  ipcMain.handle('shell:showItem', (_e, p: string) => shell.showItemInFolder(p))
  ipcMain.handle('shell:openExternal', (_e, url: string) => {
    if (/^https?:/i.test(url)) return shell.openExternal(url)
  })
  ipcMain.handle('shell:openPath', (_e, p: string) => shell.openPath(p))

  ipcMain.handle('browser:attach', (_e, id: number) => browser.attach(id))

  ipcMain.handle('computer:status', () => computer.status())
  ipcMain.handle('computer:state', () => computer.state())
  ipcMain.handle('computer:stop', () => {
    const s = computer.state()
    if (s.runId) {
      computer.end(s.runId)
      void cancelRun(s.runId)
    }
  })
  /** Share screen in the composer: a screenshot of the user's screen (Worky steps out of the frame), as an attachment. */
  ipcMain.handle('computer:capture', async () => saveImage(new Uint8Array(await computer.captureForUser()), 'png'))

  // File-backed storage for renderer state (tasks can outgrow localStorage).
  const storeFile = (key: string) => join(app.getPath('userData'), 'store', key.replace(/[^\w.-]/g, '_') + '.json')
  ipcMain.handle('store:get', (_e, key: string) => {
    try {
      return readFileSync(storeFile(key), 'utf8')
    } catch {
      return null
    }
  })
  ipcMain.handle('store:set', async (_e, key: string, value: string) => {
    const file = storeFile(key)
    mkdirSync(join(app.getPath('userData'), 'store'), { recursive: true })
    await writeFile(file + '.tmp', value)
    await rename(file + '.tmp', file)
  })

  ipcMain.handle('app:info', (): AppInfo => ({
    version: app.getVersion(),
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron,
    userData: app.getPath('userData')
  }))
  ipcMain.handle('app:clearBrowserData', async () => {
    await session.fromPartition(AGENT_PARTITION).clearStorageData()
    return true
  })
}

// Must happen before the app is ready.
registerArtifactScheme()

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  // Launching Worky again (its icon, the Start menu, a shortcut) always brings this one forward.
  app.on('second-instance', () => {
    showMain()
  })

  app.whenReady().then(async () => {
    app.setAppUserModelId('com.juzersaify.worky')
    if (!isMac) Menu.setApplicationMenu(null)
    nativeTheme.themeSource = getSettings().theme
    nativeTheme.on('updated', () => applyTheme(getSettings().theme))
    app.on('web-contents-created', (_e, contents) => guardWebview(contents))
    initDiagnostics((c) => {
      if (win && !win.isDestroyed() && c.kind !== 'window' && getSettings().prefs?.crashPrompt !== false) win.webContents.send('diagnostics:crash', c)
    })
    initCheckpoints(app.getPath('userData'))
    initArtifactProtocol()
    initConnectors((snap) => win?.webContents.send('connectors:changed', snap))
    initUsage((snap) => win?.webContents.send('usage:changed', snap))
    initMemory((snap) => win?.webContents.send('memory:changed', snap))
    registerIpc()
    // The Screen tab's live view: the app's own page may watch the primary screen; agent pages
    // (their own session) never can.
    session.defaultSession.setDisplayMediaRequestHandler((_req, callback) => {
      void desktopCapturer
        .getSources({ types: ['screen'] })
        .then((sources) => {
          const primary = String(screen.getPrimaryDisplay().id)
          const src = sources.find((s) => s.display_id === primary) ?? sources[0]
          callback(src ? { video: src } : {})
        })
        .catch(() => callback({}))
    })
    createWindow(true)
    syncTray()
    powerMonitor.on('shutdown', () => {
      quitting = true
      app.quit()
    })
    quickStatus = initQuickAsk(() => win, getSettings())
    ipcMain.handle('quick:status', () => quickStatus)
    voiceStatus = initVoice(() => win, getSettings(), (text) => computer.heard(text))
    ipcMain.handle('voice:status', () => voiceStatus)
    liveStatus = initLive(() => win, getSettings(), { thread: liveThread, say: steerThread, end: endLive }, getSettings)
    ipcMain.handle('live:status', () => liveStatus)
    initUpdater((state) => win?.webContents.send('updater:state', state), { activeRuns: activeRunCount, waitingOnPerson: anyPendingApproval, window: () => win })
    // macOS Dock icon. (Counting windows isn't enough: the hidden quick-ask bar is one.)
    app.on('activate', () => {
      showMain()
    })
  })

  app.on('before-quit', () => {
    quitting = true
    destroyTray()
    computer.dispose()
    disposeQuickAsk()
    disposeVoice()
    disposeLive()
    globalShortcut.unregisterAll()
    cancelAll()
    shutdownConnectors()
  })
  // Not reached while the hidden quick-ask bar exists; closing is decided in onCloseRequest.
  app.on('window-all-closed', () => {
    if (!isMac) app.quit()
  })
}

import { contextBridge, ipcRenderer, webUtils, type IpcRendererEvent } from 'electron'
import type { Balance } from '@shared/balance'
import type { CrashRecord, DiagnosticsSnapshot } from '@shared/diagnostics'

type KeyResult = { ok: boolean; error?: string; kind?: string; models?: number; balance?: Balance | null }
import type { ConnectorsSnapshot, ConnectorState } from '@shared/connectors'
import type { UsageSnapshot } from '@shared/usage'
import type { MemorySnapshot } from '@shared/memory'
import type { SkillInfo } from '@shared/skills'
import type { LiveView } from '@shared/livebar'
import type { AgentEvent, AppInfo, ComputerActivity, ComputerState, ProactiveBrief, Attachment, ApprovalAnswer, ArtifactType, EffortLevel, CursorCommand, RunRequest, Settings, UndoResult, UpdateState } from '@shared/types'

function listen<T>(channel: string, cb: (payload: T) => void): () => void {
  const handler = (_e: IpcRendererEvent, payload: T) => cb(payload)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

const api = {
  platform: process.platform,
  settings: {
    get: (): Promise<Settings> => ipcRenderer.invoke('settings:get'),
    update: (patch: Partial<Settings>): Promise<Settings> => ipcRenderer.invoke('settings:update', patch),
    reset: (): Promise<Settings> => ipcRenderer.invoke('settings:reset')
  },
  checkpoint: {
    diff: (runId: string, path: string): Promise<string> => ipcRenderer.invoke('checkpoint:diff', runId, path),
    undo: (runId: string, opts?: { paths?: string[]; force?: boolean }): Promise<UndoResult> => ipcRenderer.invoke('checkpoint:undo', runId, opts)
  },
  artifact: {
    /** A sandboxed URL that renders this artifact version. */
    serve: (type: ArtifactType, content: string, theme: 'light' | 'dark'): Promise<string> => ipcRenderer.invoke('artifact:serve', type, content, theme),
    save: (name: string, content: string): Promise<string | null> => ipcRenderer.invoke('artifact:save', name, content)
  },
  updater: {
    state: (): Promise<UpdateState> => ipcRenderer.invoke('updater:state'),
    check: (): Promise<UpdateState> => ipcRenderer.invoke('updater:check'),
    download: (): Promise<void> => ipcRenderer.invoke('updater:download'),
    install: (force?: boolean): Promise<UpdateState> => ipcRenderer.invoke('updater:install', force),
    cancelWait: (): Promise<void> => ipcRenderer.invoke('updater:cancelWait'),
    seen: (): Promise<void> => ipcRenderer.invoke('updater:seen'),
    notes: (version: string): Promise<string | undefined> => ipcRenderer.invoke('updater:notes', version),
    onState: (cb: (s: UpdateState) => void) => listen<UpdateState>('updater:state', cb)
  },
  diagnostics: {
    snapshot: (): Promise<DiagnosticsSnapshot> => ipcRenderer.invoke('diagnostics:snapshot'),
    pending: (): Promise<CrashRecord[]> => ipcRenderer.invoke('diagnostics:pending'),
    seen: (): Promise<void> => ipcRenderer.invoke('diagnostics:seen'),
    redact: (text: string): Promise<string> => ipcRenderer.invoke('diagnostics:redact', text),
    pageError: (message: string): void => ipcRenderer.send('diagnostics:pageError', message),
    onCrash: (cb: (c: CrashRecord) => void) => listen<CrashRecord>('diagnostics:crash', cb)
  },
  deepseek: {
    status: (): Promise<{ hasKey: boolean; hint: string | null }> => ipcRenderer.invoke('deepseek:status'),
    /** Checks the key with DeepSeek, then saves it encrypted. The key never comes back to the renderer. */
    setKey: (key: string): Promise<KeyResult> => ipcRenderer.invoke('deepseek:setKey', key),
    /** The saved key's balance. */
    balance: (): Promise<{ ok: boolean; balance?: Balance | null; kind?: string; error?: string }> => ipcRenderer.invoke('deepseek:balance'),
    /** Whether the clipboard holds a DeepSeek key (only a hint comes back, never the key). */
    clipboard: (): Promise<{ found: boolean; hint?: string }> => ipcRenderer.invoke('deepseek:clipboard'),
    /** Connects with the key on the clipboard. */
    useClipboard: (): Promise<KeyResult> => ipcRenderer.invoke('deepseek:useClipboard'),
    clearKey: (): Promise<void> => ipcRenderer.invoke('deepseek:clearKey'),
    onChange: (cb: (s: { hasKey: boolean; hint: string | null }) => void) => listen<{ hasKey: boolean; hint: string | null }>('deepseek:changed', cb)
  },
  proactive: {
    brief: (input: { workspace: string | null; recent: Array<{ title: string; status?: string; ago: string }>; hour: number; userName?: string; force?: boolean }): Promise<ProactiveBrief> =>
      ipcRenderer.invoke('proactive:brief', input)
  },
  memory: {
    list: (): Promise<MemorySnapshot> => ipcRenderer.invoke('memory:list'),
    add: (scope: 'global' | 'project', text: string, project?: string): Promise<{ error?: string }> => ipcRenderer.invoke('memory:add', scope, text, project),
    edit: (id: string, text: string): Promise<void> => ipcRenderer.invoke('memory:edit', id, text),
    forget: (id: string): Promise<void> => ipcRenderer.invoke('memory:forget', id),
    clear: (scope: 'global' | 'all'): Promise<void> => ipcRenderer.invoke('memory:clear', scope),
    onChange: (cb: (s: MemorySnapshot) => void) => listen<MemorySnapshot>('memory:changed', cb)
  },
  skills: {
    list: (project?: string | null, force?: boolean): Promise<SkillInfo[]> => ipcRenderer.invoke('skills:list', project ?? null, force)
  },
  attach: {
    /** Save a pasted image; resolves with its path and a thumbnail. */
    saveImage: (bytes: Uint8Array, ext: string): Promise<Attachment> => ipcRenderer.invoke('attach:saveImage', bytes, ext),
    /** Names, image flags and thumbnails for picked or dropped files. */
    describe: (paths: string[]): Promise<Attachment[]> => ipcRenderer.invoke('attach:describe', paths)
  },
  usage: {
    get: (): Promise<UsageSnapshot> => ipcRenderer.invoke('usage:get'),
    onChange: (cb: (s: UsageSnapshot) => void) => listen<UsageSnapshot>('usage:changed', cb)
  },
  connectors: {
    list: (): Promise<ConnectorsSnapshot> => ipcRenderer.invoke('connectors:list'),
    /** Opens the service's sign-in page in the browser; resolves when it comes back. */
    connect: (id: string): Promise<{ ok?: ConnectorState; error?: string }> => ipcRenderer.invoke('connectors:connect', id),
    cancel: (id: string): Promise<void> => ipcRenderer.invoke('connectors:cancel', id),
    disconnect: (id: string): Promise<{ error?: string }> => ipcRenderer.invoke('connectors:disconnect', id),
    enable: (id: string, on: boolean): Promise<void> => ipcRenderer.invoke('connectors:enable', id, on),
    test: (id: string): Promise<{ ok?: ConnectorState; error?: string }> => ipcRenderer.invoke('connectors:test', id),
    addCustom: (name: string, url: string): Promise<{ ok?: ConnectorState; error?: string }> => ipcRenderer.invoke('connectors:addCustom', name, url),
    removeCustom: (id: string): Promise<{ error?: string }> => ipcRenderer.invoke('connectors:removeCustom', id),
    onChange: (cb: (s: ConnectorsSnapshot) => void) => listen<ConnectorsSnapshot>('connectors:changed', cb)
  },
  agent: {
    run: (req: RunRequest): Promise<boolean> => ipcRenderer.invoke('agent:run', req),
    cancel: (runId: string): Promise<void> => ipcRenderer.invoke('agent:cancel', runId),
    /** Change the effort of the task running in a chat, from its next step. */
    setEffort: (threadId: string, effort: EffortLevel): Promise<boolean> => ipcRenderer.invoke('agent:setEffort', threadId, effort),
    /** Add to the running task in this chat; false when nothing is running there. */
    steer: (threadId: string, text: string): Promise<boolean> => ipcRenderer.invoke('agent:steer', threadId, text),
    approve: (id: string, answer: ApprovalAnswer): Promise<boolean> => ipcRenderer.invoke('agent:approve', id, answer),
    onEvent: (cb: (e: AgentEvent) => void) => listen<AgentEvent>('agent:event', cb)
  },
  browser: {
    attach: (webContentsId: number): Promise<void> => ipcRenderer.invoke('browser:attach', webContentsId),
    onCursor: (cb: (c: CursorCommand) => void) => listen<CursorCommand>('browser:cursor', cb),
    onActivity: (cb: (label: string | null) => void) => listen<string | null>('browser:activity', cb),
    onReveal: (cb: () => void) => listen<void>('browser:reveal', cb),
    onBlocked: (cb: (site: string) => void) => listen<string>('browser:blocked', cb),
    onOpenFile: (cb: (path: string) => void) => listen<string>('panel:open-file', cb),
    clearData: (): Promise<boolean> => ipcRenderer.invoke('app:clearBrowserData')
  },
  computer: {
    /** Whether computer use can work on this machine, and why not. */
    status: (): Promise<{ ok: boolean; reason?: string }> => ipcRenderer.invoke('computer:status'),
    state: (): Promise<ComputerState> => ipcRenderer.invoke('computer:state'),
    stop: (): Promise<void> => ipcRenderer.invoke('computer:stop'),
    /** A screenshot of the user's screen as an attachment (Worky steps out of the frame for it). */
    capture: (): Promise<Attachment> => ipcRenderer.invoke('computer:capture'),
    onActivity: (cb: (a: ComputerActivity) => void) => listen<ComputerActivity>('computer:activity', cb),
    onState: (cb: (s: ComputerState) => void) => listen<ComputerState>('computer:state', cb)
  },
  dialog: {
    pickFolder: (): Promise<string | null> => ipcRenderer.invoke('dialog:pickFolder'),
    pickFiles: (defaultPath?: string | null): Promise<string[]> => ipcRenderer.invoke('dialog:pickFiles', defaultPath ?? undefined),
    /** The file-system path of a file dropped on the page. */
    pathForFile: (file: File): string => webUtils.getPathForFile(file)
  },
  fs: {
    isDir: (p: string): Promise<boolean> => ipcRenderer.invoke('fs:isDir', p),
    list: (dir: string): Promise<Array<{ name: string; path: string; dir: boolean }>> => ipcRenderer.invoke('fs:list', dir),
    /** The project's checked-out git branch ('' outside a repository). */
    branch: (root: string): Promise<string> => ipcRenderer.invoke('git:branch', root),
    /** Project files matching what follows "@" in the composer. */
    search: (root: string, query: string): Promise<Array<{ path: string; name: string }>> => ipcRenderer.invoke('fs:search', root, query),
    read: (file: string): Promise<{ size: number; truncated: boolean; binary: boolean; text: string; error?: string }> =>
      ipcRenderer.invoke('fs:read', file),
    /** A Word, Excel or PDF file's text, for previews. */
    readDocument: (file: string): Promise<{ text: string; truncated?: boolean; error?: string }> => ipcRenderer.invoke('fs:readDocument', file)
  },
  shell: {
    openExternal: (url: string): Promise<void> => ipcRenderer.invoke('shell:openExternal', url),
    openPath: (p: string): Promise<string> => ipcRenderer.invoke('shell:openPath', p),
    showItem: (p: string): Promise<void> => ipcRenderer.invoke('shell:showItem', p)
  },
  quick: {
    /** Send what was typed in the quick-ask bar to a new chat in the main window. */
    submit: (prompt: string): Promise<boolean> => ipcRenderer.invoke('quick:submit', prompt),
    hide: (): Promise<void> => ipcRenderer.invoke('quick:hide'),
    open: (): Promise<void> => ipcRenderer.invoke('quick:open'),
    /** Whether the shortcut is registered, and why not. */
    status: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('quick:status'),
    onShown: (cb: () => void) => listen<void>('quick:shown', cb),
    /** In the main window: a request from the quick-ask bar. */
    onAsk: (cb: (prompt: string) => void) => listen<string>('quick:ask', cb)
  },
  voice: {
    /** One spoken phrase (16-bit PCM WAV) to DeepSeek speech-to-text. */
    transcribe: (wav: Uint8Array): Promise<{ ok: true; text: string; durationMs: number; tookMs: number } | { ok: false; error: string; status: number }> =>
      ipcRenderer.invoke('voice:transcribe', wav),
    /** Ask for the microphone where the OS needs it (macOS). */
    permission: (): Promise<boolean> => ipcRenderer.invoke('voice:permission'),
    /** Show what was heard next to Worky's cursor on screen. */
    heard: (text: string): Promise<void> => ipcRenderer.invoke('voice:heard', text),
    /** Whether the voice shortcut could be registered. */
    status: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('voice:status'),
    /** The voice shortcut was pressed (from any app). */
    onToggle: (cb: () => void) => listen<void>('voice:toggle', cb)
  },
  live: {
    /** Open the Live bar (fromApp: Worky's window steps aside first). */
    open: (opts?: { listen?: boolean; fromApp?: boolean; request?: string; quiet?: boolean }): Promise<void> => ipcRenderer.invoke('live:open', opts),
    /** Close the bar and end the session. */
    close: (): Promise<void> => ipcRenderer.invoke('live:close'),
    /** A request from the bar, typed or heard: to the open session, or a new one. */
    submit: (text: string, voice?: boolean): Promise<boolean> => ipcRenderer.invoke('live:submit', text, voice),
    get: (): Promise<LiveView> => ipcRenderer.invoke('live:get'),
    /** The person is typing in the bar (Worky's keys and clicks wait). */
    typing: (on: boolean): Promise<void> => ipcRenderer.invoke('live:typing', on),
    /** The bar's content height, so the window fits it. */
    resize: (height: number): Promise<void> => ipcRenderer.invoke('live:resize', height),
    /** Whether the Live shortcut is registered, and why not. */
    status: (): Promise<{ ok: boolean; error?: string }> => ipcRenderer.invoke('live:status'),
    onState: (cb: (v: LiveView) => void) => listen<LiveView>('live:state', cb),
    /** The bar was opened (listen: start the microphone). */
    onShown: (cb: (o: { listen: boolean }) => void) => listen<{ listen: boolean }>('live:shown', cb),
    /** In the main window: start a session with this first request. */
    onStart: (cb: (o: { text: string; voice: boolean }) => void) => listen<{ text: string; voice: boolean }>('live:start', cb)
  },
  app: {
    info: (): Promise<AppInfo> => ipcRenderer.invoke('app:info'),
    onShortcut: (cb: (action: string) => void) => listen<string>('app:shortcut', cb)
  },
  store: {
    get: (key: string): Promise<string | null> => ipcRenderer.invoke('store:get', key),
    set: (key: string, value: string): Promise<void> => ipcRenderer.invoke('store:set', key, value)
  }
}

export type WorkyApi = typeof api

contextBridge.exposeInMainWorld('worky', api)

import { create } from 'zustand'
import { useThreads } from './threads'
import { toast as sonner } from 'sonner'
import type { DoctorReport, ModelOption, ProviderId, ProviderModels, ProviderStatus, Settings, UpdateState } from '@shared/types'

export type PanelTab = 'agent' | 'artifacts' | 'files' | 'browser' | 'screen'
export type SettingsSection = 'general' | 'preferences' | 'agents' | 'connectors' | 'usage' | 'models' | 'local' | 'memory' | 'skills' | 'appearance' | 'browser' | 'computer' | 'about'

interface Toast {
  id: string
  title: string
  description?: string
  tone?: 'default' | 'success' | 'danger'
}

interface AppState {
  settings: Settings | null
  providers: Partial<Record<ProviderId, ProviderStatus>>
  scanning: boolean
  /** Agent doctor results and the sign-in tests in flight. */
  doctor: Partial<Record<ProviderId, DoctorReport>>
  checking: boolean
  /** Models each installed agent offers, with their supported efforts. */
  models: Partial<Record<ProviderId, ProviderModels>>
  loadingModels: boolean
  signinTesting: Partial<Record<ProviderId, boolean>>
  sidebarOpen: boolean
  /** The main view: a chat (or the home screen), or the bots roster. */
  view: 'chat' | 'bots'
  /** New chats start private: not saved, not remembered. */
  privateMode: boolean
  /** The bot editor: a bot to edit, a template to start from, or a blank bot. */
  botDialog: { id?: string; template?: string } | null
  panelOpen: boolean
  /** Workspace tabs that are open, in order; the panel shows only these. */
  panelTabs: PanelTab[]
  panelTab: PanelTab
  panelWidth: number
  /** The page the Worky browser shows, for its tab's title. */
  browserPage: { url: string; title: string } | null
  /** The project whose instructions dialog is open. */
  projectDialog: string | null
  connectorsOpen: boolean
  setConnectorsOpen(open: boolean): void
  /** The update dialog: an update on offer, or what's new after one. */
  updateDialog: 'offer' | 'whatsnew' | null
  settingsOpen: boolean
  settingsSection: SettingsSection
  paletteOpen: boolean
  /** A file the agent asked to show in the Files panel. */
  preview: { path: string; nonce: number } | null
  /** A run's change to review in the Files panel. */
  diff: { runId: string; path: string; nonce: number } | null
  /** The artifact shown in the Artifacts tab (null = the chat's latest). */
  artifactSel: { threadId: string; id: string; version?: number; nonce: number } | null
  /** Worky's own update status. */
  updateInfo: UpdateState
  toasts: Toast[]

  load(): Promise<void>
  update(patch: Partial<Settings>): Promise<Settings>
  scan(): Promise<void>
  setProviders(list: ProviderStatus[]): void
  loadModels(force?: boolean): Promise<void>
  runDoctor(): Promise<void>
  testSignIn(id: ProviderId): Promise<void>
  setSidebar(open: boolean): void
  setView(view: 'chat' | 'bots'): void
  setPrivateMode(on: boolean): void
  setBotDialog(d: { id?: string; template?: string } | null): void
  /** Open (adding the tab if needed) or hide the panel. */
  setPanel(open: boolean, tab?: PanelTab): void
  closeTab(tab: PanelTab): void
  setProjectDialog(path: string | null): void
  setUpdateDialog(d: 'offer' | 'whatsnew' | null): void
  setPanelWidth(w: number): void
  openSettings(section?: SettingsSection): void
  closeSettings(): void
  setPalette(open: boolean): void
  showFile(path: string): void
  showDiff(runId: string, path: string): void
  setUpdateInfo(u: UpdateState): void
  showArtifact(threadId: string, id: string, version?: number): void
  toast(t: Omit<Toast, 'id'>): void
  dismissToast(id: string): void
}

const LAYOUT_KEY = 'worky.layout.v1'

const TABS: PanelTab[] = ['agent', 'browser', 'screen', 'files', 'artifacts']

function readLayout(): { sidebarOpen: boolean; panelOpen: boolean; panelWidth: number; panelTabs: PanelTab[]; panelTab: PanelTab } {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}')
    const tabs = Array.isArray(raw.panelTabs) ? (raw.panelTabs as PanelTab[]).filter((t) => TABS.includes(t)) : []
    return {
      sidebarOpen: raw.sidebarOpen ?? true,
      // The workspace starts closed; it opens when you or an agent opens something in it.
      panelOpen: false,
      panelWidth: raw.panelWidth ?? 480,
      panelTabs: tabs,
      panelTab: tabs.includes(raw.panelTab) ? raw.panelTab : (tabs[0] ?? 'files')
    }
  } catch {
    return { sidebarOpen: true, panelOpen: false, panelWidth: 480, panelTabs: [], panelTab: 'files' }
  }
}

function saveLayout(s: Pick<AppState, 'sidebarOpen' | 'panelOpen' | 'panelWidth' | 'panelTabs' | 'panelTab'>) {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ sidebarOpen: s.sidebarOpen, panelWidth: s.panelWidth, panelTabs: s.panelTabs, panelTab: s.panelTab }))
  } catch {
    /* storage unavailable */
  }
}

export const useApp = create<AppState>((set, get) => ({
  settings: null,
  providers: {},
  scanning: false,
  doctor: {},
  checking: false,
  models: {},
  loadingModels: false,
  signinTesting: {},
  ...readLayout(),
  view: 'chat',
  privateMode: false,
  botDialog: null,
  browserPage: null,
  projectDialog: null,
  updateDialog: null,
  connectorsOpen: false,
  setConnectorsOpen(open) {
    set({ connectorsOpen: open })
  },
  settingsOpen: false,
  settingsSection: 'general',
  paletteOpen: false,
  preview: null,
  diff: null,
  updateInfo: { status: 'idle' },
  artifactSel: null,
  toasts: [],

  async load() {
    const settings = await window.worky.settings.get()
    set({ settings })
    // "Start with a new chat": once the saved chats have loaded, open on a fresh one.
    if (settings.prefs?.newChatOnLaunch) {
      const fresh = () => useThreads.getState().setActive(null)
      if (useThreads.persist.hasHydrated()) fresh()
      else useThreads.persist.onFinishHydration(fresh)
    }
    void window.worky.updater.state().then((u) => get().setUpdateInfo(u))
    void get().scan().then(() => get().loadModels())
  },
  async update(patch) {
    const settings = await window.worky.settings.update(patch)
    set({ settings })
    return settings
  },
  async loadModels(force) {
    set({ loadingModels: true })
    try {
      const list = await window.worky.providers.models(force)
      const models: Partial<Record<ProviderId, ProviderModels>> = {}
      for (const m of list) models[m.provider] = m
      set({ models })
    } finally {
      set({ loadingModels: false })
    }
  },
  setProviders(list) {
    const providers: Partial<Record<ProviderId, ProviderStatus>> = {}
    for (const s of list) providers[s.id] = s
    set({ providers })
  },
  async runDoctor() {
    set({ checking: true })
    try {
      const reports = await window.worky.providers.doctor()
      const doctor: Partial<Record<ProviderId, DoctorReport>> = {}
      for (const r of reports) {
        // Keep a sign-in result the user already ran; the cheap checks never redo it.
        const prev = get().doctor[r.id]?.checks.find((c) => c.id === 'signin' && c.status !== 'skip')
        doctor[r.id] = prev ? { ...r, checks: r.checks.map((c) => (c.id === 'signin' ? prev : c)) } : r
      }
      set({ doctor })
      await get().scan()
    } finally {
      set({ checking: false })
    }
  },
  async testSignIn(id) {
    set({ signinTesting: { ...get().signinTesting, [id]: true } })
    try {
      const check = await window.worky.providers.testSignIn(id)
      const report = get().doctor[id]
      if (report) set({ doctor: { ...get().doctor, [id]: { ...report, checks: report.checks.map((c) => (c.id === 'signin' ? check : c)) } } })
    } finally {
      set({ signinTesting: { ...get().signinTesting, [id]: false } })
    }
  },
  async scan() {
    set({ scanning: true })
    try {
      const list = await window.worky.providers.detect()
      const providers: Partial<Record<ProviderId, ProviderStatus>> = {}
      for (const s of list) providers[s.id] = s
      set({ providers })
    } finally {
      set({ scanning: false })
    }
  },
  setSidebar(open) {
    set({ sidebarOpen: open })
    saveLayout(get())
  },
  setView(view) {
    set({ view })
  },
  setPrivateMode(on) {
    set({ privateMode: on })
  },
  setBotDialog(d) {
    set({ botDialog: d })
  },
  setPanel(open, tab) {
    const tabs = get().panelTabs
    // About always sits first; with nothing open, the panel opens on About.
    const pick = tab ?? (open && tabs.length === 0 ? 'agent' : undefined)
    if (open && pick) set({ panelOpen: true, panelTab: pick, panelTabs: tabs.includes(pick) ? tabs : pick === 'agent' ? [pick, ...tabs] : [...tabs, pick] })
    else set({ panelOpen: open })
    saveLayout(get())
  },
  setUpdateDialog(d) {
    set({ updateDialog: d })
    if (!d && get().updateInfo.justUpdated) void window.worky.updater.seen()
  },
  setProjectDialog(path) {
    set({ projectDialog: path })
  },
  closeTab(tab) {
    const tabs = get().panelTabs
    const i = tabs.indexOf(tab)
    const next = tabs.filter((t) => t !== tab)
    const active = get().panelTab === tab ? (next[Math.min(i, next.length - 1)] ?? 'files') : get().panelTab
    // Closing the last tab closes the workspace.
    set({ panelTabs: next, panelTab: active, panelOpen: next.length > 0 && get().panelOpen })
    saveLayout(get())
  },
  setPanelWidth(w) {
    set({ panelWidth: Math.round(w) })
    saveLayout(get())
  },
  openSettings(section) {
    // Connectors have their own dialog now; older links into Settings land there.
    if (section === 'connectors') return set({ connectorsOpen: true, settingsOpen: false })
    set({ settingsOpen: true, ...(section ? { settingsSection: section } : {}) })
  },
  closeSettings() {
    set({ settingsOpen: false })
  },
  setPalette(open) {
    set({ paletteOpen: open })
  },
  showDiff(runId, path) {
    set({ diff: { runId, path, nonce: Date.now() } })
    get().setPanel(true, 'files')
  },
  showArtifact(threadId, id, version) {
    set({ artifactSel: { threadId, id, version, nonce: Date.now() } })
    get().setPanel(true, 'artifacts')
  },
  setUpdateInfo(u) {
    const prev = get().updateInfo
    set({ updateInfo: u })
    // Small updates stay silent. A normal update says once that it's ready, and once after the
    // restart what changed.
    const quiet = u.kind === 'small' && get().settings?.silentUpdates !== false
    if (u.status === 'ready' && prev.status !== 'ready' && !quiet) {
      sonner(`Worky ${u.version} is ready to install`, {
        description: 'Restart whenever it suits you. It also installs the next time you quit.',
        duration: 15_000,
        action: { label: 'See what’s new', onClick: () => get().setUpdateDialog('offer') }
      })
    }
    if (u.justUpdated && !u.justUpdated.quiet && !prev.justUpdated && !get().updateDialog) set({ updateDialog: 'whatsnew' })
  },
  showFile(path) {
    set({ preview: { path, nonce: Date.now() } })
    get().setPanel(true, 'files')
  },
  toast(t) {
    const fn = t.tone === 'success' ? sonner.success : t.tone === 'danger' ? sonner.error : sonner
    fn(t.title, { description: t.description })
  },
  dismissToast(id) {
    set({ toasts: get().toasts.filter((t) => t.id !== id) })
  }
}))

export function installedProviders(providers: AppState['providers'], settings: Settings | null): ProviderId[] {
  return (Object.values(providers) as ProviderStatus[])
    .filter((p) => p?.installed && (settings?.providers[p.id].enabled ?? true))
    .map((p) => p.id)
}

/** The model the user picked for an agent (or its default entry). */
export function selectedModel(state: Pick<AppState, 'models' | 'settings'>, provider: ProviderId): ModelOption | undefined {
  const list = state.models[provider]?.models
  if (!list) return undefined
  const id = state.settings?.providers[provider].model ?? ''
  return list.find((m) => m.id === id) ?? list.find((m) => m.isDefault)
}

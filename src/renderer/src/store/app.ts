import { create } from 'zustand'
import { toast as sonner } from 'sonner'
import type { DoctorReport, ModelOption, ProviderId, ProviderModels, ProviderStatus, Settings, UpdateState } from '@shared/types'

export type PanelTab = 'artifacts' | 'files' | 'browser'
export type SettingsSection = 'general' | 'agents' | 'connectors' | 'usage' | 'models' | 'appearance' | 'browser' | 'about'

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
  panelOpen: boolean
  panelTab: PanelTab
  panelWidth: number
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
  setPanel(open: boolean, tab?: PanelTab): void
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

function readLayout(): { sidebarOpen: boolean; panelOpen: boolean; panelWidth: number } {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}')
    return { sidebarOpen: raw.sidebarOpen ?? true, panelOpen: raw.panelOpen ?? false, panelWidth: raw.panelWidth ?? 480 }
  } catch {
    return { sidebarOpen: true, panelOpen: false, panelWidth: 480 }
  }
}

function saveLayout(s: Pick<AppState, 'sidebarOpen' | 'panelOpen' | 'panelWidth'>) {
  try {
    localStorage.setItem(LAYOUT_KEY, JSON.stringify({ sidebarOpen: s.sidebarOpen, panelOpen: s.panelOpen, panelWidth: s.panelWidth }))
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
  panelTab: 'files',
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
  setPanel(open, tab) {
    set({ panelOpen: open, ...(tab ? { panelTab: tab } : {}) })
    saveLayout(get())
  },
  setPanelWidth(w) {
    set({ panelWidth: Math.round(w) })
    saveLayout(get())
  },
  openSettings(section) {
    set({ settingsOpen: true, ...(section ? { settingsSection: section } : {}) })
  },
  closeSettings() {
    set({ settingsOpen: false })
  },
  setPalette(open) {
    set({ paletteOpen: open })
  },
  showDiff(runId, path) {
    set({ diff: { runId, path, nonce: Date.now() }, panelOpen: true, panelTab: 'files' })
    saveLayout(get())
  },
  showArtifact(threadId, id, version) {
    set({ artifactSel: { threadId, id, version, nonce: Date.now() }, panelOpen: true, panelTab: 'artifacts' })
    saveLayout(get())
  },
  setUpdateInfo(u) {
    const prev = get().updateInfo
    set({ updateInfo: u })
    if (u.status === 'ready' && prev.status !== 'ready') {
      sonner(`Worky ${u.version} is ready`, {
        description: 'Restart to finish updating. Running tasks are stopped.',
        duration: 20_000,
        action: { label: 'Restart', onClick: () => void window.worky.updater.install() }
      })
    }
  },
  showFile(path) {
    set({ preview: { path, nonce: Date.now() }, panelOpen: true, panelTab: 'files' })
    saveLayout(get())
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

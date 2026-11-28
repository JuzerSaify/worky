import { create } from 'zustand'
import { toast as sonner } from 'sonner'
import type { ProviderId, ProviderStatus, Settings } from '@shared/types'

export type PanelTab = 'files' | 'browser'
export type SettingsSection = 'general' | 'agents' | 'models' | 'appearance' | 'browser' | 'about'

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
  sidebarOpen: boolean
  panelOpen: boolean
  panelTab: PanelTab
  panelWidth: number
  settingsOpen: boolean
  settingsSection: SettingsSection
  paletteOpen: boolean
  /** A file the agent asked to show in the Files panel. */
  preview: { path: string; nonce: number } | null
  toasts: Toast[]

  load(): Promise<void>
  update(patch: Partial<Settings>): Promise<Settings>
  scan(): Promise<void>
  setSidebar(open: boolean): void
  setPanel(open: boolean, tab?: PanelTab): void
  setPanelWidth(w: number): void
  openSettings(section?: SettingsSection): void
  closeSettings(): void
  setPalette(open: boolean): void
  showFile(path: string): void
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
  ...readLayout(),
  panelTab: 'files',
  settingsOpen: false,
  settingsSection: 'general',
  paletteOpen: false,
  preview: null,
  toasts: [],

  async load() {
    const settings = await window.worky.settings.get()
    set({ settings })
    void get().scan()
  },
  async update(patch) {
    const settings = await window.worky.settings.update(patch)
    set({ settings })
    return settings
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

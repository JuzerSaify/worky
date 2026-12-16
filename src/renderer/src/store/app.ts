import { create } from 'zustand'
import type { CrashRecord } from '@shared/diagnostics'
import { useThreads } from './threads'
import { clampSidebar, SIDEBAR_WIDTH } from '@/lib/layout'
import { toast as sonner } from 'sonner'
import type { Settings, UpdateState } from '@shared/types'

export type PanelTab = 'agent' | 'artifacts' | 'files' | 'browser' | 'screen'
/** The main view: a chat (or the home screen), the bots roster, or Live. */
export type AppView = 'chat' | 'bots' | 'live'
export type SettingsSection = 'general' | 'preferences' | 'agent' | 'connectors' | 'usage' | 'memory' | 'skills' | 'appearance' | 'browser' | 'computer' | 'voice' | 'about'

interface Toast {
  id: string
  title: string
  description?: string
  tone?: 'default' | 'success' | 'danger'
}

/** Where a problem report starts: a title and description to fill in, or crashes to report. */
export interface ReportStart {
  title?: string
  what?: string
  crashes?: CrashRecord[]
}

interface AppState {
  settings: Settings | null
  /** Whether a DeepSeek key is saved (null until known), and its last characters. */
  deepseek: { hasKey: boolean; hint: string | null } | null
  sidebarOpen: boolean
  /** The sidebar's width, as dragged (SIDEBAR_MIN–SIDEBAR_MAX). */
  sidebarWidth: number
  /** Projects folded shut in the sidebar, by folder path. */
  foldedProjects: string[]
  /** The Files tab opens each file the agent writes or edits, while it's showing. */
  followAgent: boolean
  /** The main view: a chat (or the home screen), the bots roster, or Live. */
  view: AppView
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
  /** The problem report dialog, with anything to start it from (a failed reply, a crash). */
  report: ReportStart | null
  openReport(start?: ReportStart): void
  closeReport(): void
  settingsOpen: boolean
  settingsSection: SettingsSection
  paletteOpen: boolean
  shortcutsOpen: boolean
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
  refreshKey(): Promise<void>
  setKeyState(s: { hasKey: boolean; hint: string | null }): void
  setSidebar(open: boolean): void
  setSidebarWidth(w: number): void
  toggleProject(path: string): void
  setFollowAgent(on: boolean): void
  setView(view: AppView): void
  setPrivateMode(on: boolean): void
  setBotDialog(d: { id?: string; template?: string } | null): void
  /** Open (adding the tab if needed) or hide the panel. */
  setPanel(open: boolean, tab?: PanelTab): void
  closeTab(tab: PanelTab): void
  setProjectDialog(path: string | null): void
  setUpdateDialog(d: 'offer' | 'whatsnew' | null): void
  setPanelWidth(w: number): void
  /** Open a page in Worky's browser panel. */
  openInBrowser(url: string): void
  browseTo: { url: string; nonce: number } | null
  openSettings(section?: SettingsSection): void
  closeSettings(): void
  setPalette(open: boolean): void
  setShortcuts(open: boolean): void
  showFile(path: string): void
  showDiff(runId: string, path: string): void
  setUpdateInfo(u: UpdateState): void
  showArtifact(threadId: string, id: string, version?: number): void
  toast(t: Omit<Toast, 'id'>): void
  dismissToast(id: string): void
}

const LAYOUT_KEY = 'worky.layout.v1'

const TABS: PanelTab[] = ['agent', 'browser', 'screen', 'files', 'artifacts']

type Layout = Pick<AppState, 'sidebarOpen' | 'sidebarWidth' | 'foldedProjects' | 'followAgent' | 'panelOpen' | 'panelWidth' | 'panelTabs' | 'panelTab'>

function readLayout(): Layout {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_KEY) ?? '{}')
    const tabs = Array.isArray(raw.panelTabs) ? (raw.panelTabs as PanelTab[]).filter((t) => TABS.includes(t)) : []
    return {
      sidebarOpen: raw.sidebarOpen ?? true,
      sidebarWidth: typeof raw.sidebarWidth === 'number' ? clampSidebar(raw.sidebarWidth) : SIDEBAR_WIDTH,
      foldedProjects: Array.isArray(raw.foldedProjects) ? raw.foldedProjects.filter((p: unknown) => typeof p === 'string').slice(0, 200) : [],
      followAgent: raw.followAgent !== false,
      // The workspace starts closed; it opens when you or an agent opens something in it.
      panelOpen: false,
      panelWidth: raw.panelWidth ?? 480,
      panelTabs: tabs,
      panelTab: tabs.includes(raw.panelTab) ? raw.panelTab : (tabs[0] ?? 'files')
    }
  } catch {
    return { sidebarOpen: true, sidebarWidth: SIDEBAR_WIDTH, foldedProjects: [], followAgent: true, panelOpen: false, panelWidth: 480, panelTabs: [], panelTab: 'files' }
  }
}

function saveLayout(s: Layout) {
  try {
    localStorage.setItem(
      LAYOUT_KEY,
      JSON.stringify({ sidebarOpen: s.sidebarOpen, sidebarWidth: s.sidebarWidth, foldedProjects: s.foldedProjects, followAgent: s.followAgent, panelWidth: s.panelWidth, panelTabs: s.panelTabs, panelTab: s.panelTab })
    )
  } catch {
    /* storage unavailable */
  }
}

export const useApp = create<AppState>((set, get) => ({
  settings: null,
  deepseek: null,
  ...readLayout(),
  view: 'chat',
  privateMode: false,
  botDialog: null,
  browserPage: null,
  projectDialog: null,
  updateDialog: null,
  report: null,
  openReport(start) {
    set({ report: start ?? {} })
  },
  closeReport() {
    set({ report: null })
  },
  connectorsOpen: false,
  setConnectorsOpen(open) {
    set({ connectorsOpen: open })
  },
  settingsOpen: false,
  settingsSection: 'general',
  shortcutsOpen: false,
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
    void get().refreshKey()
  },
  async update(patch) {
    const settings = await window.worky.settings.update(patch)
    set({ settings })
    return settings
  },
  async refreshKey() {
    set({ deepseek: await window.worky.deepseek.status() })
  },
  setKeyState(deepseek) {
    set({ deepseek })
  },
  setSidebar(open) {
    set({ sidebarOpen: open })
    saveLayout(get())
  },
  setSidebarWidth(w) {
    set({ sidebarWidth: clampSidebar(w) })
    saveLayout(get())
  },
  setFollowAgent(on) {
    set({ followAgent: on })
    saveLayout(get())
  },
  toggleProject(path) {
    const folded = get().foldedProjects
    set({ foldedProjects: folded.includes(path) ? folded.filter((p) => p !== path) : [...folded, path] })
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
  browseTo: null,
  openInBrowser(url) {
    set({ browseTo: { url, nonce: Date.now() } })
    get().setPanel(true, 'browser')
  },
  setPanelWidth(w) {
    set({ panelWidth: Math.round(w) })
    saveLayout(get())
  },
  openSettings(section) {
    // Connectors have their own dialog now; older links into Settings land there.
    if (section === 'connectors') return set({ connectorsOpen: true, settingsOpen: false })
    // Older links to the agents and models pages land on the Agent page.
    if ((section as string) === 'agents' || (section as string) === 'models' || (section as string) === 'local') section = 'agent'
    set({ settingsOpen: true, ...(section ? { settingsSection: section } : {}) })
  },
  closeSettings() {
    set({ settingsOpen: false })
  },
  setPalette(open) {
    set({ paletteOpen: open })
  },
  setShortcuts(open) {
    set({ shortcutsOpen: open, ...(open ? { paletteOpen: false } : {}) })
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

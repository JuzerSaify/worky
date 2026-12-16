import { lazy, Suspense, useEffect, useRef, useState } from 'react'
import { Toaster } from 'sonner'
import { useApp } from '@/store/app'
import { useAgentEvents, useShortcuts, useTheme } from '@/hooks/useAppEffects'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Sidebar } from '@/layout/Sidebar'
import { ChatHeader } from '@/layout/ChatHeader'
import { ChatView } from '@/features/chat/ChatView'
import { AgentPanel } from '@/features/panel/AgentPanel'
import { CommandPalette } from '@/features/palette/CommandPalette'
import { ShortcutsDialog } from '@/features/shortcuts/ShortcutsDialog'
import { ProjectDialog } from '@/features/projects/ProjectDialog'
import { BotsView } from '@/features/bots/BotsView'
import { LiveView } from '@/features/live/LiveView'
import { BotDialog } from '@/features/bots/BotDialog'
import { useBotScheduler } from '@/features/bots/scheduler'
import { useThreads } from '@/store/threads'
import { useBots } from '@/store/bots'
import { MIN_CHAT, MIN_PANEL, useWindowWidth } from '@/lib/layout'

// Screens that aren't on the first view load the first time they open, which keeps launch fast.
const SettingsDialog = lazy(() => import('@/features/settings/SettingsDialog').then((m) => ({ default: m.SettingsDialog })))
const ConnectorsDialog = lazy(() => import('@/features/connectors/ConnectorsSettings').then((m) => ({ default: m.ConnectorsDialog })))
const UpdateDialog = lazy(() => import('@/features/updates/UpdateDialog').then((m) => ({ default: m.UpdateDialog })))
const ReportDialog = lazy(() => import('@/features/report/ReportDialog').then((m) => ({ default: m.ReportDialog })))
const Onboarding = lazy(() => import('@/features/onboarding/Onboarding').then((m) => ({ default: m.Onboarding })))

/** Mounts a lazy screen once it's first wanted, then keeps it (so its closing animation plays). */
function Later({ when, children }: { when: boolean; children: React.ReactNode }) {
  const [wanted, setWanted] = useState(when)
  useEffect(() => {
    if (when) setWanted(true)
  }, [when])
  return wanted ? <Suspense fallback={null}>{children}</Suspense> : null
}

/** Folds the sidebar away while the workspace panel needs the room, and brings it back after. */
function useAutoSidebar() {
  const width = useWindowWidth()
  const sidebarOpen = useApp((s) => s.sidebarOpen)
  const sidebarWidth = useApp((s) => s.sidebarWidth)
  const panelOpen = useApp((s) => s.panelOpen)
  const setSidebar = useApp((s) => s.setSidebar)
  const autoHidden = useRef(false)
  useEffect(() => {
    const cramped = width - sidebarWidth - MIN_PANEL < MIN_CHAT
    if (panelOpen && sidebarOpen && cramped) {
      autoHidden.current = true
      setSidebar(false)
    } else if (autoHidden.current && !sidebarOpen && (!panelOpen || !cramped)) {
      autoHidden.current = false
      setSidebar(true)
    }
  }, [width, sidebarWidth, panelOpen, sidebarOpen, setSidebar])
  // A sidebar the user opens or closes by hand is theirs again.
  useEffect(() => {
    if (sidebarOpen) autoHidden.current = false
  }, [sidebarOpen])
}

/** After a crash, offers to report it: on the next start, or at once if the window survived. */
function useCrashPrompt() {
  useEffect(() => {
    const offer = (crashes: import('@shared/diagnostics').CrashRecord[]) => {
      const s = useApp.getState()
      if (!crashes.length || s.settings?.prefs?.crashPrompt === false || s.report) return
      s.openReport({ crashes })
    }
    // Give the window a moment to settle first, so it doesn't open over the first paint.
    const t = setTimeout(() => void window.worky.diagnostics.pending().then(offer), 1500)
    const off = window.worky.diagnostics.onCrash((c) => offer([c]))
    return () => {
      clearTimeout(t)
      off()
    }
  }, [])
}

/** Opening any chat (from search, a notification, a bot) brings the chat view back. */
function useChatFollowsActive() {
  useEffect(
    () =>
      useThreads.subscribe((s, prev) => {
        if (s.activeId === prev.activeId) return
        if (s.activeId) useApp.getState().setView('chat')
        // Opening a bot's chat, or leaving it, reads what it said.
        const seen = useBots.getState().markSeen
        for (const id of [prev.activeId, s.activeId]) {
          const botId = id ? s.threads[id]?.botId : undefined
          if (botId) seen(botId)
        }
      }),
    []
  )
}

function Shell() {
  const view = useApp((s) => s.view)
  const botDialog = useApp((s) => s.botDialog)
  const settingsOpen = useApp((s) => s.settingsOpen)
  const connectorsOpen = useApp((s) => s.connectorsOpen)
  const updateDialog = useApp((s) => s.updateDialog)
  const report = useApp((s) => s.report)
  useShortcuts()
  useCrashPrompt()
  useAutoSidebar()
  useChatFollowsActive()
  useBotScheduler()
  return (
    <div className="relative flex h-full">
      <Sidebar />
      <main className="flex min-w-0 flex-1 flex-col bg-background">
        <ChatHeader />
        <div className="min-h-0 flex-1">{view === 'bots' ? <BotsView /> : view === 'live' ? <LiveView /> : <ChatView />}</div>
      </main>
      {view === 'chat' && <AgentPanel />}
      <Later when={botDialog !== null}>
        <BotDialog />
      </Later>
      <Later when={settingsOpen}>
        <SettingsDialog />
      </Later>
      <ProjectDialog />
      <Later when={updateDialog !== null}>
        <UpdateDialog />
      </Later>
      <Later when={connectorsOpen}>
        <ConnectorsDialog />
      </Later>
      <Later when={report !== null}>
        <ReportDialog />
      </Later>
      <CommandPalette />
      <ShortcutsDialog />
    </div>
  )
}

export function App() {
  const settings = useApp((s) => s.settings)
  const load = useApp((s) => s.load)

  useEffect(() => {
    void load()
  }, [load])
  useTheme(settings?.theme)
  useAgentEvents()

  const dark = settings?.theme === 'dark' || (settings?.theme === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches)

  if (!settings) return <div className="h-full bg-background" />
  return (
    <TooltipProvider delayDuration={400}>
      {settings.onboarded ? (
        <Shell />
      ) : (
        <Suspense fallback={<div className="h-full bg-background" />}>
          <Onboarding />
        </Suspense>
      )}
      <Toaster position="bottom-center" theme={dark ? 'dark' : 'light'} toastOptions={{ className: 'rounded-xl' }} />
    </TooltipProvider>
  )
}

import { useEffect, useRef } from 'react'
import { Toaster } from 'sonner'
import { useApp } from '@/store/app'
import { useAgentEvents, useShortcuts, useTheme } from '@/hooks/useAppEffects'
import { TooltipProvider } from '@/components/ui/tooltip'
import { Sidebar } from '@/layout/Sidebar'
import { ChatHeader } from '@/layout/ChatHeader'
import { ChatView } from '@/features/chat/ChatView'
import { AgentPanel } from '@/features/panel/AgentPanel'
import { SettingsDialog } from '@/features/settings/SettingsDialog'
import { CommandPalette } from '@/features/palette/CommandPalette'
import { Onboarding } from '@/features/onboarding/Onboarding'
import { ProjectDialog } from '@/features/projects/ProjectDialog'
import { UpdateDialog } from '@/features/updates/UpdateDialog'
import { MIN_CHAT, MIN_PANEL, SIDEBAR_WIDTH, useWindowWidth } from '@/lib/layout'

/** Folds the sidebar away while the workspace panel needs the room, and brings it back after. */
function useAutoSidebar() {
  const width = useWindowWidth()
  const sidebarOpen = useApp((s) => s.sidebarOpen)
  const panelOpen = useApp((s) => s.panelOpen)
  const setSidebar = useApp((s) => s.setSidebar)
  const autoHidden = useRef(false)
  useEffect(() => {
    const cramped = width - SIDEBAR_WIDTH - MIN_PANEL < MIN_CHAT
    if (panelOpen && sidebarOpen && cramped) {
      autoHidden.current = true
      setSidebar(false)
    } else if (autoHidden.current && !sidebarOpen && (!panelOpen || !cramped)) {
      autoHidden.current = false
      setSidebar(true)
    }
  }, [width, panelOpen, sidebarOpen, setSidebar])
  // A sidebar the user opens or closes by hand is theirs again.
  useEffect(() => {
    if (sidebarOpen) autoHidden.current = false
  }, [sidebarOpen])
}

function Shell() {
  const sidebarOpen = useApp((s) => s.sidebarOpen)
  useShortcuts()
  useAutoSidebar()
  return (
    <div className="relative flex h-full">
      {sidebarOpen && <Sidebar />}
      <main className="flex min-w-0 flex-1 flex-col bg-background">
        <ChatHeader />
        <div className="min-h-0 flex-1">
          <ChatView />
        </div>
      </main>
      <AgentPanel />
      <SettingsDialog />
      <ProjectDialog />
      <UpdateDialog />
      <CommandPalette />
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
      {settings.onboarded ? <Shell /> : <Onboarding />}
      <Toaster position="bottom-center" theme={dark ? 'dark' : 'light'} toastOptions={{ className: 'rounded-xl' }} />
    </TooltipProvider>
  )
}

import { useEffect } from 'react'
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

function Shell() {
  const sidebarOpen = useApp((s) => s.sidebarOpen)
  useShortcuts()
  return (
    <div className="flex h-full">
      {sidebarOpen && <Sidebar />}
      <main className="flex min-w-0 flex-1 flex-col bg-background">
        <ChatHeader />
        <div className="min-h-0 flex-1">
          <ChatView />
        </div>
      </main>
      <AgentPanel />
      <SettingsDialog />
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

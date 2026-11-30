import { PanelLeftOpen, PanelRight, PanelRightClose, SquarePen } from '@/components/icons'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { WorkspaceMenu } from '@/components/pickers'
import { cn, isMac, hotkey } from '@/lib/utils'
import { startNewTask } from '@/lib/run'

function IconTip({ label, kbd, children }: { label: string; kbd?: string; children: React.ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="bottom">
        {label}
        {kbd && <Kbd className="ml-1">{kbd}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

/** Top bar of the chat column. Doubles as the window drag region. */
export function ChatHeader() {
  const sidebarOpen = useApp((s) => s.sidebarOpen)
  const setSidebar = useApp((s) => s.setSidebar)
  const panelOpen = useApp((s) => s.panelOpen)
  const setPanel = useApp((s) => s.setPanel)
  const title = useThreads((s) => (s.activeId ? s.threads[s.activeId]?.title : undefined))
  const hasMessages = useThreads((s) => (s.activeId ? (s.threads[s.activeId]?.messages.length ?? 0) > 0 : false))

  return (
    <header
      className={cn(
        'drag flex h-12 shrink-0 items-center gap-1 px-3',
        !sidebarOpen && isMac && 'pl-[82px]',
        !panelOpen && !isMac && 'pr-[148px]'
      )}
    >
      {!sidebarOpen && (
        <>
          <IconTip label="Open sidebar" kbd={hotkey('B')}>
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={() => setSidebar(true)} aria-label="Open sidebar">
              <PanelLeftOpen />
            </Button>
          </IconTip>
          <IconTip label="New chat" kbd={hotkey('N')}>
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={startNewTask} aria-label="New chat">
              <SquarePen />
            </Button>
          </IconTip>
        </>
      )}
      <div className="min-w-0 flex-1 truncate px-2 text-sm font-medium">{hasMessages ? title : ''}</div>
      <WorkspaceMenu />
      <IconTip label={panelOpen ? 'Hide workspace' : 'Show workspace'} kbd={hotkey('J')}>
        <Button
          variant="ghost"
          size="icon-sm"
          className={cn('text-muted-foreground', panelOpen && 'bg-accent text-foreground')}
          onClick={() => setPanel(!panelOpen)}
          aria-label="Toggle workspace panel"
        >
          {panelOpen ? <PanelRightClose /> : <PanelRight />}
        </Button>
      </IconTip>
    </header>
  )
}

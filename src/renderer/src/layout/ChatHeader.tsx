import { Ghost, PanelRight, PanelRightClose, Pencil, Play } from '@/components/icons'
import { useApp } from '@/store/app'
import { useThreads, activeRunFor } from '@/store/threads'
import { scheduleLabel, useBots } from '@/store/bots'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { BotTile } from '@/features/bots/BotTile'
import { cn, isMac, hotkey } from '@/lib/utils'
import { runBot } from '@/lib/run'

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

/** Top bar of the main column. Doubles as the window drag region. */
export function ChatHeader() {
  const sidebarOpen = useApp((s) => s.sidebarOpen)
  const panelOpen = useApp((s) => s.panelOpen)
  const setPanel = useApp((s) => s.setPanel)
  const view = useApp((s) => s.view)
  const privateMode = useApp((s) => s.privateMode)
  const setPrivate = useApp((s) => s.setPrivateMode)
  const setBotDialog = useApp((s) => s.setBotDialog)
  const thread = useThreads((s) => (s.activeId ? s.threads[s.activeId] : undefined))
  const running = useThreads((s) => Boolean(s.activeId && activeRunFor(s.threads[s.activeId])))
  const bot = useBots((s) => (thread?.botId ? s.bots[thread.botId] : undefined))
  const hasMessages = (thread?.messages.length ?? 0) > 0
  const home = view === 'chat' && !thread

  return (
    <header className={cn('drag flex h-12 shrink-0 items-center gap-1.5 px-3', !sidebarOpen && isMac && 'pl-4', !panelOpen && !isMac && 'pr-[148px]')}>
      {view === 'chat' && bot ? (
        <div className="flex min-w-0 items-center gap-2.5 pl-1">
          <BotTile bot={bot} size={26} />
          <span className="truncate text-[14px] font-semibold">{bot.name}</span>
          <span className="hidden truncate text-[12.5px] text-muted-foreground sm:inline">{scheduleLabel(bot)}</span>
        </div>
      ) : (
        <div className="min-w-0 truncate px-2 text-[14px] font-medium">{view === 'chat' && hasMessages ? thread?.title : ''}</div>
      )}
      {thread?.private && (
        <span className="ml-1 inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-0.5 text-[12px] text-muted-foreground">
          <Ghost className="size-3.5" /> Private
        </span>
      )}
      <div className="flex-1" />

      {view === 'chat' && bot && (
        <>
          <IconTip label={`Edit ${bot.name}`}>
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={() => setBotDialog({ id: bot.id })} aria-label={`Edit ${bot.name}`}>
              <Pencil />
            </Button>
          </IconTip>
          <Button variant="outline" size="sm" className="h-8 rounded-full px-3" disabled={running || !bot.task.trim()} onClick={() => runBot(bot, { show: true })}>
            <Play /> Run now
          </Button>
        </>
      )}

      {home && (
        <IconTip label={privateMode ? 'Private chat is on: not saved, not remembered' : 'Private chat: not saved, not remembered'}>
          <button
            onClick={() => setPrivate(!privateMode)}
            aria-pressed={privateMode}
            className={cn(
              'no-drag flex h-8 items-center gap-1.5 rounded-full px-3 text-[13px] font-medium transition-colors',
              privateMode ? 'bg-foreground text-background' : 'text-muted-foreground hover:bg-accent hover:text-foreground'
            )}
          >
            <Ghost className="size-4" /> Private
          </button>
        </IconTip>
      )}

      {view === 'chat' && hasMessages && (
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
      )}
    </header>
  )
}

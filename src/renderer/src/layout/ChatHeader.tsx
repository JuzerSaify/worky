import { Ghost, PanelLeftClose, PanelRight, PanelRightClose, Play } from '@/components/icons'
import { useApp } from '@/store/app'
import { useThreads, activeRunFor, agentOf, lastPlanOf } from '@/store/threads'
import { useBots } from '@/store/bots'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { BotTile } from '@/features/bots/BotTile'
import { ChatAvatar } from '@/components/chat-avatar'
import { useAgentMood } from '@/features/mascot/mood'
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

const chip = 'no-drag inline-flex h-10 max-w-[min(440px,100%)] min-w-0 items-center gap-2 rounded-full border bg-card pr-4 pl-1.5 text-[14px] font-semibold shadow-xs'

/**
 * Top bar of the main column, and the window's drag region: who you're talking to in a chip in the
 * middle, and the one or two actions that matter on the right.
 */
export function ChatHeader() {
  const panelOpen = useApp((s) => s.panelOpen)
  const sidebarOpen = useApp((s) => s.sidebarOpen)
  const setSidebar = useApp((s) => s.setSidebar)
  const setPanel = useApp((s) => s.setPanel)
  const view = useApp((s) => s.view)
  const privateMode = useApp((s) => s.privateMode)
  const setPrivate = useApp((s) => s.setPrivateMode)
  const panelTab = useApp((s) => s.panelTab)
  const thread = useThreads((s) => (s.activeId ? s.threads[s.activeId] : undefined))
  const running = useThreads((s) => Boolean(s.activeId && activeRunFor(s.threads[s.activeId])))
  const bot = useBots((s) => (thread?.botId ? s.bots[thread.botId] : undefined))
  const mood = useAgentMood(thread?.id ?? '__none__')
  const hasMessages = (thread?.messages.length ?? 0) > 0
  const home = view === 'chat' && !thread
  const agent = useThreads((s) => (s.activeId ? agentOf(s.threads[s.activeId]) : undefined))
  const last = useThreads((s) => (s.activeId ? lastPlanOf(s.threads[s.activeId]) : undefined))
  const aboutOpen = panelOpen && panelTab === 'agent'
  // Like tapping a contact's name: the chip opens who you're talking to.
  const toggleAbout = (e: React.MouseEvent<HTMLElement>) => {
    e.currentTarget.blur()
    setPanel(!aboutOpen, aboutOpen ? undefined : 'agent')
  }

  return (
    <header className={cn('drag grid h-14 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-2 px-3', !panelOpen && !isMac && 'pr-[148px]')}>
      <div className="flex min-w-0 items-center gap-2">
        {sidebarOpen && (
          <IconTip label="Hide sidebar" kbd={hotkey('B')}>
            <Button
              variant="ghost"
              size="icon-sm"
              className="no-drag text-muted-foreground"
              onClick={(e) => {
                e.currentTarget.blur()
                setSidebar(false)
              }}
              aria-label="Hide sidebar"
            >
              <PanelLeftClose />
            </Button>
          </IconTip>
        )}
        {thread?.private && (
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-[12px] text-muted-foreground">
            <Ghost className="size-3.5" /> Private
          </span>
        )}
      </div>

      <div className="flex min-w-0 justify-center">
        {view === 'chat' && bot ? (
          <IconTip label={aboutOpen ? 'Hide details' : `About ${bot.name}`}>
            <button className={cn(chip, 'transition-colors hover:bg-accent', aboutOpen && 'bg-accent')} onClick={toggleAbout} aria-pressed={aboutOpen}>
              <BotTile bot={bot} size={28} tile={false} mood={mood} />
              <span className="truncate">{bot.name}</span>
            </button>
          </IconTip>
        ) : view === 'chat' && hasMessages && thread ? (
          <IconTip label={aboutOpen ? 'Hide details' : 'About this chat'}>
            <button className={cn(chip, 'transition-colors hover:bg-accent', aboutOpen && 'bg-accent')} onClick={toggleAbout} aria-pressed={aboutOpen}>
              <ChatAvatar agent={agent} model={last?.model} label={last?.modelLabel} size={28} className="border-0 bg-muted" />
              <span className="truncate">{thread.title}</span>
            </button>
          </IconTip>
        ) : null}
      </div>

      <div className="flex min-w-0 items-center justify-end gap-1.5">
        {view === 'chat' && bot && (
          <Button variant="outline" size="sm" className="no-drag h-9 rounded-full px-4" disabled={running || !bot.task.trim()} onClick={() => runBot(bot, { show: true })}>
            <Play /> Run now
          </Button>
        )}

        {home && (
          <IconTip label={privateMode ? 'Private chat is on: not saved, not remembered' : 'Private chat: not saved, not remembered'}>
            <button
              onClick={() => setPrivate(!privateMode)}
              aria-pressed={privateMode}
              className={cn(
                'no-drag flex h-9 items-center gap-1.5 rounded-full border px-4 text-[13.5px] font-medium transition-colors',
                privateMode ? 'border-foreground bg-foreground text-background' : 'bg-card text-foreground/80 hover:bg-accent hover:text-foreground'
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
              className={cn('no-drag text-muted-foreground', panelOpen && 'bg-accent text-foreground')}
              onClick={(e) => {
                e.currentTarget.blur()
                setPanel(!panelOpen)
              }}
              aria-label="Toggle workspace panel"
            >
              {panelOpen ? <PanelRightClose /> : <PanelRight />}
            </Button>
          </IconTip>
        )}
      </div>
    </header>
  )
}

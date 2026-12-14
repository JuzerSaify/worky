import { Clock, Ellipsis, Pause, Pencil, Pin, PinOff, Play, Plus, Trash2 } from '@/components/icons'
import { PROVIDERS } from '@shared/providers'
import { useApp } from '@/store/app'
import { BOT_TEMPLATES, botList, nextRun, scheduleLabel, useBots, whenLabel, type Bot } from '@/store/bots'
import { activeRunFor, useThreads, waitingOnUser } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/form'
import { Mascot } from '@/features/mascot/Mascot'
import { BotTile } from './BotTile'
import { openBot, runBot } from '@/lib/run'
import { cn } from '@/lib/utils'

/** The roster: every bot at a glance, what it's doing, and when it runs next. */
export function BotsView() {
  const bots = botList(useBots((s) => s.bots))
  const setDialog = useApp((s) => s.setBotDialog)
  const mascot = useApp((s) => s.settings?.proactive?.mascot !== false)
  const used = new Set(bots.map((b) => b.name))
  const templates = BOT_TEMPLATES.filter((t) => !used.has(t.name))

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[920px] px-6 pt-8 pb-16">
        <div className="flex items-end gap-4">
          <div className="min-w-0 flex-1">
            <h1 className="text-[28px] font-semibold tracking-[-0.025em]">Bots</h1>
            <p className="mt-1 text-[14px] text-muted-foreground">Agents that stay. Each keeps its own chat and instructions, and can work on a schedule.</p>
          </div>
          <Button className="h-9 rounded-full px-4" onClick={() => setDialog({})}>
            <Plus /> New bot
          </Button>
        </div>

        {bots.length === 0 ? (
          <div className="mt-10 flex flex-col items-center rounded-3xl border border-dashed px-6 py-10 text-center">
            {mascot && <Mascot size={72} mood="hello" />}
            <h2 className="mt-4 text-[17px] font-semibold tracking-[-0.01em]">Your first bot works while you don’t</h2>
            <p className="mt-1.5 max-w-[440px] text-[13.5px] leading-relaxed text-muted-foreground">
              Give it a job, like a morning brief or a code review, and a time. It runs with your agents, your apps and your memory, and leaves the result in its chat.
            </p>
          </div>
        ) : (
          <div className="mt-7 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {bots.map((b) => (
              <BotCard key={b.id} bot={b} />
            ))}
          </div>
        )}

        {templates.length > 0 && (
          <>
            <h2 className="mt-10 text-[13px] font-medium text-muted-foreground">Start from a template</h2>
            <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {templates.map((t) => (
                <button key={t.key} onClick={() => setDialog({ template: t.key })} className="pro-card flex items-start gap-3 rounded-2xl border bg-card p-4 text-left">
                  <BotTile bot={t} size={36} />
                  <span className="min-w-0">
                    <span className="block text-[14px] font-medium">{t.name}</span>
                    <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{t.about}</span>
                    <span className="mt-2 inline-flex items-center gap-1 text-[11.5px] text-muted-foreground">
                      <Clock className="size-3" /> {scheduleLabel(t)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

function BotCard({ bot }: { bot: Bot }) {
  const setDialog = useApp((s) => s.setBotDialog)
  const edit = useBots((s) => s.edit)
  const remove = useBots((s) => s.remove)
  const running = useThreads((s) => Boolean(bot.threadId && activeRunFor(s.threads[bot.threadId])))
  const waiting = useThreads((s) => Boolean(bot.threadId && waitingOnUser(s.threads[bot.threadId])))
  const next = bot.paused ? null : nextRun(bot, Date.now(), bot.lastRun)
  const status = waiting ? 'Needs your OK' : running ? 'Working…' : bot.paused ? 'Paused' : next ? `Next: ${whenLabel(next)}` : bot.lastRun ? `Last run: ${whenLabel(bot.lastRun)}` : 'Hasn’t run yet'

  return (
    <div className="group flex flex-col rounded-2xl border bg-card p-4 transition-shadow hover:shadow-[var(--elev-sm)]">
      <div className="flex items-start gap-3">
        <button onClick={() => openBot(bot)} className="rounded-xl" aria-label={`Open ${bot.name}`}>
          <BotTile bot={bot} size={44} />
        </button>
        <div className="min-w-0 flex-1">
          <button onClick={() => openBot(bot)} className="block max-w-full truncate text-left text-[15px] font-semibold tracking-[-0.01em] hover:underline">
            {bot.name}
          </button>
          <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-muted-foreground">{bot.about || bot.instructions || 'No description'}</p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="-mt-1 -mr-1 flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground" aria-label={`${bot.name} options`}>
              <Ellipsis className="size-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48 rounded-xl">
            <DropdownMenuItem onSelect={() => setDialog({ id: bot.id })}>
              <Pencil /> Edit
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => edit(bot.id, { pinned: !bot.pinned })}>
              {bot.pinned ? <PinOff /> : <Pin />} {bot.pinned ? 'Unpin from the top' : 'Pin to the top'}
            </DropdownMenuItem>
            {bot.schedule !== 'off' && (
              <DropdownMenuItem onSelect={() => edit(bot.id, { paused: !bot.paused })}>
                {bot.paused ? <Play /> : <Pause />} {bot.paused ? 'Resume schedule' : 'Pause schedule'}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => remove(bot.id)}>
              <Trash2 /> Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-1.5 text-[11.5px]">
        <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-0.5 text-muted-foreground">
          <Clock className="size-3" /> {scheduleLabel(bot)}
        </span>
        {bot.provider !== 'auto' && <span className="rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{PROVIDERS[bot.provider].name}</span>}
        {bot.workspace && <span className="max-w-[140px] truncate rounded-full bg-muted px-2 py-0.5 text-muted-foreground">{bot.workspace.split(/[\\/]/).filter(Boolean).pop()}</span>}
      </div>

      <div className="mt-auto flex items-center gap-2 pt-4">
        <span className={cn('flex min-w-0 flex-1 items-center gap-1.5 truncate text-[12px]', waiting ? 'text-warning' : 'text-muted-foreground')}>
          {running && !waiting && <Spinner className="size-3" />}
          {status}
        </span>
        <Button variant="outline" size="sm" className="h-8 rounded-full px-3" disabled={running || !bot.task.trim()} onClick={() => runBot(bot, { show: true })}>
          <Play /> Run
        </Button>
      </div>
    </div>
  )
}

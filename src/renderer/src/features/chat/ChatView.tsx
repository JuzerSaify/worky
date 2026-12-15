import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AppWindow, ArrowDown, ArrowRight, Bell, Camera, Clock, Compass, GitCompare, Globe, History, Monitor, Pencil, Play, RefreshCw, Search } from '@/components/icons'
import { ProviderIcon } from '@/components/brand'
import { shareScreen } from '@/store/computer'
import type { ProactiveItem } from '@shared/types'
import { Mascot, type MascotMood } from '@/features/mascot/Mascot'
import { BotTile } from '@/features/bots/BotTile'
import { scheduleLabel, useBots } from '@/store/bots'
import { useAgentMood } from '@/features/mascot/mood'
import { useProactive } from '@/features/home/proactive'
import { READY_TASKS, type ReadyTask } from '@/features/home/readyTasks'
import { useApp } from '@/store/app'
import { DeepSeekSetup } from '@/components/providers'
import { activeRunFor, useThreads } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { runBot, sendPrompt } from '@/lib/run'
import { Composer } from './Composer'
import { AssistantMessage, UserMessage } from './MessageView'

/** What Worky can do, one card each: clicking fills the composer (or runs it, for project work). */
const CARDS: { label: string; detail: string; icon: ReactNode; text: string; project?: boolean; fresh?: boolean; screen?: boolean }[] = [
  { label: 'Use my computer', detail: 'Work in your desktop apps while you watch', icon: <Monitor />, text: 'Use my computer to ', fresh: true },
  { label: 'Ask about my screen', detail: 'Worky reads your open windows live', icon: <Camera />, text: 'Look at my screen and ', screen: true, fresh: true },
  { label: 'Research', detail: 'Search, read and cite the web', icon: <Search />, text: 'Research ' },
  { label: 'Browse', detail: 'Do it on a website, step by step', icon: <Globe />, text: 'Use the browser to ' },
  { label: 'Build', detail: 'An app, a page or a prototype', icon: <AppWindow />, text: 'Build an interactive prototype of ' },
  { label: 'Review code', detail: 'Your uncommitted changes, bugs first', icon: <GitCompare />, text: 'Review my uncommitted changes like a senior engineer: bugs and risky edge cases first.', project: true },
  { label: 'Write', detail: 'Drafts, emails, docs and reports', icon: <Pencil />, text: 'Write ' }
]

const KIND_ICON: Record<ProactiveItem['kind'], ReactNode> = {
  attention: <Bell />,
  resume: <History />,
  review: <GitCompare />,
  idea: <Compass />,
  routine: <Clock />
}

/** Lines the mascot says when you poke it. */
const POKES = [
  'Hand me a task and I’ll pick the best agent for it.',
  'I can use your files, the browser and your connected apps.',
  'Tip: type / for ready-made requests, or @ to add a file.',
  'Say “remember…” and every agent will know it next time.',
  'Make a bot and I’ll run it for you on a schedule.',
  'That tickles.'
]

/** The line under the greeting: what needs you first, then the brief. */
function homeLine(items: ProactiveItem[], greeting: string | undefined, mood: MascotMood): string {
  if (mood === 'waiting') return 'An agent is waiting for your OK.'
  if (mood === 'working' || mood === 'thinking') return 'I’m on it. You can start something else meanwhile.'
  if (mood === 'sad') return 'That one hit a problem. Want me to try again?'
  if (mood === 'happy') return 'Done. Have a look when you’re ready.'
  const urgent = items.find((i) => i.kind === 'attention')
  if (urgent) return `${urgent.title}: ${urgent.detail}.`
  return greeting || 'Ask anything, or give me a task to do.'
}


/** Fills the composer and puts the caret at the end. */
function prefill(text: string) {
  window.dispatchEvent(new CustomEvent('worky:prefill', { detail: text }))
}

/** The home screen: Worky, one input, quick starts, and what's worth doing next. */
function EmptyState() {
  const settings = useApp((s) => s.settings)!
  const key = useApp((s) => s.deepseek)
  const privateMode = useApp((s) => s.privateMode)
  const setActive = useThreads((s) => s.setActive)
  const ready = key?.hasKey === true
  const first = settings.userName?.trim().split(/\s+/)[0]
  const mascotOn = settings.proactive?.mascot !== false
  const mood = useAgentMood()
  const { items, greeting: brief, source, loading, refresh } = useProactive()
  // The local fallback greeting only repeats the heading; a real brief from DeepSeek says more.
  const greeting = source === 'deepseek' ? brief : undefined
  const [poke, setPoke] = useState<number | null>(null)
  const line = privateMode ? 'It isn’t saved to history, and nothing goes to memory.' : poke !== null ? POKES[poke % POKES.length] : homeLine(items, greeting, mood)
  useEffect(() => {
    if (poke === null) return
    const t = setTimeout(() => setPoke(null), 4200)
    return () => clearTimeout(t)
  }, [poke])

  const open = (item: ProactiveItem) => {
    if (item.threadId) setActive(item.threadId)
    else if (item.prompt) void sendPrompt(item.prompt)
  }
  const cards = CARDS.filter((c) => !c.project || settings.workspace).slice(0, 5)
  const shown = privateMode ? [] : items.slice(0, 3)
  const toast = useApp((s) => s.toast)
  const pick = (c: (typeof CARDS)[number]) => {
    if (c.project) return void sendPrompt(c.text)
    if (c.screen) return void shareScreen(c.text).catch((e) => toast({ title: 'Couldn’t start that', description: String(e?.message ?? e), tone: 'danger' }))
    prefill(c.text)
  }

  const chats = useThreads((s) => Object.values(s.threads).filter((t) => !t.botId && t.messages.length > 0).length)
  // New users get ready tasks to try; once they have a few chats, the "For you" brief takes over.
  const showGallery = !privateMode && (chats < 6 || shown.length === 0)
  const tryTask = (t: ReadyTask) => {
    if (!ready) return prefill(t.prompt)
    void sendPrompt(t.prompt)
  }

  const status = privateMode || mood !== 'idle' || items.some((i) => i.kind === 'attention') || greeting ? line : null
  return (
    <div className="scroll-thin relative flex h-full overflow-y-auto">
      <div className="relative m-auto w-full max-w-[780px] px-6 pt-10 pb-[14vh]">
        <div className="flex flex-col items-center text-center">
          {mascotOn && mood !== 'idle' && !privateMode && <Mascot size={44} mood={mood} className="mb-3" />}
          <h1 className="home-title text-[30px] leading-tight font-medium tracking-[-0.025em]">
            {privateMode ? 'Private chat' : first ? `What can I help with, ${first}?` : 'What can I help with?'}
          </h1>
          {status && (
            <p key={status} className="fade-line mt-2 max-w-[560px] text-[14.5px] leading-relaxed text-muted-foreground">
              {status}
            </p>
          )}
        </div>

        <div className={cn('mt-7', privateMode && 'private-composer')}>
          <Composer autoFocus placeholder={privateMode ? 'Ask privately' : 'Ask anything'} />
        </div>

        {key && !ready && (
          <div className="rise-in mt-4 rounded-2xl border bg-card p-4">
            <div className="mb-3 flex items-center gap-2 text-[13.5px] font-medium">
              <ProviderIcon size={14} /> Connect DeepSeek so Worky can start working
            </div>
            <DeepSeekSetup />
          </div>
        )}

        {!privateMode && (
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            {cards.map((c, i) => (
              <button
                key={c.label}
                onClick={() => pick(c)}
                disabled={c.project && !ready}
                title={c.detail}
                style={{ animationDelay: `${i * 30}ms` }}
                className="rise-in inline-flex h-9 items-center gap-2 rounded-full border bg-background px-3.5 text-[13.5px] text-foreground/85 transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50 [&_svg]:size-4 [&_svg]:text-muted-foreground"
              >
                {c.icon}
                {c.label}
              </button>
            ))}
          </div>
        )}

        {showGallery && (
          <section className="mx-auto mt-10 max-w-[680px]">
            <div className="mb-2 flex items-baseline gap-2 px-1">
              <h2 className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Try a ready task</h2>
              <span className="text-[12px] text-muted-foreground/80">One click to start. You can stop it at any time</span>
            </div>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {READY_TASKS.map((t, i) => (
                <button
                  key={t.id}
                  onClick={() => tryTask(t)}
                  title={t.prompt}
                  style={{ animationDelay: `${i * 35}ms` }}
                  className="rise-in group flex items-center gap-3 rounded-2xl border bg-card px-3 py-2.5 text-left transition-[background-color,border-color,transform] hover:-translate-y-px hover:border-foreground/15 hover:bg-accent/50"
                >
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted text-foreground/75 transition-colors group-hover:bg-background [&_svg]:size-4">{t.icon}</span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-[13.5px] leading-snug font-medium">{t.title}</span>
                    <span className="mt-0.5 block truncate text-[12px] leading-snug text-muted-foreground">{t.detail}</span>
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}

        {shown.length > 0 && (
          <section className="mx-auto mt-10 max-w-[620px]">
            <div className="mb-1 flex items-center gap-2 px-3">
              <h2 className="text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">For you</h2>
              <div className="flex-1" />
              <button
                onClick={refresh}
                disabled={loading}
                aria-label="Refresh suggestions"
                className="flex size-6 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50 [&_svg]:size-3.5"
              >
                <RefreshCw className={loading ? 'animate-spin' : ''} />
              </button>
            </div>
            {shown.map((item, i) => (
              <button
                key={item.id}
                onClick={() => open(item)}
                disabled={!item.threadId && !ready}
                style={{ animationDelay: `${i * 50}ms` }}
                className="rise-in group flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors hover:bg-accent/70 disabled:opacity-50"
              >
                <span className={cn('flex size-8 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground [&_svg]:size-4', item.kind === 'attention' && 'bg-warning/12 text-warning')}>
                  {KIND_ICON[item.kind]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[14px] font-medium">{item.title}</span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">{item.detail}</span>
                </span>
                <ArrowRight className="size-4 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100" />
              </button>
            ))}
          </section>
        )}
      </div>
    </div>
  )
}

/** A bot's chat before its first run: who it is, when it runs, and a button to run it now. */
function BotIntro({ threadId }: { threadId: string }) {
  const botId = useThreads((s) => s.threads[threadId]?.botId)
  const bot = useBots((s) => (botId ? s.bots[botId] : undefined))
  const setBotDialog = useApp((s) => s.setBotDialog)
  const mood = useAgentMood(threadId)
  if (!bot) return <EmptyState />
  return (
    <div className="scroll-thin flex h-full overflow-y-auto">
      <div className="m-auto w-full max-w-[740px] px-8 pt-8 pb-[12vh]">
        <div className="flex flex-col items-center text-center">
          <BotTile bot={bot} size={96} live tile={false} mood={mood} />
          <h1 className="mt-4 text-[28px] leading-tight font-semibold tracking-[-0.03em]">{bot.name}</h1>
          <p className="mt-1.5 max-w-[520px] text-[14.5px] leading-relaxed text-muted-foreground">{bot.about || 'Your bot. Talk to it here, or let it run on its schedule.'}</p>
          <div className="mt-3 flex items-center gap-2 text-[12.5px] text-muted-foreground">
            <Clock className="size-3.5" /> {scheduleLabel(bot)}
            <span>·</span>
            <button className="font-medium text-foreground/80 hover:underline" onClick={() => setBotDialog({ id: bot.id })}>
              Edit
            </button>
          </div>
        </div>
        <div className="mt-7">
          <Composer autoFocus placeholder={`Message ${bot.name}`} />
        </div>
        {bot.task.trim() && (
          <div className="mt-3.5 flex justify-center">
            <button onClick={() => runBot(bot, { show: true })} className="inline-flex h-9 items-center gap-2 rounded-full border px-4 text-[13.5px] font-medium transition-colors hover:bg-accent">
              <Play className="size-4" /> Run its task now
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

/** "Today 7:48 AM", "Friday 7:48 AM", "Dec 3, 7:48 AM": a quiet label where a conversation picks up again. */
function stamp(at: number): string {
  const d = new Date(at)
  const now = new Date()
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime()
  const days = Math.round((day(now) - day(d)) / 86_400_000)
  if (days === 0) return `Today ${time}`
  if (days === 1) return `Yesterday ${time}`
  if (days < 7) return `${d.toLocaleDateString([], { weekday: 'long' })} ${time}`
  return `${d.toLocaleDateString([], { month: 'short', day: 'numeric', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })}, ${time}`
}

/** A new stamp after an hour of quiet. */
const GAP = 60 * 60 * 1000

export function ChatView() {
  const activeId = useThreads((s) => s.activeId)
  const thread = useThreads((s) => (s.activeId ? s.threads[s.activeId] : undefined))
  const scroller = useRef<HTMLDivElement>(null)
  const [pinned, setPinned] = useState(true)
  const running = activeRunFor(thread)
  const wide = useApp((s) => s.settings?.prefs?.chatWidth === 'wide')
  const bot = useBots((s) => (thread?.botId ? s.bots[thread.botId] : undefined))

  const last = thread?.messages[thread.messages.length - 1]
  const lastLen = last?.parts.length ?? 0
  const lastText = last?.text.length ?? 0

  const content = useRef<HTMLDivElement>(null)
  const pinnedRef = useRef(pinned)
  pinnedRef.current = pinned

  useLayoutEffect(() => {
    const el = scroller.current
    if (el && pinned) el.scrollTop = el.scrollHeight
  }, [thread?.messages.length, lastLen, lastText, pinned])

  // Anything that grows the conversation (a changes bar, a highlighted code block, an expanding
  // step list) keeps it pinned to the newest content while the reader is at the bottom.
  useEffect(() => {
    const el = scroller.current
    const inner = content.current
    if (!el || !inner) return
    const ro = new ResizeObserver(() => {
      if (pinnedRef.current) el.scrollTop = el.scrollHeight
    })
    ro.observe(inner)
    return () => ro.disconnect()
  }, [activeId, thread?.messages.length === 0])

  useEffect(() => setPinned(true), [activeId])

  useEffect(() => {
    if (!running) return
    const onKey = (e: KeyboardEvent) => {
      const { paletteOpen, settingsOpen } = useApp.getState()
      if (e.key === 'Escape' && running.runId && !paletteOpen && !settingsOpen && !document.querySelector('[role="dialog"],[role="menu"]')) {
        void window.worky.agent.cancel(running.runId)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [running])

  if (thread?.botId && thread.messages.length === 0) return <BotIntro threadId={thread.id} />
  if (!thread || thread.messages.length === 0) return <EmptyState />

  return (
    <div className="relative flex h-full min-w-0 flex-col">
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          setPinned(el.scrollHeight - el.scrollTop - el.clientHeight < 80)
        }}
        className="scroll-thin flex-1 overflow-y-auto"
      >
        <div ref={content} className={cn('mx-auto w-full space-y-6 px-6 pt-6 pb-10', wide ? 'max-w-[1000px]' : 'max-w-[780px]')}>
          {thread.messages.map((m, i) => {
            const prev = thread.messages[i - 1]
            return (
              <Fragment key={m.id}>
                {(!prev || m.createdAt - prev.createdAt > GAP) && <div className="pt-2 text-center text-[12.5px] text-muted-foreground">{stamp(m.createdAt)}</div>}
                {m.role === 'user' ? (
                  <UserMessage message={m} threadId={thread.id} canEdit={!running} />
                ) : (
                  <AssistantMessage message={m} threadId={thread.id} isLast={i === thread.messages.length - 1} />
                )}
              </Fragment>
            )
          })}
        </div>
      </div>

      {!pinned && (
        <Button
          variant="outline"
          size="icon"
          onClick={() => {
            setPinned(true)
            scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })
          }}
          className="absolute bottom-28 left-1/2 size-8 -translate-x-1/2 rounded-full bg-background shadow-md"
          aria-label="Scroll to bottom"
        >
          <ArrowDown />
        </Button>
      )}

      <div className="relative shrink-0 px-6 pt-2 pb-3 before:pointer-events-none before:absolute before:inset-x-0 before:-top-8 before:h-8 before:bg-gradient-to-t before:from-background before:to-transparent">
        <div className={cn('relative mx-auto w-full', wide ? 'max-w-[1000px]' : 'max-w-[780px]')}>
          <Composer runningId={running?.runId} placeholder={bot ? `Message ${bot.name}` : 'Ask a follow-up'} />
        </div>
      </div>
    </div>
  )
}

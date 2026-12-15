import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AppWindow, ArrowDown, ArrowRight, Bell, Camera, Clock, Compass, GitCompare, Globe, History, Monitor, Pencil, Play, RefreshCw, Search, TriangleAlert } from '@/components/icons'
import { PROVIDERS } from '@shared/providers'
import { ProviderIcon } from '@/components/brand'
import { shareScreen } from '@/store/computer'
import type { ProactiveItem } from '@shared/types'
import { Mascot, type MascotMood } from '@/features/mascot/Mascot'
import { BotTile } from '@/features/bots/BotTile'
import { scheduleLabel, useBots } from '@/store/bots'
import { Logo } from '@/components/brand'
import { useAgentMood } from '@/features/mascot/mood'
import { useProactive } from '@/features/home/proactive'
import { useApp, installedProviders } from '@/store/app'
import { activeRunFor, useThreads } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { runBot, sendPrompt } from '@/lib/run'
import { Composer } from './Composer'
import { AssistantMessage, UserMessage } from './MessageView'

/** What Worky can do, one card each: clicking fills the composer (or runs it, for project work). */
const CARDS: { label: string; detail: string; icon: ReactNode; text: string; project?: boolean; fresh?: boolean; screen?: boolean }[] = [
  { label: 'Use my computer', detail: 'Work in your desktop apps while you watch', icon: <Monitor />, text: 'Use my computer to ', fresh: true },
  { label: 'Ask about my screen', detail: 'Share a screenshot and ask anything', icon: <Camera />, text: 'What’s on my screen? ', screen: true, fresh: true },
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
  return greeting || 'Ask anything, or give me a task to run with your agents.'
}

function hello(first?: string): string {
  const h = new Date().getHours()
  const part = h < 5 ? 'evening' : h < 12 ? 'morning' : h < 18 ? 'afternoon' : 'evening'
  return `Good ${part}${first ? `, ${first}` : ''}`
}

/** Fills the composer and puts the caret at the end. */
function prefill(text: string) {
  window.dispatchEvent(new CustomEvent('worky:prefill', { detail: text }))
}

/** The home screen: Worky, one input, quick starts, and what's worth doing next. */
function EmptyState() {
  const settings = useApp((s) => s.settings)!
  const providers = useApp((s) => s.providers)
  const openSettings = useApp((s) => s.openSettings)
  const privateMode = useApp((s) => s.privateMode)
  const setActive = useThreads((s) => s.setActive)
  const ready = installedProviders(providers, settings)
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
  const cards = CARDS.filter((c) => !c.project || settings.workspace).slice(0, 6)
  const shown = privateMode ? [] : items.slice(0, 3)
  const toast = useApp((s) => s.toast)
  const pick = (c: (typeof CARDS)[number]) => {
    if (c.project) return void sendPrompt(c.text)
    if (c.screen) return void shareScreen(c.text).catch((e) => toast({ title: 'Couldn’t capture your screen', description: String(e?.message ?? e), tone: 'danger' }))
    prefill(c.text)
  }

  return (
    <div className="scroll-thin relative flex h-full overflow-y-auto">
      <div className="home-aurora" aria-hidden />
      <div className="relative m-auto w-full max-w-[780px] px-8 pt-10 pb-[10vh]">
        <div className="flex flex-col items-center text-center">
          {mascotOn ? (
            <Mascot size={84} mood={privateMode ? 'sleepy' : mood} onPoke={() => setPoke((p) => (p === null ? Math.floor(Math.random() * POKES.length) : p + 1))} />
          ) : (
            <Logo size={44} />
          )}
          {ready.length > 0 && !privateMode && (
            <button
              onClick={() => openSettings('agents')}
              className="mt-4 inline-flex h-7 items-center gap-2 rounded-full border bg-card/70 pr-3 pl-1.5 text-[12px] text-muted-foreground backdrop-blur transition-colors hover:text-foreground"
              title="Agents ready to work"
            >
              <span className="flex -space-x-1.5">
                {ready.slice(0, 4).map((id) => (
                  <span key={id} className="flex size-5 items-center justify-center rounded-full border border-background bg-card">
                    <ProviderIcon id={id} size={12} />
                  </span>
                ))}
              </span>
              <span className="size-1.5 rounded-full bg-success" />
              {ready.length === 1 ? `${PROVIDERS[ready[0]].name} ready` : `${ready.length} agents ready`}
            </button>
          )}
          <h1 className="home-title mt-4 text-[40px] leading-[1.05] font-semibold tracking-[-0.04em]">{privateMode ? 'Private chat' : hello(first)}</h1>
          <p key={line} className="fade-line mt-2.5 max-w-[540px] text-[15px] leading-relaxed text-muted-foreground">
            {line}
          </p>
        </div>

        <div className={cn('mt-8', privateMode && 'private-composer')}>
          <Composer autoFocus placeholder={privateMode ? 'Ask privately' : 'What do you want to get done?'} />
        </div>

        {!privateMode && (
          <div className="mt-6 grid grid-cols-2 gap-2.5 sm:grid-cols-3">
            {cards.map((c, i) => (
              <button
                key={c.label}
                onClick={() => pick(c)}
                disabled={c.project && ready.length === 0}
                style={{ animationDelay: `${i * 40}ms` }}
                className="home-card rise-in group relative flex flex-col items-start gap-2.5 rounded-2xl border bg-card/80 p-3.5 text-left backdrop-blur transition-all disabled:opacity-50"
              >
                <span className="flex size-8 items-center justify-center rounded-xl bg-muted text-foreground/75 transition-colors group-hover:bg-foreground group-hover:text-background [&_svg]:size-4">{c.icon}</span>
                <span className="min-w-0">
                  <span className="block text-[13.5px] font-semibold">{c.label}</span>
                  <span className="mt-0.5 block text-[12.5px] leading-snug text-muted-foreground">{c.detail}</span>
                </span>
                {c.fresh && (
                  <span className="absolute top-3.5 right-3.5 rounded-full bg-ping/12 px-1.5 py-px text-[10px] font-semibold tracking-wide text-ping uppercase transition-opacity group-hover:opacity-0">New</span>
                )}
                <ArrowRight className="absolute top-4 right-3.5 size-3.5 -translate-x-1 text-muted-foreground opacity-0 transition-all group-hover:translate-x-0 group-hover:opacity-100" />
              </button>
            ))}
          </div>
        )}

        {ready.length === 0 && (
          <div className="mt-5 flex justify-center">
            <button className="inline-flex items-center gap-1.5 text-[13px] font-medium text-warning hover:underline" onClick={() => openSettings('agents')}>
              <TriangleAlert className="size-3.5" /> No agents connected yet: add a DeepSeek key or sign in to a subscription
            </button>
          </div>
        )}

        {shown.length > 0 && (
          <section className="mx-auto mt-9">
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
                disabled={!item.threadId && ready.length === 0}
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
        <div ref={content} className={cn('mx-auto w-full space-y-3 px-6 pt-5 pb-8', wide ? 'max-w-[1040px]' : 'max-w-[860px]')}>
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
        <div className={cn('relative mx-auto w-full', wide ? 'max-w-[1040px]' : 'max-w-[860px]')}>
          <Composer runningId={running?.runId} placeholder={bot ? `Message ${bot.name}` : 'Ask a follow-up'} />
        </div>
      </div>
    </div>
  )
}

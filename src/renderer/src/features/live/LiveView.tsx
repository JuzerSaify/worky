import { useEffect, useMemo, useState } from 'react'
import { ArrowUp, ChevronRight, Keyboard, Live, Mic, MousePointer2, Square } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Logo } from '@/components/brand'
import { useApp } from '@/store/app'
import { useThreads, type Thread } from '@/store/threads'
import { whenLabel } from '@/store/bots'
import { prettyAccelerator } from '@/features/settings/QuickAskPrefs'
import { LivePrefs } from './LivePrefs'
import { cn } from '@/lib/utils'
import { DEFAULT_SETTINGS } from '@shared/types'
import { captionOf, LIVE_IDLE, type LiveView as LiveState } from '@shared/livebar'

/** Things to try first: each works on whatever is on screen, with no setup. */
const EXAMPLES = [
  'Show me where the Wi-Fi settings are',
  'Open Notes and start a shopping list',
  'Make this window fill the screen',
  'Find the download button on this page',
  'Turn on dark mode',
  'Tidy the files on my desktop into folders'
]

/** The Live session as the bar shows it, kept in step in this window too. */
export function useLiveState(): LiveState {
  const [view, setView] = useState<LiveState>(LIVE_IDLE)
  useEffect(() => {
    let on = true
    void window.worky.live.get().then((v) => on && setView(v))
    const off = window.worky.live.onState(setView)
    return () => {
      on = false
      off()
    }
  }, [])
  return view
}

/**
 * Live, in Worky's window: start a session, see the one that's open, change the shortcut, and go
 * back to earlier sessions. The session itself runs in the bar over your other apps.
 */
export function LiveView() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const openSettings = useApp((s) => s.openSettings)
  const hasKey = useApp((s) => s.deepseek?.hasKey === true)
  const live = { ...DEFAULT_SETTINGS.live, ...(settings.live ?? {}) }
  const cu = settings.computerUse ?? DEFAULT_SETTINGS.computerUse
  const state = useLiveState()
  const open = state.phase === 'working' || state.phase === 'waiting'
  const blocked = !hasKey ? 'key' : !cu.enabled ? 'computer' : null

  const start = (request?: string, listen = live.listen) => {
    if (blocked) return
    void window.worky.live.open({ fromApp: true, listen: request ? false : listen, ...(request ? { request } : {}) })
  }

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="mx-auto w-full max-w-[880px] px-6 pt-8 pb-16">
        <section className="live-hero relative overflow-hidden rounded-[28px] border px-8 pt-9 pb-8">
          <div className="relative flex flex-col items-start gap-5 md:flex-row md:items-end md:justify-between">
            <div className="max-w-[460px]">
              <div className="flex items-center gap-2 text-[12.5px] font-medium text-muted-foreground">
                <Live className="size-4" />
                Live
              </div>
              <h1 className="mt-2 text-[30px] leading-[1.12] font-semibold tracking-[-0.025em]">Show it, say it, watch it happen.</h1>
              <p className="mt-3 text-[14.5px] leading-relaxed text-muted-foreground">
                Worky works right on your screen while you watch. Ask out loud or type, and it starts at once, answers in a small bar, and points things out for you. Ask the next thing whenever you like.
              </p>
            </div>
            <div className="flex shrink-0 flex-col items-start gap-2 md:items-end">
              <Button size="lg" className="h-11 rounded-full px-6 text-[15px]" disabled={blocked !== null} onClick={() => start()}>
                <Live className="size-[18px]" />
                {open ? 'Show Live' : 'Start Live'}
              </Button>
              {live.enabled && (
                <span className="text-[12.5px] text-muted-foreground">
                  or press <Keys accel={live.hotkey} /> in any app
                </span>
              )}
            </div>
          </div>
          <BarPreview state={state} disabled={blocked !== null} onAsk={(text) => start(text)} onListen={() => start(undefined, true)} />
        </section>

        {blocked === 'key' && (
          <Notice title="Add your DeepSeek key to use Live" detail="Live runs on DeepSeek, like the rest of Worky." action="Add key" onAction={() => openSettings('agent')} />
        )}
        {blocked === 'computer' && (
          <Notice
            title="Live needs computer use"
            detail="It’s off in Settings, so Worky can’t see or use your screen."
            action="Turn it on"
            onAction={() => void update({ computerUse: { ...cu, enabled: true } })}
          />
        )}

        <h2 className="mt-10 text-[13px] font-medium text-muted-foreground">Try one</h2>
        <div className="mt-3 flex flex-wrap gap-2">
          {EXAMPLES.map((e) => (
            <button
              key={e}
              disabled={blocked !== null || state.phase === 'working'}
              onClick={() => start(e)}
              className="group/ex flex h-9 items-center gap-2 rounded-full border bg-card pr-3 pl-3.5 text-[13.5px] text-foreground/90 transition-colors hover:bg-accent disabled:pointer-events-none disabled:opacity-50"
            >
              {e}
              <ArrowUp className="size-3.5 rotate-45 text-muted-foreground transition-transform group-hover/ex:translate-x-0.5 group-hover/ex:-translate-y-0.5" />
            </button>
          ))}
        </div>

        <h2 className="mt-10 text-[13px] font-medium text-muted-foreground">How it works</h2>
        <div className="mt-3 grid gap-3 md:grid-cols-3">
          <HowCard icon={<Mic />} title="Say or type it" body={live.enabled ? `Press ${prettyAccelerator(live.hotkey)} anywhere. Talk, or type in the bar.` : 'Start Live here. Talk, or type in the bar.'} />
          <HowCard icon={<MousePointer2 />} title="Watch it work" body="Worky reads the screen and acts right away. Ask “show me” and it circles the spot." />
          <HowCard icon={<Keyboard />} title="You stay in charge" body="Move the mouse or type and Worky waits. Esc twice, or the shortcut again, ends Live." />
        </div>

        <h2 className="mt-10 text-[13px] font-medium text-muted-foreground">Settings</h2>
        <LivePrefs className="mt-3 divide-y rounded-2xl border bg-card px-5" />

        <Sessions />

        <p className="mt-10 text-[12.5px] leading-relaxed text-muted-foreground">
          Live reads your screen as text through accessibility, and looks at a picture only when it has to. It can’t hear sound from your computer or follow video. Worky asks before anything risky, like sending, buying or deleting, and the bar is never part of what it sees.
        </p>
      </div>
    </div>
  )
}

/**
 * The bar as it looks on screen, and a working one: type here and Live starts (or takes the next
 * request) without opening a chat.
 */
function BarPreview({ state, disabled, onAsk, onListen }: { state: LiveState; disabled: boolean; onAsk: (text: string) => void; onListen: () => void }) {
  const open = state.phase === 'working' || state.phase === 'waiting'
  const caption = captionOf(state.caption)
  const [text, setText] = useState('')
  const send = () => {
    const t = text.trim()
    if (!t || disabled) return
    onAsk(t)
    setText('')
  }
  return (
    <div className="relative mt-8">
      <div className="live-card mx-auto max-w-[560px] rounded-[22px] p-2.5 text-white">
        {open && (
          <div className="px-2.5 pt-1.5 pb-2.5">
            <div className="flex items-center gap-2 text-[12px] text-white/60">
              <span className={cn('size-1.5 rounded-full', state.phase === 'working' ? 'live-dot-busy bg-[oklch(0.78_0.15_150)]' : 'bg-white/50')} />
              {state.phase === 'working' ? (state.step || 'Working') : 'Ready for the next thing'}
              {state.steps > 0 && <span className="tabular-nums">· {state.steps} {state.steps === 1 ? 'step' : 'steps'}</span>}
            </div>
            {state.request && <div className="mt-1.5 truncate text-[13px] text-white/70">“{state.request}”</div>}
            {caption && <div className="mt-1 line-clamp-2 text-[14px] leading-snug">{caption}</div>}
          </div>
        )}
        <form
          className="flex items-center gap-2.5 rounded-[16px] bg-white/[0.07] py-2 pr-2 pl-2.5 focus-within:bg-white/[0.1]"
          onSubmit={(e) => {
            e.preventDefault()
            send()
          }}
        >
          <Logo size={22} />
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={disabled}
            aria-label={open ? 'Ask the next thing' : 'Ask Worky to do something on your screen'}
            placeholder={open ? 'Ask the next thing…' : 'Ask Worky to do something on your screen…'}
            className="min-w-0 flex-1 bg-transparent text-[14px] text-white outline-none placeholder:text-white/45 disabled:cursor-not-allowed"
          />
          {text.trim() ? (
            <button type="submit" aria-label="Start" className="flex size-8 items-center justify-center rounded-full bg-white text-black transition-opacity hover:opacity-90">
              <ArrowUp className="size-4" />
            </button>
          ) : open ? (
            <button
              type="button"
              onClick={() => void window.worky.live.close()}
              className="flex h-8 items-center gap-1.5 rounded-full bg-white/10 px-3 text-[12.5px] font-medium text-white transition-colors hover:bg-white/15"
            >
              <Square className="size-3.5" /> End
            </button>
          ) : (
            <button
              type="button"
              disabled={disabled}
              onClick={onListen}
              aria-label="Start Live and talk"
              title="Start Live and talk"
              className="flex size-8 items-center justify-center rounded-full bg-white/10 text-white/80 transition-colors hover:bg-white/15 disabled:opacity-50"
            >
              <Mic className="size-4" />
            </button>
          )}
        </form>
      </div>
    </div>
  )
}

function Keys({ accel }: { accel: string }) {
  return <kbd className="rounded-md border bg-background px-1.5 py-0.5 font-sans text-[11.5px] font-medium text-foreground">{prettyAccelerator(accel)}</kbd>
}

function HowCard({ icon, title, body }: { icon: React.ReactNode; title: string; body: string }) {
  return (
    <div className="rounded-2xl border bg-card p-4">
      <div className="flex size-8 items-center justify-center rounded-xl bg-muted text-foreground [&_svg]:size-4">{icon}</div>
      <div className="mt-3 text-[14px] font-medium">{title}</div>
      <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{body}</p>
    </div>
  )
}

function Notice({ title, detail, action, onAction }: { title: string; detail: string; action: string; onAction: () => void }) {
  return (
    <div className="mt-4 flex items-center gap-4 rounded-2xl border border-warning/30 bg-warning/8 px-5 py-4">
      <div className="min-w-0 flex-1">
        <div className="text-[14px] font-medium">{title}</div>
        <div className="mt-0.5 text-[13px] text-muted-foreground">{detail}</div>
      </div>
      <Button size="sm" className="rounded-full px-4" onClick={onAction}>
        {action}
      </Button>
    </div>
  )
}

/** Earlier sessions, newest first: each keeps its requests and what Worky did, as a chat. */
function Sessions() {
  const threads = useThreads((s) => s.threads)
  const setActive = useThreads((s) => s.setActive)
  const setView = useApp((s) => s.setView)
  const list = useMemo(
    () =>
      Object.values(threads)
        .filter((t) => t.live && t.messages.length > 0)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 12),
    [threads]
  )
  if (list.length === 0) return null
  return (
    <>
      <h2 className="mt-10 text-[13px] font-medium text-muted-foreground">Earlier sessions</h2>
      <div className="mt-3 divide-y overflow-hidden rounded-2xl border bg-card">
        {list.map((t) => (
          <button
            key={t.id}
            onClick={() => {
              setActive(t.id)
              setView('chat')
            }}
            className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-accent/60"
          >
            <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-muted [&_svg]:size-4">
              <Live />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-medium">{t.title}</span>
              <span className="block truncate text-[12.5px] text-muted-foreground">{summary(t)}</span>
            </span>
            {t.liveState && (
              <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-ping">
                <span className="size-1.5 animate-pulse rounded-full bg-ping" />
                Open
              </span>
            )}
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
          </button>
        ))}
      </div>
    </>
  )
}

function summary(t: Thread): string {
  const asks = t.messages.filter((m) => m.role === 'user').length
  return `${whenLabel(t.updatedAt)} · ${asks} ${asks === 1 ? 'request' : 'requests'}`
}

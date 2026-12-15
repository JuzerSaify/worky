import { useEffect, useRef, useState } from 'react'
import { Camera, Monitor, MousePointerClick, Play, Square, TriangleAlert } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useApp } from '@/store/app'
import { shareScreen, useComputer } from '@/store/computer'
import { cn } from '@/lib/utils'

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })

/** A live picture of the primary screen, only while the user asks for it. */
function LiveView({ onStop }: { onStop: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let stream: MediaStream | null = null
    let live = true
    navigator.mediaDevices
      .getDisplayMedia({ video: { frameRate: 8 }, audio: false })
      .then((s) => {
        if (!live) return s.getTracks().forEach((t) => t.stop())
        stream = s
        if (video.current) video.current.srcObject = s
        s.getVideoTracks()[0]?.addEventListener('ended', onStop)
      })
      .catch((e) => setError(String(e?.message ?? e)))
    return () => {
      live = false
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [onStop])
  if (error) return <div className="flex h-full items-center justify-center p-6 text-center text-[13px] text-muted-foreground">Couldn’t show your screen: {error}</div>
  return <video ref={video} autoPlay muted playsInline className="size-full object-contain" />
}

/**
 * The Screen tab: what an agent does on the user's computer, step by step with a picture of the
 * screen after each, a live view on request, and the controls to stop it or share the screen.
 */
export function ScreenTab() {
  const state = useComputer((s) => s.state)
  const steps = useComputer((s) => s.steps)
  const toast = useApp((s) => s.toast)
  const openSettings = useApp((s) => s.openSettings)
  const [live, setLive] = useState(false)
  const [status, setStatus] = useState<{ ok: boolean; reason?: string } | null>(null)
  const [picked, setPicked] = useState<number | null>(null)
  const list = useRef<HTMLDivElement>(null)
  const enabled = useApp((s) => s.settings?.computerUse?.enabled !== false)

  useEffect(() => {
    void window.worky.computer.status().then(setStatus).catch(() => {})
    void window.worky.computer.state().then((s) => useComputer.getState().setState(s))
  }, [])
  useEffect(() => {
    setPicked(null)
    list.current?.scrollTo({ top: list.current.scrollHeight, behavior: 'smooth' })
  }, [steps.length])

  const withThumb = steps.filter((s) => s.thumb)
  const shown = picked !== null ? steps[picked] : withThumb[withThumb.length - 1]
  const share = () =>
    void shareScreen('What’s on my screen? ').catch((e) => toast({ title: 'Couldn’t capture your screen', description: String(e?.message ?? e), tone: 'danger' }))

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-2.5 border-b px-4 py-2.5">
        {state.active ? (
          <>
            <span className="relative flex size-2.5">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-ping opacity-60" />
              <span className="relative inline-flex size-2.5 rounded-full bg-ping" />
            </span>
            <div className="min-w-0 flex-1">
              <div className="truncate text-[13.5px] font-medium">{state.agent} is using your computer</div>
              <div className="text-[12px] text-muted-foreground">
                {state.steps} steps · {state.hotkey} takes back control
              </div>
            </div>
            <Button size="sm" variant="destructive" className="rounded-full" onClick={() => void window.worky.computer.stop()}>
              <Square className="size-3 fill-current" /> Stop
            </Button>
          </>
        ) : (
          <>
            <Monitor className="size-4 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <div className="text-[13.5px] font-medium">Your screen</div>
              <div className="truncate text-[12px] text-muted-foreground">{steps.length ? `Last session: ${steps.length} steps` : 'Agents show their work here when they use your computer'}</div>
            </div>
            <Button size="sm" variant="outline" className="rounded-full" onClick={() => setLive((v) => !v)}>
              {live ? <Square className="size-3 fill-current" /> : <Play className="size-3.5" />}
              {live ? 'Stop live view' : 'Watch live'}
            </Button>
          </>
        )}
      </div>

      {status && !status.ok && (
        <div className="mx-4 mt-3 flex gap-2 rounded-xl border border-warning/30 bg-warning/8 px-3 py-2.5 text-[12.5px] leading-relaxed text-warning">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          {status.reason}
        </div>
      )}
      {!enabled && (
        <div className="mx-4 mt-3 flex items-center gap-2 rounded-xl border bg-muted/50 px-3 py-2.5 text-[12.5px] text-muted-foreground">
          Computer use is off.
          <button className="font-medium text-foreground hover:underline" onClick={() => openSettings('computer')}>
            Turn it on
          </button>
        </div>
      )}

      <div className="p-4 pb-2">
        <div className="relative aspect-video overflow-hidden rounded-xl border bg-[repeating-linear-gradient(45deg,var(--muted),var(--muted)_8px,transparent_8px,transparent_16px)] shadow-xs">
          {live && !state.active ? (
            <LiveView onStop={() => setLive(false)} />
          ) : shown?.thumb ? (
            <>
              <img src={shown.thumb} alt="The screen after this step" className="size-full bg-black object-contain" draggable={false} />
              <div className="absolute inset-x-2 bottom-2 truncate rounded-lg bg-black/65 px-2.5 py-1.5 text-[12px] text-white backdrop-blur">{shown.text}</div>
            </>
          ) : (
            <div className="flex size-full flex-col items-center justify-center gap-3 bg-card/90 px-8 text-center">
              <div className="flex size-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground">
                <MousePointerClick className="size-5" />
              </div>
              <p className="max-w-[300px] text-[13px] leading-relaxed text-muted-foreground">Ask an agent to do something in your apps, like “open Notepad and draft a to-do list”, and watch it here.</p>
            </div>
          )}
        </div>
        <div className="mt-3 flex gap-2">
          <Button size="sm" variant="outline" className="flex-1 rounded-full" onClick={share}>
            <Camera className="size-3.5" /> Ask about my screen
          </Button>
        </div>
      </div>

      <div ref={list} className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 pb-4">
        {steps.length > 0 && <h3 className="mt-2 mb-1.5 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Steps</h3>}
        <ol className="relative space-y-0.5 before:absolute before:top-2 before:bottom-2 before:left-[11px] before:w-px before:bg-border">
          {steps.map((s, i) => (
            <li key={`${s.at}-${i}`}>
              <button
                onClick={() => s.thumb && setPicked(i)}
                className={cn('relative flex w-full items-center gap-3 rounded-lg py-1.5 pr-2 pl-0 text-left transition-colors', s.thumb && 'hover:bg-accent/60', picked === i && 'bg-accent')}
              >
                <span className={cn('z-10 ml-[7px] size-[9px] shrink-0 rounded-full border-2 border-background', i === steps.length - 1 && state.active ? 'bg-ping' : 'bg-muted-foreground/40')} />
                <span className="min-w-0 flex-1 truncate text-[13px]">{s.text}</span>
                <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">{time(s.at)}</span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}

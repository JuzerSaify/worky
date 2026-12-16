import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, Check, Mic, Square, X } from '@/components/icons'
import { Logo } from '@/components/brand'
import { Mic as Microphone } from '@/lib/mic'
import { cn } from '@/lib/utils'
import { captionOf, LIVE_IDLE, type LiveView } from '@shared/livebar'
import { cleanTranscript, isStopPhrase } from '@shared/voice'
import { ESC_WINDOW_MS } from '@shared/live'

type Ear = 'off' | 'starting' | 'listening' | 'hearing' | 'writing'

/**
 * The Live bar's own page: a dark bar at the bottom of the screen, over any app. Type or talk and
 * Worky starts on the screen at once; its answer shows above the box, with the step it's on.
 * The session stays open for the next request until Stop, Esc twice, or the shortcut again.
 */
export function LiveBar() {
  const [view, setView] = useState<LiveView>(LIVE_IDLE)
  const [text, setText] = useState('')
  const [ear, setEar] = useState<Ear>('off')
  const [level, setLevel] = useState(0)
  const [heard, setHeard] = useState('')
  const [micError, setMicError] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const card = useRef<HTMLDivElement>(null)
  const mic = useRef<Microphone | null>(null)
  const order = useRef<Promise<void>>(Promise.resolve())
  const lastEsc = useRef(-Infinity)

  useEffect(() => {
    document.documentElement.classList.add('live-window')
    void window.worky.live.get().then(setView)
    const offState = window.worky.live.onState(setView)
    const offShown = window.worky.live.onShown(({ listen }) => {
      setMicError('')
      requestAnimationFrame(() => input.current?.focus())
      if (listen) void startMic()
    })
    input.current?.focus()
    return () => {
      offState()
      offShown()
      stopMic()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // The window fits the bar: it grows with the answer and shrinks back.
  useLayoutEffect(() => {
    const el = card.current
    if (!el) return
    const fit = () => void window.worky.live.resize(Math.ceil(el.getBoundingClientRect().height) + 24)
    fit()
    const ro = new ResizeObserver(fit)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // The mic stops when the session ends.
  useEffect(() => {
    if (view.phase === 'ended') stopMic()
  }, [view.phase])

  const submit = async (words: string, voice = false) => {
    const t = words.trim()
    if (!t) return
    if (isStopPhrase(t) && view.phase !== 'ready') return void window.worky.live.close()
    setText('')
    void window.worky.live.typing(false)
    await window.worky.live.submit(t, voice)
  }

  async function startMic() {
    if (mic.current) return
    setEar('starting')
    const allowed = await window.worky.voice.permission().catch(() => false)
    if (!allowed) {
      setEar('off')
      setMicError('Worky can’t use the microphone. Allow it in your system settings.')
      return
    }
    const m = new Microphone({
      speech: () => setEar('hearing'),
      level: (v) => setLevel(v),
      phrase: (wav) => {
        setEar('writing')
        const result = window.worky.voice.transcribe(wav).catch((e) => ({ ok: false as const, error: String(e), status: 0 }))
        order.current = order.current.then(async () => {
          const r = await result
          if (mic.current) setEar('listening')
          if (!r.ok) return setMicError(r.error)
          const said = cleanTranscript(r.text)
          if (!said) return
          setHeard(said)
          void window.worky.voice.heard(said)
          await submit(said, true)
        })
      }
    })
    mic.current = m
    try {
      await m.start()
      setEar('listening')
    } catch (e) {
      mic.current = null
      setEar('off')
      setMicError(/denied|permission|notallowed/i.test(String(e)) ? 'Worky can’t use the microphone. Allow it in your system settings.' : 'No microphone found.')
    }
  }

  function stopMic() {
    mic.current?.stop()
    mic.current = null
    setEar('off')
    setLevel(0)
  }

  const listening = ear !== 'off'
  const busy = view.phase === 'working'
  const open = view.phase === 'working' || view.phase === 'waiting'
  const caption = captionOf(view.caption)
  const status =
    view.error
      ? 'Stopped'
      : view.approval
        ? 'Needs your OK'
        : busy
          ? view.step || 'Starting…'
          : view.phase === 'waiting'
            ? 'Done · what next?'
            : view.phase === 'ended'
              ? 'Live ended'
              : ear === 'hearing'
                ? 'Hearing you…'
                : ear === 'writing'
                  ? 'Writing down what you said…'
                  : listening
                    ? 'Listening'
                    : 'Live'
  const showTop = Boolean(view.request || caption || view.error || view.approval || view.note || micError)

  return (
    <div className="flex h-screen w-screen items-end justify-center p-3">
      <div ref={card} className="live-card w-full overflow-hidden rounded-[22px] text-[13.5px] text-white">
        {showTop && (
          <div className="space-y-1.5 px-4 pt-3 pb-2" aria-live="polite">
            <div className="flex items-center gap-2 text-[12px] text-white/55">
              <span className={cn('live-dot size-2 shrink-0 rounded-full', view.error ? 'bg-red-400' : view.approval ? 'bg-amber-300' : busy ? 'live-dot-busy bg-[#569fff]' : open ? 'bg-emerald-400' : 'bg-white/35')} />
              <span className="min-w-0 truncate">{status}</span>
              {busy && view.steps > 1 && <span className="shrink-0 tabular-nums text-white/35">· {view.steps} steps</span>}
              {view.request && <span className="ml-auto max-w-[45%] shrink truncate text-white/45">“{view.request}”</span>}
            </div>
            {view.error ? (
              <p className="text-[13.5px] leading-snug text-red-200">{view.error}</p>
            ) : caption ? (
              <p className="line-clamp-3 text-[14px] leading-snug font-medium text-white/95">{caption}</p>
            ) : view.note ? (
              <p className="text-[13px] leading-snug text-white/70">{view.note}</p>
            ) : null}
            {micError && <p className="text-[12.5px] text-amber-200">{micError}</p>}
            {view.approval && (
              <div className="mt-1 rounded-2xl bg-amber-300/10 p-3 ring-1 ring-amber-200/20">
                <div className="text-[13px] font-semibold text-amber-100">{view.approval.title}</div>
                {view.approval.detail && <div className="mt-1 line-clamp-2 font-mono text-[12px] text-white/70">{view.approval.detail}</div>}
                <div className="mt-2.5 flex justify-end gap-2">
                  <button className="live-btn" onClick={() => void window.worky.agent.approve(view.approval!.id, { allow: false })}>
                    Don’t
                  </button>
                  <button className="live-btn live-btn-primary" onClick={() => void window.worky.agent.approve(view.approval!.id, { allow: true })}>
                    <Check className="size-3.5" /> Allow
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
        <div className={cn('flex items-center gap-2.5 px-3 py-2.5', showTop && 'border-t border-white/8')}>
          <span className="relative grid size-8 shrink-0 place-items-center">
            {listening && <span className="absolute inset-0 rounded-full bg-[#569fff]/25 transition-transform duration-100" style={{ transform: `scale(${1 + Math.min(0.6, level * 2.2)})` }} />}
            <Logo size={22} />
          </span>
          <input
            ref={input}
            value={text}
            spellCheck
            aria-label="Tell Worky what to do"
            placeholder={busy ? 'Add to it, or correct it…' : view.phase === 'waiting' ? 'What next? Type or talk' : listening ? 'Talk, or type here…' : 'What should Worky do on your screen?'}
            className="min-w-0 flex-1 bg-transparent py-1 text-[14.5px] text-white outline-none placeholder:text-white/40"
            onChange={(e) => {
              setText(e.target.value)
              void window.worky.live.typing(e.target.value.trim().length > 0)
            }}
            onBlur={() => void window.worky.live.typing(false)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void submit(text)
              } else if (e.key === 'Escape') {
                e.preventDefault()
                if (text) setText('')
                else if (!open) void window.worky.live.close()
                // While Live waits, Esc twice in the bar ends it (while Worky works, Esc twice anywhere does).
                else if (performance.now() - lastEsc.current < ESC_WINDOW_MS) void window.worky.live.close()
                else lastEsc.current = performance.now()
              }
            }}
          />
          {heard && listening && !text && <span className="hidden max-w-[150px] truncate text-[12px] text-white/40 sm:block">“{heard}”</span>}
          {text.trim() ? (
            <button className="live-icon live-icon-primary" aria-label="Send" onClick={() => void submit(text)}>
              <ArrowUp className="size-4" />
            </button>
          ) : (
            <button
              className={cn('live-icon', listening && 'live-icon-on')}
              aria-label={listening ? 'Stop listening' : 'Talk'}
              title={listening ? 'Stop listening' : 'Talk'}
              onClick={() => (listening ? stopMic() : void startMic())}
            >
              <Mic className="size-4" />
            </button>
          )}
          {open ? (
            <button className="live-btn live-btn-stop" onClick={() => void window.worky.live.close()} title="Esc twice, or the Live shortcut">
              <Square className="size-3 fill-current" /> Stop <kbd>Esc Esc</kbd>
            </button>
          ) : (
            <button className="live-icon" aria-label="Close Live" title="Close" onClick={() => void window.worky.live.close()}>
              <X className="size-4" />
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

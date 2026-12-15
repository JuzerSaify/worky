import { useEffect, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { Logo } from '@/components/brand'
import { cn } from '@/lib/utils'
import type { Settings } from '@shared/types'

/** Ideas shown under the box while it's empty: Tab or a click fills one in. */
const IDEAS = ['Organise my Downloads folder by file type', 'Summarise the PDF I have open', 'Write a to-do list in Notepad for today']

/**
 * The quick-ask bar's own page: one box over whatever app is in front. Enter sends the request
 * to a new chat in Worky's main window; Esc or clicking away closes it.
 */
export function QuickAsk() {
  const [text, setText] = useState('')
  const [idea, setIdea] = useState(0)
  const [sending, setSending] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    document.documentElement.classList.add('quick-window')
    let pref: Settings['theme'] = 'system'
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => document.documentElement.classList.toggle('dark', pref === 'dark' || (pref === 'system' && mq.matches))
    void window.worky.settings.get().then((s) => {
      pref = s.theme
      apply()
    })
    mq.addEventListener('change', apply)
    const off = window.worky.quick.onShown(() => {
      setSending(false)
      setIdea((i) => (i + 1) % IDEAS.length)
      void window.worky.settings.get().then((s) => {
        pref = s.theme
        apply()
      })
      requestAnimationFrame(() => {
        input.current?.focus()
        input.current?.select()
      })
    })
    input.current?.focus()
    return () => {
      off()
      mq.removeEventListener('change', apply)
    }
  }, [])

  const send = async () => {
    const t = text.trim()
    if (!t || sending) return
    setSending(true)
    const ok = await window.worky.quick.submit(t)
    if (ok) setText('')
    setSending(false)
  }

  return (
    <div className="flex h-screen w-screen items-start justify-center p-3">
      <div className="quick-card flex w-full flex-col rounded-[22px] border bg-background/95 px-4 pt-3.5 pb-3 backdrop-blur-xl">
        <div className="flex items-start gap-3">
          <span className="mt-[3px] shrink-0">
            <Logo size={22} />
          </span>
          <textarea
            ref={input}
            value={text}
            rows={1}
            autoFocus
            spellCheck
            aria-label="Ask Worky"
            placeholder="Ask Worky to do something…"
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault()
                void window.worky.quick.hide()
              } else if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                void send()
              } else if (e.key === 'Tab' && !text) {
                e.preventDefault()
                setText(IDEAS[idea])
              }
            }}
            className="max-h-[76px] min-h-[30px] flex-1 resize-none bg-transparent text-[17px] leading-[28px] text-foreground outline-none placeholder:text-muted-foreground/70"
          />
          <button
            onClick={() => void send()}
            disabled={!text.trim() || sending}
            aria-label="Send to Worky"
            className={cn('flex size-8 shrink-0 items-center justify-center rounded-full transition-colors', text.trim() ? 'bg-foreground text-background hover:bg-foreground/85' : 'bg-muted text-muted-foreground')}
          >
            <ArrowUp className="size-4" strokeWidth={2.4} />
          </button>
        </div>
        <div className="mt-2.5 flex items-center gap-2 border-t pt-2.5 text-[12px] text-muted-foreground">
          {text ? (
            <span>Worky opens a new chat and starts on it.</span>
          ) : (
            <button className="min-w-0 truncate text-left hover:text-foreground" onClick={() => setText(IDEAS[idea])}>
              Try: <span className="text-foreground/80">{IDEAS[idea]}</span>
            </button>
          )}
          <span className="ml-auto flex shrink-0 items-center gap-2">
            {!text && <Key>Tab</Key>}
            <Key>↵</Key> send
            <Key>Esc</Key> close
          </span>
        </div>
      </div>
    </div>
  )
}

function Key({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded-md border bg-muted/60 px-1.5 py-px font-sans text-[11px] text-muted-foreground">{children}</kbd>
}

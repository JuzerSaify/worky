import { useEffect, useRef, useState } from 'react'
import { ArrowUp, Square } from 'lucide-react'
import { ModelPicker, EffortPicker } from '@/components/pickers'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { cancelRun, sendPrompt } from '@/lib/run'

/** The one input. Model and effort live inside it, like the leading AI apps. */
export function Composer({ runningId, autoFocus }: { runningId?: string; autoFocus?: boolean }) {
  const [text, setText] = useState('')
  const ref = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = Math.min(el.scrollHeight, 280) + 'px'
  }, [text])

  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])

  const canSend = !runningId && text.trim().length > 0
  const submit = () => {
    if (!canSend) return
    void sendPrompt(text)
    setText('')
  }

  return (
    <div className="rounded-[26px] bg-card shadow-composer transition-shadow">
      <textarea
        id="worky-composer"
        ref={ref}
        value={text}
        rows={1}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            submit()
          }
        }}
        placeholder="Ask Worky anything — code, research, docs or the web"
        className="scroll-thin block max-h-[280px] min-h-[56px] w-full resize-none bg-transparent px-5 pt-4 pb-1 text-[15px] leading-relaxed outline-none placeholder:text-muted-foreground/80"
      />
      <div className="flex items-center gap-0.5 px-2.5 pt-1 pb-2.5">
        <ModelPicker />
        <EffortPicker />
        <div className="flex-1" />
        {runningId ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon" className="size-9 rounded-full" onClick={() => cancelRun(runningId)} aria-label="Stop">
                <Square className="size-3.5 fill-current" />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Stop · Esc</TooltipContent>
          </Tooltip>
        ) : (
          <Button
            size="icon"
            onClick={submit}
            disabled={!canSend}
            aria-label="Send"
            className={cn('size-9 rounded-full transition-all', !canSend && 'bg-muted text-muted-foreground opacity-100')}
          >
            <ArrowUp className="size-[18px]" strokeWidth={2.4} />
          </Button>
        )}
      </div>
    </div>
  )
}

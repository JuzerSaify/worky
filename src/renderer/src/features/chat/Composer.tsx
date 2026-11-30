import { useEffect, useRef, useState } from 'react'
import { ArrowUp, FileText, Plus, Square, X } from '@/components/icons'
import { ModelPicker, EffortPicker } from '@/components/pickers'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { cn } from '@/lib/utils'
import { cancelRun, sendPrompt } from '@/lib/run'

/** A path as the agent should see it: relative to the workspace when it's inside it. */
function shown(path: string, root: string | null): string {
  if (root && (path.startsWith(root + '/') || path.startsWith(root + '\\'))) return path.slice(root.length + 1).replace(/\\/g, '/')
  return path
}

/**
 * The one input, in the shape the leading AI apps share: text on top; attach on the left;
 * model, effort and send on the right. Files can be added with + or dropped on it.
 */
export function Composer({ runningId, autoFocus }: { runningId?: string; autoFocus?: boolean }) {
  const [text, setText] = useState('')
  const [files, setFiles] = useState<string[]>([])
  const [dragging, setDragging] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const root = useThreads((s) => (s.activeId ? s.threads[s.activeId]?.workspace : null)) ?? useApp.getState().settings?.workspace ?? null

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = Math.min(el.scrollHeight, 280) + 'px'
  }, [text])

  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])

  const addFiles = (paths: string[]) => setFiles((f) => [...new Set([...f, ...paths.filter(Boolean)])].slice(0, 20))
  const canSend = !runningId && (text.trim().length > 0 || files.length > 0)
  const submit = () => {
    if (!canSend) return
    const context = files.length ? `\n\nFiles for context:\n${files.map((f) => `- \`${shown(f, root)}\``).join('\n')}` : ''
    void sendPrompt((text.trim() || 'Take a look at these files.') + context)
    setText('')
    setFiles([])
  }

  return (
    <div
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault()
          setDragging(true)
        }
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        addFiles([...e.dataTransfer.files].map((f) => window.worky.dialog.pathForFile(f)))
      }}
      className={cn(
        'rounded-[24px] border border-border bg-card shadow-composer transition-[box-shadow,border-color] duration-200 focus-within:border-foreground/20',
        dragging && 'border-foreground/40 ring-4 ring-foreground/5'
      )}
    >
      {files.length > 0 && (
        <div className="flex flex-wrap gap-1.5 px-3 pt-3">
          {files.map((f) => (
            <span key={f} className="inline-flex h-7 max-w-[260px] items-center gap-1.5 rounded-lg border bg-background pr-1 pl-2 text-[12.5px]" title={f}>
              <FileText className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{f.split(/[\\/]/).pop()}</span>
              <button className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => setFiles(files.filter((x) => x !== f))} aria-label={`Remove ${f.split(/[\\/]/).pop()}`}>
                <X className="size-3" />
              </button>
            </span>
          ))}
        </div>
      )}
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
        placeholder="Ask anything"
        className="scroll-thin block max-h-[280px] min-h-[52px] w-full resize-none bg-transparent px-5 pt-4 pb-1 text-[15px] leading-relaxed outline-none placeholder:text-muted-foreground"
      />
      <div className="flex items-center gap-1 px-2.5 pt-1 pb-2.5">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-9 rounded-full text-muted-foreground hover:text-foreground"
              onClick={async () => addFiles(await window.worky.dialog.pickFiles(root))}
              aria-label="Add files"
            >
              <Plus className="size-[18px]" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Add files</TooltipContent>
        </Tooltip>
        <div className="flex-1" />
        <ModelPicker />
        <EffortPicker />
        {runningId ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon" className="ml-1 size-9 rounded-full" onClick={() => cancelRun(runningId)} aria-label="Stop">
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
            className={cn('ml-1 size-9 rounded-full bg-foreground text-background transition-all hover:bg-foreground/85', !canSend && 'bg-muted text-muted-foreground opacity-100')}
          >
            <ArrowUp className="size-[18px]" strokeWidth={2.4} />
          </Button>
        )}
      </div>
    </div>
  )
}

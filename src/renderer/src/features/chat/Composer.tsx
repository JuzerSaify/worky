import { useEffect, useRef, useState } from 'react'
import { ArrowUp, FileImage as ImageIcon, FileText, LoaderCircle, Paperclip, Plug, Plus, Square, X } from '@/components/icons'
import type { Attachment } from '@shared/types'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useConnectors } from '@/store/connectors'
import { ModelPicker, EffortPicker } from '@/components/pickers'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { cn } from '@/lib/utils'
import { cancelRun, sendPrompt } from '@/lib/run'

/** Read a pasted or dropped image file into bytes Worky can save. */
async function imageBytes(file: File): Promise<{ bytes: Uint8Array; ext: string }> {
  const ext = (file.type.split('/')[1] || 'png').replace('jpeg', 'jpg')
  return { bytes: new Uint8Array(await file.arrayBuffer()), ext }
}

/**
 * The one input, in the shape the leading AI apps share: text on top; attach on the left;
 * model, effort and send on the right. Files and images can be added with +, dropped on it, or
 * pasted (a screenshot straight from the clipboard).
 */
/** Unsent text, per chat, so a restart (an update included) or switching chats doesn't lose it. */
const DRAFTS = 'worky.drafts.v1'
function readDraft(key: string): string {
  try {
    return (JSON.parse(localStorage.getItem(DRAFTS) ?? '{}') as Record<string, string>)[key] ?? ''
  } catch {
    return ''
  }
}
function writeDraft(key: string, text: string) {
  try {
    const all = JSON.parse(localStorage.getItem(DRAFTS) ?? '{}') as Record<string, string>
    if (text.trim()) all[key] = text
    else delete all[key]
    localStorage.setItem(DRAFTS, JSON.stringify(all))
  } catch {
    /* storage unavailable: drafts just don't persist */
  }
}

export function Composer({ runningId, autoFocus }: { runningId?: string; autoFocus?: boolean }) {
  const draftKey = useThreads((s) => s.activeId) ?? 'new'
  const [text, setText] = useState(() => readDraft(draftKey))
  useEffect(() => setText(readDraft(draftKey)), [draftKey])
  useEffect(() => {
    const t = setTimeout(() => writeDraft(draftKey, text), 250)
    return () => clearTimeout(t)
  }, [draftKey, text])
  const [atts, setAtts] = useState<Attachment[]>([])
  const [adding, setAdding] = useState(0)
  const [dragging, setDragging] = useState(false)
  const ref = useRef<HTMLTextAreaElement>(null)
  const root = useThreads((s) => (s.activeId ? s.threads[s.activeId]?.workspace : null)) ?? useApp.getState().settings?.workspace ?? null
  const openSettings = useApp((s) => s.openSettings)
  const toast = useApp((s) => s.toast)
  const connected = useConnectors((s) => Object.values(s.states).filter((c) => c.status === 'connected' && c.enabled).length)

  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = Math.min(el.scrollHeight, 280) + 'px'
  }, [text])

  useEffect(() => {
    if (autoFocus) ref.current?.focus()
  }, [autoFocus])

  const push = (list: Attachment[]) => setAtts((cur) => [...cur, ...list.filter((a) => !cur.some((c) => c.path === a.path))].slice(0, 20))
  const addFiles = async (paths: string[]) => {
    const clean = paths.filter(Boolean)
    if (!clean.length) return
    setAdding((n) => n + 1)
    try {
      push(await window.worky.attach.describe(clean))
    } finally {
      setAdding((n) => n - 1)
    }
  }
  /** Images without a file on disk (a clipboard screenshot) are saved by Worky first. */
  const addImageFiles = async (files: File[]) => {
    setAdding((n) => n + 1)
    try {
      for (const f of files) {
        const path = window.worky.dialog.pathForFile(f)
        if (path) push(await window.worky.attach.describe([path]))
        else {
          const { bytes, ext } = await imageBytes(f)
          push([await window.worky.attach.saveImage(bytes, ext)])
        }
      }
    } catch (e) {
      toast({ title: 'Couldn’t add that image', description: String((e as Error)?.message ?? e), tone: 'danger' })
    } finally {
      setAdding((n) => n - 1)
    }
  }

  const canSend = !runningId && !adding && (text.trim().length > 0 || atts.length > 0)
  const submit = () => {
    if (!canSend) return
    void sendPrompt(text, atts)
    writeDraft(draftKey, '')
    setText('')
    setAtts([])
  }
  const images = atts.filter((a) => a.image)
  const files = atts.filter((a) => !a.image)
  const remove = (path: string) => setAtts(atts.filter((a) => a.path !== path))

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
        const dropped = [...e.dataTransfer.files]
        const paths = dropped.map((f) => window.worky.dialog.pathForFile(f))
        if (paths.every(Boolean)) void addFiles(paths)
        else void addImageFiles(dropped.filter((f) => f.type.startsWith('image/')))
      }}
      className={cn(
        'rounded-[24px] border border-border bg-card shadow-composer transition-[box-shadow,border-color] duration-200 focus-within:border-foreground/20',
        dragging && 'border-foreground/40 ring-4 ring-foreground/5'
      )}
    >
      {(atts.length > 0 || adding > 0) && (
        <div className="flex flex-wrap items-end gap-2 px-3 pt-3">
          {images.map((a) => (
            <span key={a.path} className="group relative size-16 shrink-0 overflow-hidden rounded-xl border bg-muted" title={a.name}>
              {a.thumb ? <img src={a.thumb} alt={a.name} className="size-full object-cover" draggable={false} /> : <ImageIcon className="m-auto mt-5 size-5 text-muted-foreground" />}
              <button
                className="absolute top-1 right-1 flex size-5 items-center justify-center rounded-full bg-foreground/80 text-background opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() => remove(a.path)}
                aria-label={`Remove ${a.name}`}
              >
                <X className="size-3" />
              </button>
            </span>
          ))}
          {files.map((a) => (
            <span key={a.path} className="inline-flex h-7 max-w-[260px] items-center gap-1.5 rounded-lg border bg-background pr-1 pl-2 text-[12.5px]" title={a.path}>
              <FileText className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{a.name}</span>
              <button className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground" onClick={() => remove(a.path)} aria-label={`Remove ${a.name}`}>
                <X className="size-3" />
              </button>
            </span>
          ))}
          {adding > 0 && (
            <span className="flex size-16 items-center justify-center rounded-xl border border-dashed text-muted-foreground" aria-label="Adding">
              <LoaderCircle className="size-4 animate-spin" />
            </span>
          )}
        </div>
      )}
      <textarea
        id="worky-composer"
        ref={ref}
        onPaste={(e) => {
          const pasted = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/'))
          if (!pasted.length) return
          e.preventDefault()
          void addImageFiles(pasted)
        }}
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
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-9 rounded-full text-muted-foreground hover:text-foreground" aria-label="Add files and connectors">
                  <Plus className="size-[18px]" />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>Add files and connectors</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start" side="top" sideOffset={8} className="w-60">
            <DropdownMenuItem onSelect={async () => void addFiles(await window.worky.dialog.pickFiles(root))}>
              <Paperclip /> Add photos & files
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openSettings('connectors')}>
              <Plug /> Connectors
              <span className="ml-auto text-[12px] text-muted-foreground tabular-nums">{connected ? `${connected} on` : 'Set up'}</span>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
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

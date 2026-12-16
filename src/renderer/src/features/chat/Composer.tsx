import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowUp, BookMarked, Clock, Monitor, Robot, FileImage as ImageIcon, FileText, LoaderCircle, Paperclip, Plug, Plus, Square, X } from '@/components/icons'
import { COMMANDS, composerTrigger, matchCommands } from '@shared/composer'
import type { Attachment } from '@shared/types'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useConnectors } from '@/store/connectors'
import { AutonomyChip, ModePicker, WorkspaceMenu } from '@/components/pickers'
import { ComposerTray } from './ComposerTray'
import { MicButton, VoiceBar } from './VoiceBar'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { cn } from '@/lib/utils'
import { cancelRun, sendPrompt, steerRun } from '@/lib/run'
import { shareScreen } from '@/store/computer'

type PickItem =
  | { kind: 'file'; path: string; name: string }
  | { kind: 'command'; name: string; description: string; text: string; skill?: boolean }

/** The list that opens on "@" (project files) or "/" (ready-made requests and your skills). */
function Picker({ items, sel, onPick, onHover, hint, anchor }: { items: PickItem[]; sel: number; onPick: (i: PickItem) => void; onHover: (i: number) => void; hint?: string; anchor: React.RefObject<HTMLDivElement | null> }) {
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // A block body on purpose: scrollIntoView can return a promise, and an effect must return nothing.
    list.current?.querySelector(`[data-i="${sel}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [sel])
  // Fixed to the window, so the chat's scroll area can't clip it: above the box when there's room
  // (the usual place), below it on the home screen where the box sits high, never taller than fits.
  const [place, setPlace] = useState<React.CSSProperties>({ visibility: 'hidden' })
  useLayoutEffect(() => {
    const measure = () => {
      const r = anchor.current?.getBoundingClientRect()
      if (!r) return
      const gap = 8
      const above = r.top - 56 - gap
      const below = window.innerHeight - r.bottom - gap - 12
      const up = above >= 220 || above >= below
      const maxHeight = Math.max(120, Math.min(320, up ? above : below))
      setPlace(
        up
          ? { position: 'fixed', left: r.left, width: r.width, bottom: window.innerHeight - r.top + gap, maxHeight }
          : { position: 'fixed', left: r.left, width: r.width, top: r.bottom + gap, maxHeight }
      )
    }
    measure()
    window.addEventListener('resize', measure)
    return () => window.removeEventListener('resize', measure)
  }, [anchor, items.length])
  return (
    <div ref={list} role="listbox" style={place} className="scroll-thin z-50 overflow-y-auto rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-lg">
      {items.length === 0 && hint && <div className="px-2.5 py-2 text-[13px] text-muted-foreground">{hint}</div>}
      {items.map((it, i) => (
        <button
          key={it.kind === 'file' ? it.path : `${it.skill ? 's' : 'c'}:${it.name}`}
          data-i={i}
          role="option"
          aria-selected={i === sel}
          onMouseDown={(e) => (e.preventDefault(), onPick(it))}
          onMouseMove={() => onHover(i)}
          className={cn('flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-[13px]', i === sel && 'bg-accent')}
        >
          {it.kind === 'file' ? (
            <>
              <FileText className="size-4 shrink-0 text-muted-foreground" />
              <span className="shrink-0 font-medium">{it.name}</span>
              <span className="min-w-0 truncate text-xs text-muted-foreground">{it.path.slice(0, -it.name.length).replace(/\/$/, '')}</span>
            </>
          ) : (
            <>
              {it.skill ? <BookMarked className="size-4 shrink-0 text-muted-foreground" /> : <span className="w-4 shrink-0 text-center font-mono text-muted-foreground">/</span>}
              <span className="shrink-0 font-medium">{it.name}</span>
              <span className="min-w-0 truncate text-xs text-muted-foreground">{it.description}</span>
            </>
          )}
        </button>
      ))}
    </div>
  )
}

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

export function Composer({ runningId, autoFocus, placeholder = 'Ask anything' }: { runningId?: string; autoFocus?: boolean; placeholder?: string }) {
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
  // Quick starts on the home screen fill the input.
  useEffect(() => {
    const onPrefill = (e: Event) => {
      const value = String((e as CustomEvent).detail ?? '')
      setText(value)
      requestAnimationFrame(() => {
        const el = ref.current
        if (!el) return
        el.focus()
        el.setSelectionRange(value.length, value.length)
      })
    }
    window.addEventListener('worky:prefill', onPrefill)
    return () => window.removeEventListener('worky:prefill', onPrefill)
  }, [])
  // Ask about my screen (here, on the home screen or in the Screen tab) starts the request.
  useEffect(() => {
    const onAttach = (e: Event) => {
      const { attachments, text: say } = (e as CustomEvent<{ attachments: Attachment[]; text?: string }>).detail ?? { attachments: [] }
      setAtts((cur) => [...cur, ...attachments.filter((a) => !cur.some((c) => c.path === a.path))].slice(0, 20))
      if (say) setText((t) => (t.trim() ? t : say))
      requestAnimationFrame(() => ref.current?.focus())
    }
    window.addEventListener('worky:attach', onAttach)
    return () => window.removeEventListener('worky:attach', onAttach)
  }, [])
  const card = useRef<HTMLDivElement>(null)
  const root = useThreads((s) => (s.activeId ? s.threads[s.activeId]?.workspace : null)) ?? useApp.getState().settings?.workspace ?? null
  const openSettings = useApp((s) => s.openSettings)
  const toast = useApp((s) => s.toast)
  const connected = useConnectors((s) => Object.values(s.states).filter((c) => c.status === 'connected' && c.enabled).length)
  const activeId = useThreads((s) => s.activeId)
  // A Live session waiting for its next request: what's typed here is that request.
  const liveWaiting = useThreads((s) => (s.activeId ? s.threads[s.activeId]?.liveState === 'waiting' : false))
  const liveChat = useThreads((s) => Boolean(s.activeId && s.threads[s.activeId]?.live))
  const queued = useThreads((s) => (s.activeId ? s.threads[s.activeId]?.queued : undefined))
  const setQueued = useThreads((s) => s.setQueued)

  // "@" for project files, "/" for commands and skills.
  const [trigger, setTrigger] = useState<ReturnType<typeof composerTrigger>>(null)
  const [items, setItems] = useState<PickItem[]>([])
  const [sel, setSel] = useState(0)
  const [skills, setSkills] = useState<PickItem[]>([])
  useEffect(() => {
    if (trigger?.kind !== 'command' || skills.length) return
    void window.worky.skills
      .list(root)
      .then((list) => setSkills(list.map((k) => ({ kind: 'command' as const, name: k.name, description: k.description || 'Skill', text: `Use the ${k.name} skill: `, skill: true }))))
      .catch(() => {})
  }, [trigger?.kind, root, skills.length])
  useEffect(() => {
    if (!trigger) return setItems([])
    setSel(0)
    if (trigger.kind === 'command') {
      setItems(matchCommands<PickItem & { kind: 'command' }>([...COMMANDS.map((c) => ({ kind: 'command' as const, ...c })), ...(skills as Array<PickItem & { kind: 'command' }>)], trigger.query))
      return
    }
    if (!root) return setItems([])
    let live = true
    const t = setTimeout(() => void window.worky.fs.search(root, trigger.query).then((hits) => live && setItems(hits.map((h) => ({ kind: 'file' as const, ...h })))), 60)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [trigger?.kind, trigger?.query, root, skills])
  const blurTimer = useRef<number | undefined>(undefined)
  const watchCaret = (el: HTMLTextAreaElement) => {
    window.clearTimeout(blurTimer.current)
    setTrigger(composerTrigger(el.value, el.selectionStart))
  }
  // Close the list when focus moves elsewhere in Worky; not when the window itself loses focus
  // (switching apps), and never with a stale timer from an earlier blur.
  const closeOnBlur = () => {
    window.clearTimeout(blurTimer.current)
    blurTimer.current = window.setTimeout(() => {
      if (document.hasFocus() && document.activeElement !== ref.current) setTrigger(null)
    }, 150)
  }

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

  const pick = (it: PickItem) => {
    if (!trigger) return
    const el = ref.current
    const caret = el?.selectionStart ?? text.length
    if (it.kind === 'file') {
      // The mention becomes an attachment chip; the agent gets the file as context.
      const next = text.slice(0, trigger.start) + text.slice(caret)
      setText(next)
      void addFiles([`${root}/${it.path}`])
      requestAnimationFrame(() => el?.setSelectionRange(trigger.start, trigger.start))
    } else {
      setText(it.text)
      requestAnimationFrame(() => {
        el?.focus()
        el?.setSelectionRange(it.text.length, it.text.length)
      })
    }
    setTrigger(null)
  }

  const hasInput = text.trim().length > 0 || atts.length > 0
  const canSend = !adding && hasInput
  const clearInput = () => {
    writeDraft(draftKey, '')
    setText('')
    setAtts([])
    setTrigger(null)
  }
  /** Hold it until the running task finishes, then send it as the next message. */
  const queueForAfter = () => {
    if (!canSend || !activeId) return
    setQueued(activeId, queued ? { text: `${queued.text}\n\n${text}`.trim(), attachments: [...queued.attachments, ...atts] } : { text, attachments: atts })
    clearInput()
  }
  const submit = () => {
    if (!canSend) return
    if (liveWaiting && activeId && !atts.length) {
      const words = text
      const thread = activeId
      clearInput()
      void steerRun(thread, words).then((ok) => {
        if (!ok) void sendPrompt(words, [], { threadId: thread })
      })
      return
    }
    if (runningId && activeId) {
      // Worky is working: words go straight into the task (it takes them in at its next step).
      // Files can't join a running task, so those wait for the next message.
      if (atts.length) return queueForAfter()
      const words = text
      const thread = activeId
      clearInput()
      void steerRun(thread, words).then((ok) => {
        if (!ok) setQueued(thread, { text: words, attachments: [] })
      })
      return
    }
    void sendPrompt(text, atts)
    clearInput()
  }
  const images = atts.filter((a) => a.image)
  const files = atts.filter((a) => !a.image)
  const remove = (path: string) => setAtts(atts.filter((a) => a.path !== path))

  return (
    <div>
    <VoiceBar />
    <div className="rounded-[28px] has-[>.tray-rows]:bg-muted/60 dark:has-[>.tray-rows]:bg-white/[0.04]">
      <ComposerTray
        running={Boolean(runningId)}
        onEditQueued={(q) => {
          setText(q.text)
          setAtts(q.attachments)
          requestAnimationFrame(() => ref.current?.focus())
        }}
      />
    <div
      ref={card}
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
        'composer-card relative rounded-[28px] border border-border bg-card shadow-composer transition-[box-shadow,border-color] duration-200 focus-within:border-foreground/25 dark:border-white/[0.09]',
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
      {trigger && (items.length > 0 || trigger.kind === 'file') && (
        <Picker
          items={items}
          sel={sel}
          onPick={pick}
          onHover={setSel}
          anchor={card}
          hint={trigger.kind === 'file' ? (root ? (trigger.query ? `No files match “${trigger.query}”` : 'Looking for files…') : 'Open a project to mention its files') : undefined}
        />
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
        onChange={(e) => {
          setText(e.target.value)
          watchCaret(e.target)
        }}
        onClick={(e) => watchCaret(e.currentTarget)}
        onBlur={closeOnBlur}
        onFocus={() => window.clearTimeout(blurTimer.current)}
        onKeyDown={(e) => {
          if (trigger && (items.length > 0 || e.key === 'Escape')) {
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              const n = items.length || 1
              setSel((v) => (v + (e.key === 'ArrowDown' ? 1 : -1) + n) % n)
              return
            }
            if ((e.key === 'Enter' || e.key === 'Tab') && items[sel] && !e.nativeEvent.isComposing) {
              e.preventDefault()
              pick(items[sel])
              return
            }
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              setTrigger(null)
              return
            }
          }
          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
            // Enter sends by default; with "Ctrl+Enter sends", plain Enter is a new line.
            const modSends = useApp.getState().settings?.prefs?.sendKey === 'mod-enter'
            const send = modSends ? e.metaKey || e.ctrlKey : !e.shiftKey
            if (send) {
              e.preventDefault()
              submit()
            }
          }
        }}
        placeholder={runningId ? 'Add to the task, or correct it' : liveChat ? 'Ask the next thing: Worky goes on, live on your screen' : placeholder}
        className="scroll-thin block max-h-[260px] min-h-[46px] w-full resize-none bg-transparent px-4 pt-3.5 pb-1 text-[15px] leading-[23px] outline-none placeholder:text-muted-foreground/70"
      />
      <div className="flex items-center gap-1 px-2 pb-2">
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="size-9 shrink-0 rounded-full bg-muted text-foreground/70 hover:bg-accent hover:text-foreground" aria-label="Add files and connectors">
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
            <DropdownMenuItem
              onSelect={() =>
                void shareScreen().catch((err) => toast({ title: 'Couldn’t capture your screen', description: String((err as Error)?.message ?? err), tone: 'danger' }))
              }
            >
              <Monitor /> Ask about my screen
              <span className="ml-auto text-[12px] text-muted-foreground">Reads it live</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openSettings('connectors')}>
              <Plug /> Connectors
              <span className="ml-auto text-[12px] text-muted-foreground tabular-nums">{connected ? `${connected} on` : 'Set up'}</span>
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => openSettings('skills')}>
              <BookMarked /> Skills
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => useApp.getState().setBotDialog({})}>
              <Robot /> Make a bot for this
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className="size-9 shrink-0 rounded-full text-foreground/65 hover:bg-accent hover:text-foreground"
              aria-label="Ask about my screen"
              onClick={() => void shareScreen().catch((err) => toast({ title: 'Couldn’t capture your screen', description: String((err as Error)?.message ?? err), tone: 'danger' }))}
            >
              <Monitor className="size-[18px]" />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Ask about my screen: Worky reads the open windows as text</TooltipContent>
        </Tooltip>
        <ModePicker variant="footer" />
        <div className="flex-1" />
        {!hasInput && <MicButton />}

        {runningId && hasInput && (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button size="icon" variant="ghost" onClick={queueForAfter} aria-label="Send after it finishes" className="ml-1 size-8 rounded-full text-muted-foreground hover:text-foreground">
                  <Clock className="size-[17px]" />
                </Button>
              </TooltipTrigger>
              <TooltipContent>Send after it finishes</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  size="icon"
                  onClick={submit}
                  aria-label={atts.length ? 'Send after it finishes' : 'Add to the task now'}
                  className="size-8 shrink-0 rounded-full bg-foreground text-background hover:bg-foreground/85"
                >
                  <ArrowUp className="size-[17px]" strokeWidth={2.4} />
                </Button>
              </TooltipTrigger>
              <TooltipContent>{atts.length ? 'Files wait for the next message · Enter' : 'Add to the task now: Worky takes it in at its next step · Enter'}</TooltipContent>
            </Tooltip>
          </>
        )}
        {runningId ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="icon" className="size-9 shrink-0 rounded-full" onClick={() => cancelRun(runningId)} aria-label="Stop">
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
            className={cn('size-9 shrink-0 rounded-full bg-foreground text-background transition-all hover:bg-foreground/85', !canSend && 'bg-muted text-muted-foreground opacity-100')}
          >
            <ArrowUp className="size-[18px]" strokeWidth={2.4} />
          </Button>
        )}
      </div>
    </div>
    </div>
    <div className="mt-1.5 flex items-center gap-0.5 px-2 text-muted-foreground">
      <WorkspaceMenu compact />
      <AutonomyChip />
    </div>
    </div>
  )
}

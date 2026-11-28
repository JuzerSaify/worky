import { useEffect, useState, type ReactNode } from 'react'
import {
  ArrowDownUp,
  Bell,
  BookOpenText,
  Bot,
  Brain,
  Camera,
  ChevronRight,
  ChevronsUpDown,
  CircleX,
  FilePen,
  FileText,
  FolderSearch,
  Globe,
  Hourglass,
  Keyboard,
  ListTodo,
  MousePointer2,
  MousePointerClick,
  ScanSearch,
  Search,
  SquareTerminal,
  TextCursorInput,
  TextSearch,
  Undo2,
  Wrench
} from 'lucide-react'
import type { Part, ToolCall } from '@/store/threads'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Spinner } from '@/components/form'
import { cn, formatDuration } from '@/lib/utils'

const ICONS: Record<string, ReactNode> = {
  'Search the web': <Search />,
  'Open page': <Globe />,
  'Inspect page': <ScanSearch />,
  'Read page': <BookOpenText />,
  'Find on page': <TextSearch />,
  Click: <MousePointerClick />,
  Type: <Keyboard />,
  'Fill form': <TextCursorInput />,
  'Choose option': <ChevronsUpDown />,
  Hover: <MousePointer2 />,
  'Press key': <Keyboard />,
  Scroll: <ArrowDownUp />,
  'Wait for page': <Hourglass />,
  Screenshot: <Camera />,
  'Go back': <Undo2 />,
  'Show file': <FileText />,
  Notify: <Bell />,
  'Run command': <SquareTerminal />,
  'Read file': <FileText />,
  'Edit file': <FilePen />,
  'Edit files': <FilePen />,
  'Write file': <FilePen />,
  'Search code': <Search />,
  'Find files': <FolderSearch />,
  'List files': <FolderSearch />,
  'Fetch page': <Globe />,
  'Web search': <Search />,
  'Update plan': <ListTodo />,
  'Sub-agent': <Bot />
}

export function toolIcon(name: string): ReactNode {
  return ICONS[name] ?? <Wrench />
}

type Step = { kind: 'tool'; tool: ToolCall } | { kind: 'thinking'; text: string }

function StepRow({ step }: { step: Step }) {
  const [open, setOpen] = useState(false)
  if (step.kind === 'thinking') {
    return (
      <div>
        <button onClick={() => setOpen(!open)} className="flex w-full items-center gap-2.5 py-1 text-left text-[13px] text-muted-foreground hover:text-foreground">
          <Brain className="size-3.5 shrink-0" />
          <span className="truncate">{step.text.trim().split('\n')[0]?.slice(0, 120) || 'Thinking'}</span>
        </button>
        {open && <div className="selectable mb-2 ml-6 text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground">{step.text.trim()}</div>}
      </div>
    )
  }
  const t = step.tool
  const detail = Boolean(t.input || t.output)
  return (
    <div>
      <button
        onClick={() => detail && setOpen(!open)}
        className={cn('flex w-full items-center gap-2.5 py-1 text-left text-[13px]', detail && 'hover:text-foreground')}
      >
        <span className={cn('flex size-3.5 shrink-0 items-center justify-center [&_svg]:size-3.5', t.status === 'error' ? 'text-destructive' : 'text-muted-foreground')}>
          {t.status === 'running' ? <Spinner className="size-3.5 text-brand" /> : t.status === 'error' ? <CircleX /> : toolIcon(t.name)}
        </span>
        <span className="shrink-0 font-medium text-foreground/90">{t.name}</span>
        {t.title && <span className="min-w-0 truncate font-mono text-xs text-muted-foreground">{t.title}</span>}
      </button>
      {open && detail && (
        <div className="mt-1 mb-2 ml-6 space-y-1.5">
          {t.input && (
            <pre className="selectable scroll-thin max-h-40 overflow-auto rounded-lg bg-muted/60 px-3 py-2 font-mono text-[11.5px] leading-relaxed text-muted-foreground">
              {t.input}
            </pre>
          )}
          {t.output && (
            <pre
              className={cn(
                'selectable scroll-thin max-h-64 overflow-auto rounded-lg bg-muted/60 px-3 py-2 font-mono text-[11.5px] leading-relaxed',
                t.status === 'error' ? 'text-destructive' : 'text-muted-foreground'
              )}
            >
              {t.output}
            </pre>
          )}
        </div>
      )}
    </div>
  )
}

/** The agent's work (tool calls + thinking), collapsed into one quiet line once it's done. */
export function WorkGroup({ parts, running }: { parts: Part[]; running: boolean }) {
  const steps = parts.filter((p) => p.kind === 'tool' || p.kind === 'thinking') as Step[]
  const [open, setOpen] = useState(running)
  useEffect(() => setOpen(running), [running])

  const tools = steps.filter((s): s is { kind: 'tool'; tool: ToolCall } => s.kind === 'tool')
  const errors = tools.filter((s) => s.tool.status === 'error').length
  const first = tools[0]?.tool.startedAt
  const last = tools.reduce((m, s) => Math.max(m, s.tool.endedAt ?? s.tool.startedAt), 0)
  const current = [...tools].reverse().find((s) => s.tool.status === 'running')

  const label = running
    ? current
      ? `${current.tool.name}${current.tool.title ? ' · ' + current.tool.title : ''}`
      : 'Working…'
    : `Worked${first && last > first ? ' for ' + formatDuration(last - first) : ''} · ${tools.length} step${tools.length === 1 ? '' : 's'}`

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="my-3">
      <CollapsibleTrigger className="group flex max-w-full items-center gap-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground">
        <span className={cn('truncate', running && 'shimmer-text')}>{label}</span>
        {errors > 0 && !running && <span className="text-destructive">· {errors} failed</span>}
        <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')} />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-2 ml-1.5 border-l pl-4">
          {steps.map((s, i) => (
            <StepRow key={s.kind === 'tool' ? s.tool.id : 'th' + i} step={s} />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

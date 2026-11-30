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
  RotateCw,
  Undo2,
} from '@/components/icons'
import { connectorById } from '@shared/connectors'
import { useConnectors } from '@/store/connectors'
import { ConnectorLogo } from '../connectors/ConnectorsSettings'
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
  'Go forward': <Undo2 className="-scale-x-100" />,
  'Reload page': <RotateCw />,
  'Handed you the browser': <Globe />,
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
  'Sub-agent': <Bot />,
  'Saved to memory': <Brain />
}

/** A known tool's icon; other tools get a quiet dot rather than a generic wrench. */
export function toolIcon(name: string): ReactNode {
  return ICONS[name] ?? <span className="block size-1 rounded-full bg-current opacity-70" />
}

/** A connected app's own logo, at the size of a step icon. */
function AppMark({ id, running }: { id: string; running: boolean }) {
  const custom = useConnectors((s) => s.custom)
  const def = connectorById(id, custom) ?? { id, name: id, category: 'automation' as const, description: '', url: '', auth: 'oauth' as const, docs: '' }
  return (
    <span className={cn('relative', running && 'animate-pulse')}>
      <ConnectorLogo def={def} size={16} />
    </span>
  )
}

type Step = { kind: 'tool'; tool: ToolCall } | { kind: 'thinking'; text: string }

/** A middle dot with room around it (Instrument Sans sets a narrow dot and tight spaces). */
export const SEP = '\u2002·\u2002'

/** Paths inside the workspace read better relative to it ("src/login.ts"). */
export function relativeTo(text: string, root?: string | null): string {
  if (!root) return text
  const base = root.replace(/[\\/]+$/, '')
  return text.split(base + '/').join('').split(base + '\\').join('')
}

function StepRow({ step, root }: { step: Step; root?: string | null }) {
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
    <div className="rise-in">
      <button
        onClick={() => detail && setOpen(!open)}
        className={cn('flex w-full items-center gap-2.5 py-1 text-left text-[13px]', detail && 'hover:text-foreground')}
      >
        {t.connector && t.status !== 'error' ? (
          <AppMark id={t.connector} running={t.status === 'running'} />
        ) : (
          <span className={cn('flex size-3.5 shrink-0 items-center justify-center [&_svg]:size-3.5', t.status === 'error' ? 'text-destructive' : 'text-muted-foreground')}>
            {t.status === 'running' ? <Spinner className="size-3.5 text-brand" /> : t.status === 'error' ? <CircleX /> : toolIcon(t.name)}
          </span>
        )}
        <span className="shrink-0 font-medium text-foreground/90">{t.name}</span>
        {t.title && (
          <span className="min-w-0 truncate font-mono text-xs text-muted-foreground" title={t.title}>
            {relativeTo(t.title, root)}
          </span>
        )}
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
export function WorkGroup({ parts, running, root }: { parts: Part[]; running: boolean; root?: string | null }) {
  const steps = parts.filter((p) => p.kind === 'tool' || p.kind === 'thinking') as Step[]
  const hasTools = steps.some((s) => s.kind === 'tool')
  const [open, setOpen] = useState(running && hasTools)
  useEffect(() => setOpen(running && hasTools), [running, hasTools])

  const tools = steps.filter((s): s is { kind: 'tool'; tool: ToolCall } => s.kind === 'tool')
  const errors = tools.filter((s) => s.tool.status === 'error').length
  const first = tools[0]?.tool.startedAt
  const last = tools.reduce((m, s) => Math.max(m, s.tool.endedAt ?? s.tool.startedAt), 0)
  const stepCount = `${tools.length} step${tools.length === 1 ? '' : 's'}`
  // The connected apps this work touched, shown as their logos on the summary line.
  const apps = [...new Set(tools.map((s) => s.tool.connector).filter((c): c is string => Boolean(c)))]

  // Thinking with no tool calls is "Thinking…" / "Thought", never "0 steps". While working, the
  // rows below show the current step, so the header only counts them.
  const label =
    tools.length === 0
      ? running
        ? 'Thinking…'
        : 'Thought'
      : running
        ? `Working${SEP}${stepCount}`
        : `Worked${first && last > first ? ' for ' + formatDuration(last - first) : ''}${SEP}${stepCount}`

  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rise-in my-3">
      <CollapsibleTrigger className="group flex max-w-full items-center gap-1.5 text-[13px] text-muted-foreground transition-colors hover:text-foreground">
        <span className={cn('truncate', running && 'shimmer-text')}>{label}</span>
        {apps.length > 0 && (
          <span className="ml-0.5 flex items-center -space-x-1" aria-label={`Used ${apps.length} connected app${apps.length === 1 ? '' : 's'}`}>
            {apps.slice(0, 4).map((id) => (
              <span key={id} className="rounded-[5px] ring-2 ring-background">
                <AppMark id={id} running={false} />
              </span>
            ))}
          </span>
        )}
        {errors > 0 && !running && <span className="text-destructive">{SEP.trimEnd()} {errors} failed</span>}
        <ChevronRight className={cn('size-3.5 shrink-0 transition-transform', open && 'rotate-90')} />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-2 ml-1.5 border-l pl-4">
          {steps.map((s, i) => (
            <StepRow key={s.kind === 'tool' ? s.tool.id : 'th' + i} step={s} root={root} />
          ))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

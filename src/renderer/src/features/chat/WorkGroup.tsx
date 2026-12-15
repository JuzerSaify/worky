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
  Copy,
  Check,
  ExternalLink,
  FilePen,
  FilePlus,
  FileText,
  FolderSearch,
  Globe,
  Hammer,
  Hourglass,
  Keyboard,
  Lightbulb,
  ListTodo,
  MousePointer2,
  MousePointerClick,
  Monitor,
  RotateCw,
  ScanSearch,
  Search,
  Shapes,
  SquareTerminal,
  TextCursorInput,
  TextSearch,
  Undo2,
  Wrench
} from '@/components/icons'
import { appById } from '@shared/apps'
import { describeStep, parsePlan, plainToolName, stepTarget, summarizeSteps, type StepKind, type StepView } from '@shared/steps'
import { PlanMark } from './ComposerTray'
import { useConnectors } from '@/store/connectors'
import { useApp } from '@/store/app'
import { ConnectorLogo } from '../connectors/ConnectorLogo'
import type { Part, ToolCall } from '@/store/threads'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Spinner } from '@/components/form'
import { cn, formatDuration } from '@/lib/utils'

/** Browser actions have their own icons; everything else is drawn by the kind of step. */
const BROWSER_ICONS: Record<string, ReactNode> = {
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
  'Handed you the browser': <Globe />
}

const KIND_ICONS: Record<StepKind, ReactNode> = {
  read: <FileText />,
  edit: <FilePen />,
  write: <FilePlus />,
  command: <SquareTerminal />,
  search: <Search />,
  list: <FolderSearch />,
  web: <Globe />,
  browser: <Globe />,
  screen: <Monitor />,
  plan: <ListTodo />,
  agent: <Bot />,
  memory: <Brain />,
  notify: <Bell />,
  artifact: <Shapes />,
  app: <Hammer />,
  other: <Hammer />
}

/** A step's icon: every step gets a real one, never a placeholder dot. */
export function toolIcon(name: string): ReactNode {
  const plain = plainToolName(name)
  return BROWSER_ICONS[plain] ?? KIND_ICONS[describeStep({ name: plain, status: 'done' }).kind]
}

/** A connected app's own logo, at the size of a step icon. */
export function AppMark({ id }: { id: string }) {
  const custom = useConnectors((s) => s.custom)
  const def = appById(id, custom) ?? { id, name: id, category: 'automation' as const, description: '', url: '', auth: 'oauth' as const, docs: '' }
  return <ConnectorLogo def={def} size={16} />
}

type Step = { kind: 'tool'; tool: ToolCall } | { kind: 'thinking'; text: string }

/** A middle dot with room around it (Instrument Sans sets a narrow dot and tight spaces). */
export const SEP = ' · '

/** Paths inside the workspace read better relative to it ("src/login.ts"). */
export function relativeTo(text: string, root?: string | null): string {
  if (!root) return text
  const base = root.replace(/[\\/]+$/, '')
  return text.split(base + '/').join('').split(base + '\\').join('')
}

/** "verb target where", with the target set apart and the folder quiet. */
function StepText({ view, className }: { view: StepView; className?: string }) {
  return (
    <span className={cn('flex min-w-0 items-baseline gap-1.5', className)}>
      <span className="shrink-0 text-foreground/80">{view.verb}</span>
      {view.target && <span className={cn('min-w-0 truncate text-foreground/90', view.mono && 'font-mono text-[12px] text-foreground/75')}>{view.target}</span>}
      {view.where && <span className="hidden min-w-0 shrink-[2] truncate text-[12px] text-muted-foreground sm:inline">{view.where}</span>}
    </span>
  )
}

function stepTime(t: ToolCall): string | null {
  if (!t.endedAt) return null
  const ms = t.endedAt - t.startedAt
  return ms >= 1500 ? formatDuration(ms) : null
}

/** Small actions on a finished step: open what it touched, copy what it returned. */
function StepActions({ tool, root }: { tool: ToolCall; root?: string | null }) {
  const showFile = useApp((s) => s.showFile)
  const openInBrowser = useApp((s) => s.openInBrowser)
  const [copied, setCopied] = useState(false)
  if (tool.status === 'running') return null
  const target = stepTarget(tool)
  if (target.file && root && !/^([a-zA-Z]:[\\/]|[\\/]|~)/.test(target.file)) target.file = `${root.replace(/[\\/]+$/, '')}/${target.file}`
  const text = tool.output || tool.input
  const btn = 'flex size-6 items-center justify-center rounded-md text-muted-foreground/70 hover:bg-accent hover:text-foreground [&_svg]:size-3.5'
  const stop = (fn: () => void) => (e: React.MouseEvent) => {
    e.stopPropagation()
    fn()
  }
  return (
    <span className="flex shrink-0 items-center opacity-0 transition-opacity group-hover/step:opacity-100 group-focus-within/step:opacity-100">
      {target.file && tool.status === 'done' && (
        <span role="button" tabIndex={0} title="Open file" aria-label="Open file" className={btn} onClick={stop(() => showFile(target.file!))}>
          <FileText />
        </span>
      )}
      {target.url && (
        <span role="button" tabIndex={0} title="Open page in the browser" aria-label="Open page" className={btn} onClick={stop(() => openInBrowser(target.url!))}>
          <ExternalLink />
        </span>
      )}
      {text && (
        <span
          role="button"
          tabIndex={0}
          title={tool.output ? 'Copy result' : 'Copy input'}
          aria-label="Copy"
          className={btn}
          onClick={stop(() => {
            void navigator.clipboard.writeText(text)
            setCopied(true)
            setTimeout(() => setCopied(false), 1200)
          })}
        >
          {copied ? <Check /> : <Copy />}
        </span>
      )}
    </span>
  )
}

function ToolRow({ tool, root }: { tool: ToolCall; root?: string | null }) {
  const [open, setOpen] = useState(false)
  const view = describeStep(tool, root)
  const plan = /^(Update plan|Read plan)$/.test(plainToolName(tool.name)) ? parsePlan(tool) : []
  if (plan.length) view.target = `${plan.filter((i) => i.status === 'done').length} of ${plan.length} done`
  const detail = Boolean(tool.input || tool.output)
  const running = tool.status === 'running'
  const failed = tool.status === 'error'
  const time = stepTime(tool)
  return (
    <div className="rise-in">
      <button
        onClick={() => detail && setOpen(!open)}
        aria-expanded={detail ? open : undefined}
        title={tool.title ? relativeTo(tool.title, root) : undefined}
        className={cn('group/step flex h-7 w-full items-center gap-2.5 rounded-md text-left text-[13px]', detail ? 'cursor-pointer' : 'cursor-default')}
      >
        <span className={cn('flex size-4 shrink-0 items-center justify-center [&_svg]:size-[15px]', failed ? 'text-destructive' : 'text-muted-foreground')}>
          {running ? <Spinner className="size-3.5 text-muted-foreground" /> : failed ? <CircleX /> : tool.connector ? <AppMark id={tool.connector} /> : toolIcon(tool.name)}
        </span>
        <StepText view={view} className={cn('min-w-0', detail && 'group-hover/step:[&>span:first-child]:text-foreground')} />
        {failed && <span className="shrink-0 text-[12px] text-destructive/85">Failed</span>}
        <span className="flex-1" />
        <StepActions tool={tool} root={root} />
        {time && <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">{time}</span>}
        {detail && <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground/60 opacity-0 transition group-hover/step:opacity-100', open && 'rotate-90 opacity-100')} />}
      </button>
      {open && plan.length > 0 && (
        <ul className="mt-0.5 mb-2 ml-[26px] space-y-1">
          {plan.map((it, i) => (
            <li key={i} className="flex items-start gap-2.5 text-[13px]">
              <span className="flex h-5 w-4 shrink-0 items-center justify-center">
                <PlanMark status={running ? it.status : it.status === 'active' ? 'todo' : it.status} />
              </span>
              <span className={cn('min-w-0', it.status === 'done' ? 'text-muted-foreground line-through decoration-muted-foreground/40' : 'text-foreground/80')}>{it.text}</span>
            </li>
          ))}
        </ul>
      )}
      {open && detail && !plan.length && (
        <div className="mt-0.5 mb-2 ml-[26px] space-y-1.5">
          {tool.input && (
            <pre className="selectable scroll-thin max-h-40 overflow-auto rounded-lg border bg-muted/40 px-3 py-2 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
              {tool.input}
            </pre>
          )}
          {tool.output && (
            <pre
              className={cn(
                'selectable scroll-thin max-h-64 overflow-auto rounded-lg border bg-muted/40 px-3 py-2 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap',
                failed ? 'text-destructive' : 'text-muted-foreground'
              )}
            >
              {tool.output}
            </pre>
          )}
        </div>
      )}
    </div>
  )
}

function ThoughtRow({ text }: { text: string }) {
  const [open, setOpen] = useState(false)
  const first = text.trim().split('\n')[0]?.replace(/^[#*\s]+|\*+$/g, '').slice(0, 140) || 'Thinking'
  return (
    <div>
      <button onClick={() => setOpen(!open)} aria-expanded={open} className="group/step flex h-7 w-full items-center gap-2.5 text-left text-[13px]">
        <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground [&_svg]:size-[15px]">
          <Brain />
        </span>
        <span className="min-w-0 flex-1 truncate text-muted-foreground group-hover/step:text-foreground">{first}</span>
        <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground/60 opacity-0 transition group-hover/step:opacity-100', open && 'rotate-90 opacity-100')} />
      </button>
      {open && <div className="selectable mt-0.5 mb-2 ml-[26px] text-[13px] leading-relaxed whitespace-pre-wrap text-muted-foreground">{text.trim()}</div>}
    </div>
  )
}

/** Long runs show the latest steps; the rest are one click away. */
const VISIBLE_WHILE_RUNNING = 6

/**
 * The agent's work (tool calls and thinking). While it works: what it's doing right now and for
 * how long, with the latest steps under it. When it's done: one line that says what it did,
 * collapsed until you want the detail.
 */
export function WorkGroup({ parts, running, root }: { parts: Part[]; running: boolean; root?: string | null }) {
  // A plan is rewritten as the agent goes; only its latest version is worth a row.
  const isPlan = (p: Part) => p.kind === 'tool' && /^(Update plan|Read plan)$/.test(plainToolName(p.tool.name))
  const lastPlan = parts.reduce((at, p, i) => (isPlan(p) ? i : at), -1)
  const steps = parts.filter((p, i) => (p.kind === 'tool' || p.kind === 'thinking') && (!isPlan(p) || i === lastPlan)) as Step[]
  const tools = steps.filter((s): s is { kind: 'tool'; tool: ToolCall } => s.kind === 'tool')
  const hasTools = tools.length > 0
  const keepOpen = useApp((s) => s.settings?.prefs?.expandWork === true)
  // While it works the list opens, unless the one step so far is already the title.
  const several = steps.length > 1
  const [open, setOpen] = useState(hasTools && ((running && several) || keepOpen))
  const [all, setAll] = useState(false)
  useEffect(() => setOpen(hasTools && ((running && several) || keepOpen)), [running, hasTools, keepOpen, several])
  const custom = useConnectors((s) => s.custom)

  const apps = [...new Set(tools.map((s) => s.tool.connector).filter((c): c is string => Boolean(c)))]

  // Header: the live step while working, a summary of the run once it's done.
  const current = [...tools].reverse().find((s) => s.tool.status === 'running')?.tool
  const lastThought = steps.at(-1)?.kind === 'thinking'
  let label: ReactNode
  if (running) {
    const doing = current ? describeStep(current, root) : null
    label = <span className="shimmer-text truncate">{doing ? [doing.verb, doing.target].filter(Boolean).join(' ') : lastThought || !hasTools ? 'Thinking' : 'Working'}</span>
  } else {
    label = <span className="truncate">{hasTools ? summarizeSteps(tools.map((s) => s.tool), (id) => appById(id, custom)?.name ?? id) : 'Thought'}</span>
  }
  const hidden = running && !all ? Math.max(0, steps.length - VISIBLE_WHILE_RUNNING) : 0
  const visible = hidden ? steps.slice(-VISIBLE_WHILE_RUNNING) : steps

  const icon = running ? <Spinner className="size-3.5" /> : hasTools ? <Wrench /> : <Lightbulb />
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rise-in w-full min-w-0">
      <CollapsibleTrigger className="group flex h-8 max-w-full items-center gap-2 rounded-lg text-left text-[14px] text-muted-foreground transition-colors hover:text-foreground">
        <span className="flex size-4 shrink-0 items-center justify-center [&_svg]:size-[15px]">{icon}</span>
        <span className="flex min-w-0 flex-1">{label}</span>
        {apps.length > 0 && (
          <span className="flex shrink-0 items-center -space-x-1" aria-label={`Used ${apps.length} connected app${apps.length === 1 ? '' : 's'}`}>
            {apps.slice(0, 4).map((id) => (
              <span key={id} className="rounded-[5px] ring-2 ring-background">
                <AppMark id={id} />
              </span>
            ))}
          </span>
        )}
        {(hasTools || steps.length > 0) && <ChevronRight className={cn('size-4 shrink-0 transition-transform', open && 'rotate-90')} />}
      </CollapsibleTrigger>
      <CollapsibleContent>
        <div className="mt-1 mb-1 ml-[7px] border-l border-border pl-4">
          {hidden > 0 && (
            <button onClick={() => setAll(true)} className="flex h-7 items-center text-[12.5px] text-muted-foreground hover:text-foreground">
              {hidden} earlier step{hidden === 1 ? '' : 's'}
            </button>
          )}
          {visible.map((s, i) => (s.kind === 'tool' ? <ToolRow key={s.tool.id} tool={s.tool} root={root} /> : <ThoughtRow key={'th' + i} text={s.text} />))}
        </div>
      </CollapsibleContent>
    </Collapsible>
  )
}

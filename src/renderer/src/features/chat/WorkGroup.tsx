import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  AppWindow,
  ArrowDownUp,
  Bell,
  BookOpenText,
  Bot,
  Brain,
  Camera,
  ChevronsUpDown,
  CircleX,
  Check,
  ExternalLink,
  Eye,
  FilePen,
  FilePlus,
  FileText,
  FolderSearch,
  Globe,
  Hammer,
  Hourglass,
  Keyboard,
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
  Undo2
} from '@/components/icons'
import { appById } from '@shared/apps'
import { describeStep, parsePlan, plainToolName, stepTarget, summarizeSteps, type StepKind, type StepView } from '@shared/steps'
import { PlanMark } from './ComposerTray'
import { useConnectors } from '@/store/connectors'
import { useApp } from '@/store/app'
import { ConnectorLogo } from '../connectors/ConnectorLogo'
import type { Part, ToolCall } from '@/store/threads'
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
  'Handed you the browser': <Globe />,
  // Computer use
  'Read the screen': <ScanSearch />,
  'Find on screen': <Search />,
  'Read text on screen': <TextSearch />,
  'Look at the screen': <Eye />,
  'Click on screen': <MousePointerClick />,
  'Point out on screen': <MousePointer2 />,
  'Fill in': <TextCursorInput />,
  'Type on screen': <Keyboard />,
  'Press keys': <Keyboard />,
  'Scroll on screen': <ArrowDownUp />,
  Open: <AppWindow />,
  'Switch window': <AppWindow />,
  Wait: <Hourglass />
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

/** Small links on a finished step: open the file or page it touched. */
function StepActions({ tool, root }: { tool: ToolCall; root?: string | null }) {
  const showFile = useApp((s) => s.showFile)
  const openInBrowser = useApp((s) => s.openInBrowser)
  if (tool.status === 'running') return null
  const target = stepTarget(tool)
  if (target.file && root && !/^([a-zA-Z]:[\\/]|[\\/]|~)/.test(target.file)) target.file = `${root.replace(/[\\/]+$/, '')}/${target.file}`
  const btn = 'flex size-6 items-center justify-center rounded-md text-muted-foreground/70 hover:bg-accent hover:text-foreground [&_svg]:size-3.5'
  if (!(target.file && tool.status === 'done') && !target.url) return null
  return (
    <span className="flex shrink-0 items-center opacity-0 transition-opacity group-hover/step:opacity-100 group-focus-within/step:opacity-100">
      {target.file && tool.status === 'done' && (
        <button type="button" title="Open file" aria-label="Open file" className={btn} onClick={() => showFile(target.file!)}>
          <FileText />
        </button>
      )}
      {target.url && (
        <button type="button" title="Open page in the browser" aria-label="Open page" className={btn} onClick={() => openInBrowser(target.url!)}>
          <ExternalLink />
        </button>
      )}
    </span>
  )
}

/** Why a step failed, in one line: the first thing it said that isn't boilerplate. */
function failReason(tool: ToolCall): string {
  const line = (tool.output ?? '')
    .split('\n')
    .map((l) => l.trim())
    .find((l) => l && !/^\[This step failed/.test(l))
  return line ? (line.length > 160 ? `${line.slice(0, 159)}…` : line) : 'It didn’t work.'
}

/**
 * A step's mark on the timeline: its kind's icon in a small disc, a turning ring while it runs,
 * and a red cross when it failed.
 */
/** A step cut short by Stop (or by Worky closing): not a failure, just unfinished. */
const wasStopped = (tool: ToolCall) => tool.status === 'error' && /^Stopped /.test(tool.output ?? '')

function StepMark({ tool, thought }: { tool?: ToolCall; thought?: boolean }) {
  const running = tool?.status === 'running'
  const failed = tool?.status === 'error' && !wasStopped(tool)
  return (
    <span
      className={cn(
        'relative z-10 flex size-[22px] shrink-0 items-center justify-center rounded-full border bg-background [&_svg]:size-3',
        failed ? 'border-destructive/40 text-destructive' : running ? 'border-transparent text-foreground' : 'border-border text-muted-foreground'
      )}
    >
      {running && <span className="step-ring absolute inset-[-1px] rounded-full" aria-hidden />}
      {failed ? <CircleX /> : thought ? <Brain /> : tool?.connector ? <AppMark id={tool.connector} /> : tool ? toolIcon(tool.name) : null}
    </span>
  )
}

/** One step: what it did, how long it took, and why it failed when it did. Nothing to open or click. */
function ToolRow({ tool, root }: { tool: ToolCall; root?: string | null }) {
  const running = tool.status === 'running'
  const stopped = wasStopped(tool)
  // A stopped step reads as what it was doing ("Clicking Font… stopped"), not as done.
  const view = describeStep(stopped ? { ...tool, status: 'running' } : tool, root)
  const plan = /^(Update plan|Read plan)$/.test(plainToolName(tool.name)) ? parsePlan(tool) : []
  if (plan.length) view.target = `${plan.filter((i) => i.status === 'done').length} of ${plan.length} done`
  const failed = tool.status === 'error' && !stopped
  const time = stepTime(tool)
  return (
    <li className="step-in group/step relative flex gap-3" title={tool.title ? relativeTo(tool.title, root) : undefined}>
      <StepMark tool={tool} />
      <div className="min-w-0 flex-1 pt-[2px] pb-1.5">
        <div className="flex h-[18px] items-center gap-2 text-[13px]">
          <StepText view={view} className={cn('min-w-0', running && '[&>span:first-child]:text-foreground')} />
          {running && <span className="shrink-0 text-[11.5px] text-muted-foreground">now</span>}
          {stopped && <span className="shrink-0 text-[11.5px] text-muted-foreground">stopped</span>}
          <span className="flex-1" />
          <StepActions tool={tool} root={root} />
          {time && <span className="shrink-0 text-[11.5px] text-muted-foreground tabular-nums">{time}</span>}
        </div>
        {failed && <div className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-destructive/85">{failReason(tool)}</div>}
        {plan.length > 0 && (
          <ul className="mt-1 space-y-0.5">
            {plan.map((it, i) => (
              <li key={i} className="flex items-start gap-2 text-[12.5px]">
                <span className="flex h-[18px] w-3.5 shrink-0 items-center justify-center">
                  <PlanMark status={running ? it.status : it.status === 'active' ? 'todo' : it.status} />
                </span>
                <span className={cn('min-w-0', it.status === 'done' ? 'text-muted-foreground line-through decoration-muted-foreground/40' : 'text-foreground/80')}>{it.text}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </li>
  )
}

function ThoughtRow({ text, live }: { text: string; live: boolean }) {
  const body = text.trim().replace(/^[#*\s]+/, '').replace(/\s+/g, ' ')
  return (
    <li className="step-in relative flex gap-3">
      <StepMark thought />
      <div className="min-w-0 flex-1 pt-[2px] pb-1.5">
        <div className={cn('line-clamp-2 text-[12.5px] leading-[18px] text-muted-foreground', live && 'shimmer-text')}>{body || 'Thinking'}</div>
      </div>
    </li>
  )
}

/** "1m 12s" from the first step's start to the last one's end. */
function spanOf(tools: ToolCall[]): string | null {
  if (!tools.length) return null
  const start = Math.min(...tools.map((t) => t.startedAt))
  const end = Math.max(...tools.map((t) => t.endedAt ?? t.startedAt))
  return end - start >= 1500 ? formatDuration(end - start) : null
}

function Ticker({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return <span className="tabular-nums">{formatDuration(Math.max(0, now - since))}</span>
}

/**
 * The agent's work as a timeline: every step in order, each with its state (running, done,
 * failed) and how long it took. Always shown, nothing to expand. A long run scrolls inside its
 * own area, following the newest step while it works.
 */
export function WorkGroup({
  parts,
  running,
  finished = true,
  root
}: {
  parts: Part[]
  running: boolean
  /** False when the run was stopped or failed after these steps: no check mark then. */
  finished?: boolean
  root?: string | null
}) {
  // A plan is rewritten as the agent goes; only its latest version is worth a row.
  const isPlan = (p: Part) => p.kind === 'tool' && /^(Update plan|Read plan)$/.test(plainToolName(p.tool.name))
  const lastPlan = parts.reduce((at, p, i) => (isPlan(p) ? i : at), -1)
  const steps = parts.filter((p, i) => (p.kind === 'tool' || p.kind === 'thinking') && (!isPlan(p) || i === lastPlan)) as Step[]
  const tools = steps.filter((s): s is { kind: 'tool'; tool: ToolCall } => s.kind === 'tool').map((s) => s.tool)
  const showAll = useApp((s) => s.settings?.prefs?.expandWork === true)
  const custom = useConnectors((s) => s.custom)
  const list = useRef<HTMLOListElement>(null)
  const [scrolled, setScrolled] = useState(false)

  // While it works, keep the newest step in view.
  useEffect(() => {
    const el = list.current
    if (running && el) el.scrollTop = el.scrollHeight
  }, [running, steps.length])

  if (!steps.length) return null
  // Steps cut short by a stop aren't failures the agent worked around.
  const failed = tools.filter((t) => t.status === 'error' && !wasStopped(t)).length
  const apps = [...new Set(tools.map((t) => t.connector).filter((c): c is string => Boolean(c)))]
  const started = tools.length ? Math.min(...tools.map((t) => t.startedAt)) : null
  const took = spanOf(tools)
  const summary = tools.length ? summarizeSteps(tools, (id) => appById(id, custom)?.name ?? id) : 'Thought it through'

  return (
    <section className="rise-in w-full min-w-0" aria-label={running ? 'Steps so far' : 'Steps taken'}>
      <div className="flex h-7 items-center gap-2 text-[13px] text-muted-foreground">
        {running ? (
          <span className="shimmer-text font-medium">Working</span>
        ) : (
          <span className="flex min-w-0 items-center gap-1.5">
            {finished && <Check className="size-3.5 shrink-0 text-success" />}
            <span className="truncate text-foreground/80">{summary}</span>
          </span>
        )}
        {running && tools.length > 0 && <span className="shrink-0 tabular-nums">{SEP.trim()} {tools.length} step{tools.length === 1 ? '' : 's'}</span>}
        {!running && finished && failed > 0 && (
          <span className="shrink-0">
            {SEP.trim()} {failed} {failed === 1 ? 'step' : 'steps'} retried
          </span>
        )}
        {running && started ? (
          <span className="shrink-0">
            {SEP.trim()} <Ticker since={started} />
          </span>
        ) : (
          took && <span className="shrink-0 tabular-nums">{SEP.trim()} {took}</span>
        )}
        {apps.length > 0 && (
          <span className="ml-1 flex shrink-0 items-center -space-x-1" aria-label={`Used ${apps.length} connected app${apps.length === 1 ? '' : 's'}`}>
            {apps.slice(0, 4).map((id) => (
              <span key={id} className="rounded-[5px] ring-2 ring-background">
                <AppMark id={id} />
              </span>
            ))}
          </span>
        )}
      </div>
      <ol
        ref={list}
        className={cn(
          'step-line scroll-thin relative mt-1 mb-1 space-y-0',
          !showAll && steps.length > 8 && 'step-fade max-h-[264px] overflow-y-auto pr-1',
          scrolled && 'step-fade-top'
        )}
        onScroll={(e) => setScrolled(e.currentTarget.scrollTop > 4)}
      >
        {steps.map((s, i) =>
          s.kind === 'tool' ? <ToolRow key={s.tool.id} tool={s.tool} root={root} /> : <ThoughtRow key={'th' + i} text={s.text} live={running && i === steps.length - 1} />
        )}
      </ol>
    </section>
  )
}

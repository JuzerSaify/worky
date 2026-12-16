import { useEffect, useState, type ReactNode } from 'react'
import {
  AppWindow,
  ArrowDownUp,
  Bell,
  BookOpenText,
  Bot,
  Brain,
  Camera,
  ChevronsUpDown,
  Check,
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
import { describeStep, plainToolName, summarizeSteps, type StepKind, type StepView } from '@shared/steps'
import { useConnectors } from '@/store/connectors'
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
export const SEP = ' · '

/** Paths inside the workspace read better relative to it ("src/login.ts"). */
export function relativeTo(text: string, root?: string | null): string {
  if (!root) return text
  const base = root.replace(/[\\/]+$/, '')
  return text.split(base + '/').join('').split(base + '\\').join('')
}

/** "verb target", with the target set apart. */
function StepText({ view, className }: { view: StepView; className?: string }) {
  return (
    <span className={cn('flex min-w-0 items-baseline gap-1.5', className)}>
      <span className="shrink-0">{view.verb}</span>
      {view.target && <span className={cn('min-w-0 truncate', view.mono && 'font-mono text-[12px]')}>{view.target}</span>}
    </span>
  )
}

/** A step cut short by Stop (or by Worky closing): not a failure, just unfinished. */
const wasStopped = (tool: ToolCall) => tool.status === 'error' && /^Stopped /.test(tool.output ?? '')

/** "1m 12s" from the first step's start to the last one's end. */
function spanOf(tools: ToolCall[]): string | null {
  if (!tools.length) return null
  const start = Math.min(...tools.map((t) => t.startedAt))
  const end = Math.max(...tools.map((t) => t.endedAt ?? t.startedAt))
  return end - start >= 1500 ? formatDuration(end - start) : null
}

/** A clock that ticks while the agent works. */
function Ticker({ since }: { since: number }) {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.floor((now - since) / 1000))
  return <span className="tabular-nums">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}</span>
}

/**
 * The agent's work in one line, never a list of steps. While it works: what it is doing right now
 * ("Clicking Save · 0:12"), with its icon in a turning ring. When it's done: one summary
 * ("Took 14 steps on your screen · 28s").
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
  const custom = useConnectors((s) => s.custom)
  const isPlan = (p: Part) => p.kind === 'tool' && /^(Update plan|Read plan)$/.test(plainToolName(p.tool.name))
  const steps = parts.filter((p) => (p.kind === 'tool' && !isPlan(p)) || p.kind === 'thinking') as Step[]
  const tools = steps.filter((s): s is { kind: 'tool'; tool: ToolCall } => s.kind === 'tool').map((s) => s.tool)
  if (!steps.length) return null

  if (running) {
    const last = steps[steps.length - 1]
    const now = last.kind === 'tool' && last.tool.status === 'running' ? last.tool : null
    const started = tools.length ? Math.min(...tools.map((t) => t.startedAt)) : null
    return (
      <div className="rise-in flex h-7 w-full min-w-0 items-center gap-2 text-[13px] text-muted-foreground" role="status" aria-live="polite">
        <span className="relative flex size-[18px] shrink-0 items-center justify-center rounded-full text-foreground/80 [&_svg]:size-3">
          <span className="step-ring absolute inset-0 rounded-full" aria-hidden />
          {now ? now.connector ? <AppMark id={now.connector} /> : toolIcon(now.name) : <Brain />}
        </span>
        {now ? (
          <StepText view={describeStep(now, root)} className="shimmer-text min-w-0 font-medium" />
        ) : (
          <span className="shimmer-text font-medium">{last.kind === 'thinking' ? 'Thinking' : 'Working'}</span>
        )}
        {started && (
          <span className="shrink-0">
            {SEP.trim()} <Ticker since={started} />
          </span>
        )}
      </div>
    )
  }

  const failed = tools.filter((t) => t.status === 'error' && !wasStopped(t)).length
  const took = spanOf(tools)
  const summary = tools.length ? summarizeSteps(tools, (id) => appById(id, custom)?.name ?? id) : 'Thought it through'
  return (
    <div className="rise-in flex h-7 w-full min-w-0 items-center gap-1.5 text-[13px] text-muted-foreground">
      {finished && <Check className="size-3.5 shrink-0 text-success" />}
      <span className="truncate">{summary}</span>
      {took && <span className="shrink-0 tabular-nums">{SEP.trim()} {took}</span>}
      {finished && failed > 0 && (
        <span className="shrink-0">
          {SEP.trim()} {failed} {failed === 1 ? 'step' : 'steps'} retried
        </span>
      )}
    </div>
  )
}

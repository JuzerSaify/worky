import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { formatCost } from '@shared/models'
import { ArrowDownToLine, CircleCheck, CircleX, FileText, Globe, Layers, Pause, Pencil, Pin, PinOff, Play, Robot, Square } from '@/components/icons'
import { ModelIcon, modelName } from '@/components/model-icon'
import { Spinner } from '@/components/form'
import { Button } from '@/components/ui/button'
import { useApp } from '@/store/app'
import { activeRunFor, agentOf, useThreads, waitingOnUser, type Message, type Thread, type ToolCall } from '@/store/threads'
import { nextRun, scheduleLabel, useBots, whenLabel, type Bot } from '@/store/bots'
import { BotTile } from '@/features/bots/BotTile'
import { AppMark, toolIcon } from '@/features/chat/WorkGroup'
import { PlanMark, currentPlan } from '@/features/chat/ComposerTray'
import { AUTONOMY_CHIP } from '@/components/pickers'
import { describeStep, plainToolName, stepTarget } from '@shared/steps'
import { exportChat, makeBotFromChat } from '@/lib/chat'
import { cancelRun, runBot } from '@/lib/run'
import { cn, formatDuration } from '@/lib/utils'

const folder = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() || p

function tokens(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}

/** The first plain sentence of a reply, for the task history. */
function gist(m: Message): string {
  if (m.status === 'running') return 'Working on it'
  if (m.status === 'error') return m.error?.split('\n')[0] || 'Something went wrong'
  const line = m.text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~|]+/g, '')
    .split('\n')
    .map((l) => l.trim())
    .find(Boolean)
  return line || (m.status === 'canceled' ? 'Stopped' : 'Done')
}

/** Everything the overview shows, worked out once per change to the chat. */
function useFacts(t: Thread | undefined) {
  return useMemo(() => {
    if (!t) return null
    const replies = t.messages.filter((m) => m.role === 'assistant')
    const files = new Map<string, { runId: string; additions: number; deletions: number; status: string }>()
    for (const m of [...replies].reverse()) {
      for (const c of m.changes ?? []) if (!files.has(c.path) && m.runId) files.set(c.path, { runId: m.runId, additions: c.additions, deletions: c.deletions, status: c.status })
    }
    const apps = new Set<string>()
    for (const m of replies) for (const p of m.parts) if (p.kind === 'tool' && p.tool.connector) apps.add(p.tool.connector)
    const last = replies.at(-1)
    const steps = last ? last.parts.filter((p): p is { kind: 'tool'; tool: ToolCall } => p.kind === 'tool' && !/^(Update plan|Read plan)$/.test(plainToolName(p.tool.name))).map((p) => p.tool) : []
    const model = [...replies].reverse().find((m) => m.plan?.modelLabel || m.plan?.model)?.plan
    return {
      replies,
      last,
      steps,
      files: [...files.entries()],
      apps: [...apps],
      plan: last ? currentPlan(last.parts) : [],
      model: model?.modelLabel || model?.model,
      modelId: model?.model,
      worked: replies.reduce((n, m) => n + (m.durationMs ?? 0), 0),
      tokens: replies.reduce((n, m) => n + (m.usage?.inputTokens ?? 0) + (m.usage?.outputTokens ?? 0), 0),
      cached: replies.reduce((n, m) => n + (m.usage?.cachedTokens ?? 0), 0),
      input: replies.reduce((n, m) => n + (m.usage?.inputTokens ?? 0), 0),
      cost: replies.reduce((n, m) => n + (m.usage?.costUsd ?? 0), 0),
      artifacts: Object.values(t.artifacts ?? {}).sort((a, b) => b.updatedAt - a.updatedAt)
    }
  }, [t])
}

function Card({ title, aside, children, className }: { title: string; aside?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn('rise-in', className)}>
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-[12.5px] font-medium text-muted-foreground">{title}</h3>
        {aside}
      </div>
      {children}
    </section>
  )
}

/** Time since a run started, ticking while it runs. */
function useElapsed(from: number | undefined, live: boolean): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!live) return
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [live])
  return from ? now - from : 0
}

/** The task right now: what Worky is doing, for how long, and a way to stop it. */
function NowCard({ thread, facts }: { thread: Thread; facts: NonNullable<ReturnType<typeof useFacts>> }) {
  const running = activeRunFor(thread)
  const waiting = waitingOnUser(thread)
  const last = facts.last
  const elapsed = useElapsed(last?.createdAt, Boolean(running))
  const current = [...facts.steps].reverse().find((s) => s.status === 'running')
  const doing = current ? describeStep(current, thread.workspace) : null
  const [tone, title, detail] = waiting
    ? ['warning', 'Needs your OK', 'Worky is waiting for you in the chat.']
    : running
      ? ['live', doing ? [doing.verb, doing.target].filter(Boolean).join(' ') : 'Thinking', `${formatDuration(elapsed)} · ${facts.steps.length} step${facts.steps.length === 1 ? '' : 's'} so far`]
      : last?.status === 'error'
        ? ['error', 'Stopped with a problem', last.error?.split('\n')[0] ?? '']
        : last?.status === 'canceled'
          ? ['idle', 'Stopped', 'You stopped the last task.']
          : last
            ? ['done', 'Done', `${last.durationMs ? formatDuration(last.durationMs) : ''}${facts.steps.length ? ` · ${facts.steps.length} step${facts.steps.length === 1 ? '' : 's'}` : ''}`.replace(/^ · /, '')]
            : ['idle', 'Ready', 'Ask Worky for something to get started.']
  return (
    <div
      className={cn(
        'rise-in rounded-2xl border p-4',
        tone === 'live' && 'border-ping/30 bg-ping/[0.04]',
        tone === 'warning' && 'border-warning/30 bg-warning/[0.06]',
        tone === 'error' && 'border-destructive/25 bg-destructive/[0.04]'
      )}
    >
      <div className="flex items-start gap-3">
        <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center [&_svg]:size-[18px]">
          {tone === 'live' ? (
            <Spinner className="size-4 text-ping" />
          ) : tone === 'warning' ? (
            <span className="size-2.5 animate-pulse rounded-full bg-warning" />
          ) : tone === 'error' ? (
            <CircleX className="text-destructive" />
          ) : tone === 'done' ? (
            <CircleCheck className="text-success" />
          ) : (
            <span className="size-2.5 rounded-full bg-muted-foreground/40" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className={cn('truncate text-[15px] font-medium', tone === 'live' && 'shimmer-text')}>{title}</div>
          {detail && <div className="mt-0.5 line-clamp-2 text-[12.5px] text-muted-foreground tabular-nums">{detail}</div>}
        </div>
        {running && (
          <Button size="sm" variant="outline" className="h-8 shrink-0 rounded-full px-3" onClick={() => cancelRun(running.runId)}>
            <Square className="size-3 fill-current" /> Stop
          </Button>
        )}
      </div>
    </div>
  )
}

/** The live step list: newest last, each one opens what it touched. */
function Steps({ steps, root }: { steps: ToolCall[]; root: string | null }) {
  const showFile = useApp((s) => s.showFile)
  const openInBrowser = useApp((s) => s.openInBrowser)
  const shown = steps.slice(-8)
  return (
    <ol className="relative space-y-0.5 before:absolute before:top-3 before:bottom-3 before:left-[9px] before:w-px before:bg-border">
      {shown.map((t) => {
        const v = describeStep(t, root)
        const target = stepTarget(t)
        const open = target.url ? () => openInBrowser(target.url!) : target.file && t.status === 'done' ? () => showFile(target.file!) : undefined
        return (
          <li key={t.id}>
            <button
              onClick={open}
              disabled={!open}
              className="relative flex h-8 w-full items-center gap-2.5 rounded-lg pr-2 text-left text-[13px] transition-colors enabled:hover:bg-accent/60 disabled:cursor-default"
            >
              <span className={cn('relative z-10 flex size-[19px] shrink-0 items-center justify-center rounded-full bg-background [&_svg]:size-[13px]', t.status === 'error' ? 'text-destructive' : 'text-muted-foreground')}>
                {t.status === 'running' ? <Spinner className="size-3" /> : t.status === 'error' ? <CircleX /> : t.connector ? <AppMark id={t.connector} /> : toolIcon(t.name)}
              </span>
              <span className="shrink-0 text-foreground/80">{v.verb}</span>
              {v.target && <span className={cn('min-w-0 truncate', v.mono && 'font-mono text-[12px] text-foreground/70')}>{v.target}</span>}
              <span className="flex-1" />
              {open && <span className="shrink-0 text-muted-foreground [&_svg]:size-3.5">{target.url ? <Globe /> : <FileText />}</span>}
            </button>
          </li>
        )
      })}
    </ol>
  )
}

function Status({ thread, bot }: { thread: Thread; bot: Bot }) {
  const next = !bot.paused && bot.schedule !== 'off' ? nextRun(bot, Date.now(), bot.lastRun) : null
  const lastAt = thread.messages.at(-1)?.createdAt
  return <span className="text-[12.5px] text-muted-foreground">{next ? `Next run ${whenLabel(next)}` : bot.paused ? 'Schedule paused' : lastAt ? `Last active ${whenLabel(lastAt)}` : scheduleLabel(bot)}</span>
}

function Chip({ icon, label, onClick, disabled }: { icon: ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="inline-flex h-8 items-center gap-1.5 rounded-full border bg-background px-3 text-[12.5px] text-foreground/85 transition-colors hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5 [&_svg]:text-muted-foreground"
    >
      {icon}
      {label}
    </button>
  )
}

/**
 * Overview: the task at a glance. What Worky is doing now (or how the last task ended), its plan,
 * the latest steps, what it changed and made, and what it cost. For a bot, its job and schedule.
 */
export function AboutTab() {
  const thread = useThreads((s) => (s.activeId ? s.threads[s.activeId] : undefined))
  const bot = useBots((s) => (thread?.botId ? s.bots[thread.botId] : undefined))
  const editBot = useBots((s) => s.edit)
  const settings = useApp((s) => s.settings)
  const setBotDialog = useApp((s) => s.setBotDialog)
  const showDiff = useApp((s) => s.showDiff)
  const showArtifact = useApp((s) => s.showArtifact)
  const facts = useFacts(thread)

  if (!thread || !facts) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-8 text-center">
        <span className="flex size-11 items-center justify-center rounded-2xl bg-muted text-muted-foreground [&_svg]:size-5">
          <Layers />
        </span>
        <h3 className="mt-3 text-[15px] font-medium">Nothing running yet</h3>
        <p className="mt-1 max-w-[260px] text-[13px] leading-relaxed text-muted-foreground">Start a task and follow it here: its plan, each step, the files it changes and what it makes.</p>
      </div>
    )
  }

  const agent = agentOf(thread)
  const running = Boolean(activeRunFor(thread))
  const autonomy = settings ? AUTONOMY_CHIP[settings.autonomy] : undefined
  const done = facts.plan.filter((p) => p.status === 'done').length
  const history = facts.replies.slice(-5).reverse()

  return (
    <div className="scroll-thin h-full overflow-y-auto">
      <div className="space-y-6 px-5 pt-5 pb-10">
        {bot && (
          <div className="flex items-center gap-3">
            <BotTile bot={bot} size={40} />
            <div className="min-w-0 flex-1">
              <div className="truncate text-[15px] font-medium">{bot.name}</div>
              <Status thread={thread} bot={bot} />
            </div>
          </div>
        )}

        <NowCard thread={thread} facts={facts} />

        {facts.plan.length > 0 && (
          <Card title="Plan" aside={<span className="text-[12px] text-muted-foreground tabular-nums">{done} of {facts.plan.length}</span>}>
            <div className="mb-3 h-1 overflow-hidden rounded-full bg-muted">
              <div className="h-full rounded-full bg-foreground transition-[width] duration-500" style={{ width: `${(done / facts.plan.length) * 100}%` }} />
            </div>
            <ul className="space-y-1.5">
              {facts.plan.map((p, i) => (
                <li key={i} className="flex items-start gap-2.5 text-[13.5px]">
                  <span className="mt-0.5">
                    <PlanMark status={running ? p.status : p.status === 'active' ? 'todo' : p.status} />
                  </span>
                  <span className={cn('min-w-0', p.status === 'done' ? 'text-muted-foreground line-through decoration-border' : p.status === 'active' ? 'font-medium' : 'text-foreground/80')}>{p.text}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {facts.steps.length > 0 && (
          <Card title={running ? 'Live steps' : 'Steps'} aside={facts.steps.length > 8 ? <span className="text-[12px] text-muted-foreground">Last 8 of {facts.steps.length}</span> : undefined}>
            <Steps steps={facts.steps} root={thread.workspace} />
          </Card>
        )}

        {facts.files.length > 0 && (
          <Card title="Changes" aside={<span className="text-[12px] text-muted-foreground">{facts.files.length} file{facts.files.length === 1 ? '' : 's'}</span>}>
            <div className="overflow-hidden rounded-xl border">
              {facts.files.slice(0, 10).map(([path, f]) => (
                <button key={path} onClick={() => showDiff(f.runId, path)} className="flex h-9 w-full items-center gap-2.5 border-b px-3 text-left transition-colors last:border-b-0 hover:bg-accent/60">
                  <FileText className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]" title={path}>
                    {path.split(/[\\/]/).pop()}
                  </span>
                  <span className="shrink-0 font-mono text-[11.5px] tabular-nums">
                    {f.status === 'deleted' ? (
                      <span className="text-destructive">deleted</span>
                    ) : (
                      <>
                        <span className="text-success">+{f.additions}</span> <span className="text-destructive">−{f.deletions}</span>
                      </>
                    )}
                  </span>
                </button>
              ))}
            </div>
          </Card>
        )}

        {facts.artifacts.length > 0 && (
          <Card title="Made in this chat">
            <div className="space-y-1">
              {facts.artifacts.slice(0, 6).map((a) => (
                <button key={a.id} onClick={() => showArtifact(thread.id, a.id)} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2 text-left text-[13.5px] transition-colors hover:bg-accent/60">
                  <Layers className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate">{a.title}</span>
                  <span className="shrink-0 text-[12px] text-muted-foreground">v{a.versions?.length ?? 1}</span>
                </button>
              ))}
            </div>
          </Card>
        )}

        {bot && (bot.task.trim() || bot.instructions.trim()) && (
          <Card title="Its job">
            <p className="line-clamp-6 text-[13.5px] leading-relaxed whitespace-pre-wrap text-foreground/85">{bot.instructions.trim() || bot.task.trim()}</p>
          </Card>
        )}

        {history.length > 1 && (
          <Card title="Earlier in this chat">
            <ul className="space-y-0.5">
              {history.slice(1).map((m) => (
                <li key={m.id} className="flex h-8 items-center gap-2.5 text-[13px]">
                  <span className="flex size-4 shrink-0 items-center justify-center [&_svg]:size-3.5">
                    {m.status === 'error' ? <CircleX className="text-destructive" /> : m.status === 'canceled' ? <Square className="text-muted-foreground" /> : <CircleCheck className="text-success" />}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-foreground/85">{gist(m)}</span>
                  <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">{whenLabel(m.createdAt).split(', ').pop()}</span>
                </li>
              ))}
            </ul>
          </Card>
        )}

        {facts.replies.length > 0 && (
          <Card title="Usage">
            <dl className="grid grid-cols-3 gap-3">
              {[
                ['Worked', facts.worked ? formatDuration(facts.worked) : '–'],
                ['Tokens', facts.tokens ? tokens(facts.tokens) : '–'],
                ['Cost', facts.cost ? formatCost(facts.cost) : '–']
              ].map(([k, v]) => (
                <div key={k} className="rounded-xl bg-muted/50 px-3 py-2.5">
                  <dt className="text-[11.5px] text-muted-foreground">{k}</dt>
                  <dd className="mt-0.5 text-[15px] font-medium tabular-nums">{v}</dd>
                </div>
              ))}
            </dl>
          </Card>
        )}

        <Card title="Details">
          <dl className="space-y-2 text-[13px]">
            <div className="flex items-center gap-3">
              <dt className="w-24 shrink-0 text-muted-foreground">Model</dt>
              <dd className="flex min-w-0 items-center gap-1.5 truncate">
                <ModelIcon provider={agent} model={facts.modelId} label={facts.model} size={14} />
                {modelName(agent, facts.model, facts.modelId)}
              </dd>
            </div>
            <div className="flex items-center gap-3">
              <dt className="w-24 shrink-0 text-muted-foreground">Project</dt>
              <dd className="truncate">{thread.workspace ? folder(thread.workspace) : 'No project'}</dd>
            </div>
            {autonomy && (
              <div className="flex items-center gap-3">
                <dt className="w-24 shrink-0 text-muted-foreground">Permissions</dt>
                <dd className="truncate">{autonomy}</dd>
              </div>
            )}
            {bot && (
              <div className="flex items-center gap-3">
                <dt className="w-24 shrink-0 text-muted-foreground">Schedule</dt>
                <dd className="truncate">{scheduleLabel(bot) + (bot.paused ? ' (paused)' : '')}</dd>
              </div>
            )}
            {facts.apps.length > 0 && (
              <div className="flex items-center gap-3">
                <dt className="w-24 shrink-0 text-muted-foreground">Apps used</dt>
                <dd className="flex items-center gap-1.5">
                  {facts.apps.map((id) => (
                    <AppMark key={id} id={id} />
                  ))}
                </dd>
              </div>
            )}
            <div className="flex items-center gap-3">
              <dt className="w-24 shrink-0 text-muted-foreground">Started</dt>
              <dd className="truncate">{whenLabel(thread.createdAt)}</dd>
            </div>
          </dl>
        </Card>

        <div className="flex flex-wrap gap-2">
          {bot ? (
            <>
              <Chip icon={<Play />} label="Run now" disabled={running || !bot.task.trim()} onClick={() => runBot(bot, { show: true })} />
              <Chip icon={<Pencil />} label="Edit bot" onClick={() => setBotDialog({ id: bot.id })} />
              <Chip icon={bot.pinned ? <PinOff /> : <Pin />} label={bot.pinned ? 'Unpin' : 'Pin'} onClick={() => editBot(bot.id, { pinned: !bot.pinned })} />
              {bot.schedule !== 'off' && <Chip icon={bot.paused ? <Play /> : <Pause />} label={bot.paused ? 'Resume' : 'Pause'} onClick={() => editBot(bot.id, { paused: !bot.paused })} />}
            </>
          ) : (
            !thread.private && (
              <>
                <Chip icon={thread.pinned ? <PinOff /> : <Pin />} label={thread.pinned ? 'Unpin' : 'Pin'} onClick={() => useThreads.getState().pin(thread.id, !thread.pinned)} />
                <Chip icon={<Robot />} label="Make it a bot" onClick={() => makeBotFromChat(thread.id)} />
              </>
            )
          )}
          <Chip icon={<ArrowDownToLine />} label="Export" onClick={() => void exportChat(thread.id)} />
        </div>
      </div>
    </div>
  )
}

import { useMemo, type ReactNode } from 'react'
import { PROVIDERS } from '@shared/providers'
import type { ProviderId } from '@shared/types'
import { ArrowDownToLine, CircleCheck, CircleX, FolderTree, Layers, Pause, Pencil, Pin, PinOff, Play, Robot, Square } from '@/components/icons'
import { ChatAvatar } from '@/components/chat-avatar'
import { ModelIcon, modelName } from '@/components/model-icon'
import { Spinner } from '@/components/form'
import { useApp } from '@/store/app'
import { activeRunFor, agentOf, useThreads, waitingOnUser, type Message, type Thread } from '@/store/threads'
import { nextRun, scheduleLabel, useBots, whenLabel, type Bot } from '@/store/bots'
import { BotTile } from '@/features/bots/BotTile'
import { Mascot } from '@/features/mascot/Mascot'
import { useAgentMood } from '@/features/mascot/mood'
import { AppMark } from '@/features/chat/WorkGroup'
import { PlanMark, currentPlan } from '@/features/chat/ComposerTray'
import { AUTONOMY_CHIP } from '@/components/pickers'
import { exportChat, makeBotFromChat } from '@/lib/chat'
import { runBot } from '@/lib/run'
import { cn } from '@/lib/utils'

const folder = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() || p

function duration(ms: number): string {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.round(s / 60)
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`
}

function tokens(n: number): string {
  return n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n)
}

/** The first plain sentence of a reply, for the activity list. */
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

/** Everything the panel shows, worked out once per change to the chat. */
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
    const model = [...replies].reverse().find((m) => m.plan?.modelLabel || m.plan?.model)?.plan
    return {
      replies,
      files: [...files.entries()],
      apps: [...apps],
      plan: last ? currentPlan(last.parts) : [],
      model: model?.modelLabel || model?.model,
      modelId: model?.model,
      worked: replies.reduce((n, m) => n + (m.durationMs ?? 0), 0),
      tokens: replies.reduce((n, m) => n + (m.usage?.inputTokens ?? 0) + (m.usage?.outputTokens ?? 0), 0),
      cost: replies.reduce((n, m) => n + (m.usage?.costUsd ?? 0), 0),
      artifacts: Object.keys(t.artifacts ?? {}).length
    }
  }, [t])
}

function Action({ icon, label, onClick, disabled }: { icon: ReactNode; label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      onClick={onClick}
      disabled={disabled}
      className="group flex w-[76px] flex-col items-center gap-1.5 text-[12px] text-muted-foreground transition-colors hover:text-foreground disabled:pointer-events-none disabled:opacity-40"
    >
      <span className="flex size-11 items-center justify-center rounded-full bg-muted text-foreground transition-[background-color,transform] group-hover:bg-accent group-active:scale-95 [&_svg]:size-[18px]">{icon}</span>
      {label}
    </button>
  )
}

function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="rise-in">
      <div className="mb-1.5 flex items-center justify-between px-1">
        <h3 className="text-[12.5px] font-medium text-muted-foreground">{title}</h3>
        {aside}
      </div>
      <div className="divide-y divide-border/70 overflow-hidden rounded-2xl border bg-card">{children}</div>
    </section>
  )
}

function Row({ label, children, onClick }: { label: string; children: ReactNode; onClick?: () => void }) {
  const Tag = onClick ? 'button' : 'div'
  return (
    <Tag onClick={onClick} className={cn('flex min-h-11 w-full items-center gap-3 px-3.5 py-2 text-left text-[13.5px]', onClick && 'transition-colors hover:bg-accent/60')}>
      <span className="w-[92px] shrink-0 text-muted-foreground">{label}</span>
      <span className="flex min-w-0 flex-1 items-center gap-2 truncate">{children}</span>
    </Tag>
  )
}

function Status({ thread, bot }: { thread: Thread; bot?: Bot }) {
  const running = Boolean(activeRunFor(thread))
  const waiting = waitingOnUser(thread)
  const next = bot && !bot.paused && bot.schedule !== 'off' ? nextRun(bot, Date.now(), bot.lastRun) : null
  const lastAt = thread.messages.at(-1)?.createdAt
  const [tone, text] = waiting
    ? ['bg-warning/12 text-warning', 'Needs your OK']
    : running
      ? ['bg-muted text-foreground', 'Working…']
      : next
        ? ['bg-muted text-muted-foreground', `Next run ${whenLabel(next)}`]
        : bot?.paused
          ? ['bg-muted text-muted-foreground', 'Schedule paused']
          : ['bg-muted text-muted-foreground', lastAt ? `Last active ${whenLabel(lastAt)}` : 'Ready']
  return (
    <span className={cn('mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[12px] font-medium', tone)}>
      {running && !waiting && <Spinner className="size-3" />}
      {text}
    </span>
  )
}

/**
 * Who you're talking to, like a contact's profile in a messenger: their face and status, what you
 * can do with them, and what they've done in this chat (plan, recent runs, files, apps, usage).
 */
export function AboutTab() {
  const thread = useThreads((s) => (s.activeId ? s.threads[s.activeId] : undefined))
  const bot = useBots((s) => (thread?.botId ? s.bots[thread.botId] : undefined))
  const editBot = useBots((s) => s.edit)
  const settings = useApp((s) => s.settings)
  const setBotDialog = useApp((s) => s.setBotDialog)
  const setPanel = useApp((s) => s.setPanel)
  const showDiff = useApp((s) => s.showDiff)
  const mood = useAgentMood(thread?.id ?? '__none__')
  const facts = useFacts(thread)

  if (!thread || !facts) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-8 text-center">
        <Mascot size={96} mood={mood} />
        <h3 className="mt-3 text-[15px] font-medium">Start a chat</h3>
        <p className="mt-1 max-w-[260px] text-[13px] text-muted-foreground">Who's working on it, what they did and what it cost shows up here.</p>
      </div>
    )
  }

  const agent: ProviderId | undefined = agentOf(thread)
  const running = Boolean(activeRunFor(thread))
  const autonomy = settings ? AUTONOMY_CHIP[settings.autonomy] : undefined
  const recent = facts.replies.slice(-6).reverse()

  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto max-w-[440px] space-y-5 px-5 pt-7 pb-10">
        <div className="flex flex-col items-center text-center">
          {bot ? <BotTile bot={bot} size={96} tile={false} live mood={mood} /> : <ChatAvatar agent={agent} model={facts.modelId} label={facts.model} size={72} />}
          <h2 className="mt-3 line-clamp-2 text-[19px] leading-tight font-semibold tracking-[-0.01em]">{bot ? bot.name : thread.title}</h2>
          <p className="mt-1 line-clamp-2 text-[13px] text-muted-foreground">
            {bot ? bot.about || scheduleLabel(bot) : agent ? `Chat with ${modelName(agent, facts.model)}` : 'Chat'}
          </p>
          <Status thread={thread} bot={bot} />
        </div>

        <div className="flex justify-center gap-1">
          {bot ? (
            <>
              <Action icon={<Play />} label="Run now" disabled={running || !bot.task.trim()} onClick={() => runBot(bot, { show: true })} />
              <Action icon={<Pencil />} label="Edit" onClick={() => setBotDialog({ id: bot.id })} />
              <Action icon={bot.pinned ? <PinOff /> : <Pin />} label={bot.pinned ? 'Unpin' : 'Pin'} onClick={() => editBot(bot.id, { pinned: !bot.pinned })} />
              {bot.schedule !== 'off' && (
                <Action icon={bot.paused ? <Play /> : <Pause />} label={bot.paused ? 'Resume' : 'Pause'} onClick={() => editBot(bot.id, { paused: !bot.paused })} />
              )}
            </>
          ) : (
            <>
              {!thread.private && <Action icon={<Robot />} label="Make a bot" onClick={() => makeBotFromChat(thread.id)} />}
              <Action icon={<FolderTree />} label="Files" onClick={() => setPanel(true, 'files')} />
              <Action icon={<Layers />} label="Artifacts" onClick={() => setPanel(true, 'artifacts')} />
              <Action icon={<ArrowDownToLine />} label="Export" onClick={() => void exportChat(thread.id)} />
            </>
          )}
        </div>

        {bot && (bot.task.trim() || bot.instructions.trim()) && (
          <Section title="What it does">
            <p className="line-clamp-6 px-3.5 py-3 text-[13.5px] leading-relaxed whitespace-pre-wrap">{bot.instructions.trim() || bot.task.trim()}</p>
          </Section>
        )}

        <Section title="Details">
          <Row label="Agent">
            {agent ? (
              <>
                <ModelIcon provider={agent} model={facts.modelId} label={facts.model} size={16} />
                <span className="truncate">{modelName(agent, facts.model)}</span>
                <span className="truncate text-muted-foreground">via {PROVIDERS[agent].name}</span>
              </>
            ) : (
              <span className="text-muted-foreground">Auto picks one</span>
            )}
          </Row>
          <Row label="Project">{thread.workspace ? folder(thread.workspace) : <span className="text-muted-foreground">No project</span>}</Row>
          {autonomy && <Row label="Approvals">{autonomy}</Row>}
          {bot && <Row label="Schedule">{scheduleLabel(bot) + (bot.paused ? ' (paused)' : '')}</Row>}
          <Row label="Started">{whenLabel(thread.createdAt)}</Row>
        </Section>

        {facts.plan.length > 0 && (
          <Section title="Plan" aside={<span className="text-[12px] text-muted-foreground">{facts.plan.filter((p) => p.status === 'done').length} of {facts.plan.length}</span>}>
            {facts.plan.map((p, i) => (
              <div key={i} className="flex items-start gap-2.5 px-3.5 py-2 text-[13.5px]">
                <span className="mt-0.5">
                  <PlanMark status={p.status} />
                </span>
                <span className={cn('min-w-0', p.status === 'done' && 'text-muted-foreground line-through decoration-border')}>{p.text}</span>
              </div>
            ))}
          </Section>
        )}

        {recent.length > 0 && (
          <Section title="Recent runs">
            {recent.map((m) => (
              <div key={m.id} className="flex items-center gap-3 px-3.5 py-2.5">
                <span className="flex size-4 shrink-0 items-center justify-center [&_svg]:size-4">
                  {m.status === 'running' ? (
                    <Spinner className="size-3.5" />
                  ) : m.status === 'error' ? (
                    <CircleX className="text-destructive" />
                  ) : m.status === 'canceled' ? (
                    <Square className="text-muted-foreground" />
                  ) : (
                    <CircleCheck className="text-success" />
                  )}
                </span>
                <span className="min-w-0 flex-1 truncate text-[13.5px]">{gist(m)}</span>
                <span className="shrink-0 text-[12px] text-muted-foreground tabular-nums">
                  {whenLabel(m.createdAt).split(', ').pop()}
                  {m.durationMs ? ` · ${duration(m.durationMs)}` : ''}
                </span>
              </div>
            ))}
          </Section>
        )}

        {facts.files.length > 0 && (
          <Section title={`Files changed · ${facts.files.length}`}>
            {facts.files.slice(0, 8).map(([path, f]) => (
              <button key={path} onClick={() => showDiff(f.runId, path)} className="flex w-full items-center gap-3 px-3.5 py-2 text-left transition-colors hover:bg-accent/60">
                <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{path.split(/[\\/]/).pop()}</span>
                <span className="shrink-0 font-mono text-[12px] tabular-nums">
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
          </Section>
        )}

        {facts.apps.length > 0 && (
          <Section title="Apps it used">
            <div className="flex flex-wrap items-center gap-2 px-3.5 py-3">
              {facts.apps.map((id) => (
                <span key={id} className="flex size-8 items-center justify-center rounded-lg border bg-background" title={id}>
                  <AppMark id={id} />
                </span>
              ))}
            </div>
          </Section>
        )}

        {facts.replies.length > 0 && (
          <Section title="Usage">
            <div className="grid grid-cols-3 divide-x divide-border/70">
              {[
                ['Runs', String(facts.replies.length)],
                ['Worked', facts.worked ? duration(facts.worked) : '—'],
                facts.cost > 0 ? ['Cost', `$${facts.cost.toFixed(facts.cost < 1 ? 3 : 2)}`] : ['Tokens', facts.tokens ? tokens(facts.tokens) : '—']
              ].map(([k, v]) => (
                <div key={k} className="px-3.5 py-3">
                  <div className="text-[12px] text-muted-foreground">{k}</div>
                  <div className="mt-0.5 text-[15px] font-semibold tabular-nums">{v}</div>
                </div>
              ))}
            </div>
          </Section>
        )}
      </div>
    </div>
  )
}

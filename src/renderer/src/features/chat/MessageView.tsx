import { memo, useEffect, useState } from 'react'
import { Ban, Check, CircleAlert, Copy, FileText, Info, RotateCw, TriangleAlert } from '@/components/icons'
import { EFFORT_META, PROVIDERS } from '@shared/providers'
import { useThreads, type Message, type Part } from '@/store/threads'
import { Markdown } from '@/components/markdown'
import { ProviderIcon, Logo } from '@/components/brand'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useApp } from '@/store/app'
import { copyText, cn, formatDuration, formatTokens } from '@/lib/utils'
import { retryLast } from '@/lib/run'
import { SEP, WorkGroup } from './WorkGroup'
import { ChangesBar } from './ChangesBar'
import { ApprovalCard } from './ApprovalCard'
import { ArtifactChip } from '../artifacts/ArtifactChip'

export const UserMessage = memo(function UserMessage({ message }: { message: Message }) {
  const images = message.attachments?.filter((a) => a.image) ?? []
  const files = message.attachments?.filter((a) => !a.image) ?? []
  return (
    <div className="rise-in flex flex-col items-end gap-1.5">
      {images.length > 0 && (
        <div className={cn('flex max-w-[80%] flex-wrap justify-end gap-1.5', images.length === 1 && 'max-w-[min(80%,360px)]')}>
          {images.map((a) => (
            <button
              key={a.path}
              onClick={() => void window.worky.shell.openPath(a.path)}
              className={cn('overflow-hidden rounded-2xl border bg-muted transition-opacity hover:opacity-90', images.length === 1 ? 'max-h-72' : 'size-28')}
              title={`${a.name} · open`}
            >
              {a.thumb ? (
                <img src={a.thumb} alt={a.name} draggable={false} className={cn(images.length === 1 ? 'max-h-72 w-auto' : 'size-full object-cover')} />
              ) : (
                <span className="flex size-28 items-center justify-center text-xs text-muted-foreground">{a.name}</span>
              )}
            </button>
          ))}
        </div>
      )}
      {files.length > 0 && (
        <div className="flex max-w-[80%] flex-wrap justify-end gap-1.5">
          {files.map((a) => (
            <button
              key={a.path}
              onClick={() => void window.worky.shell.openPath(a.path)}
              className="inline-flex h-8 max-w-[240px] items-center gap-1.5 rounded-xl border bg-card px-2.5 text-[12.5px] hover:bg-accent"
              title={a.path}
            >
              <FileText className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{a.name}</span>
            </button>
          ))}
        </div>
      )}
      <div className="selectable max-w-[80%] rounded-3xl bg-bubble px-5 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap">{message.text}</div>
    </div>
  )
})

const PUBLISH = /^(Publish artifact|(worky\.)?worky_artifact)$/

type Block =
  | { kind: 'text'; text: string }
  | { kind: 'work'; parts: Part[] }
  | { kind: 'notice'; level: 'info' | 'warn'; text: string }
  | Extract<Part, { kind: 'approval' }>
  | { kind: 'artifacts'; items: Array<{ id: string; version: number }> }

function toBlocks(parts: Part[]): Block[] {
  const out: Block[] = []
  for (const p of parts) {
    if (p.kind === 'text') out.push({ kind: 'text', text: p.text })
    else if (p.kind === 'notice') out.push({ kind: 'notice', level: p.level, text: p.text })
    else if (p.kind === 'approval') out.push(p)
    else if (p.kind === 'artifact') {
      // Consecutive artifacts share one block, shown as a grid of cards.
      const last = out[out.length - 1]
      if (last?.kind === 'artifacts') last.items.push({ id: p.id, version: p.version })
      else out.push({ kind: 'artifacts', items: [{ id: p.id, version: p.version }] })
    } else if (p.kind === 'tool' && PUBLISH.test(p.tool.name) && p.tool.status !== 'error') {
      // The artifact card stands for the publish call; an empty work group would only add noise.
      continue
    }
    else {
      const last = out[out.length - 1]
      if (last?.kind === 'work') last.parts.push(p)
      else out.push({ kind: 'work', parts: [p] })
    }
  }
  return out
}

function Elapsed({ since }: { since: number }) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  return <span className="tabular-nums">{formatDuration(Math.max(0, now - since))}</span>
}

function IconAction({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-xs" className="size-7 text-muted-foreground" onClick={onClick} aria-label={label}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

export const AssistantMessage = memo(function AssistantMessage({ message, threadId, isLast }: { message: Message; threadId: string; isLast: boolean }) {
  const running = message.status === 'running'
  const plan = message.plan
  const blocks = toBlocks(message.parts)
  const [copied, setCopied] = useState(false)
  const openSettings = useApp((s) => s.openSettings)
  const workspace = useThreads((s) => s.threads[threadId]?.workspace ?? null)

  return (
    <div className="group/msg">
      {/* Which agent answered, at what effort. Hover for the super-agent's reasoning. */}
      <div className="mb-2.5 flex items-center gap-2 text-[13px]">
        {plan ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="flex cursor-default items-center gap-2">
                <ProviderIcon id={plan.provider} size={16} />
                <span className="font-medium">{PROVIDERS[plan.provider].name}</span>
                <span className="text-muted-foreground">
                  {plan.modelLabel ? `${plan.modelLabel}${SEP}` : ''}
                  {EFFORT_META[plan.effort].label} effort
                </span>
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start" className="max-w-sm leading-relaxed">
              {plan.reason}
            </TooltipContent>
          </Tooltip>
        ) : (
          <span className="flex items-center gap-2">
            <Logo size={16} />
            <span className="shimmer-text font-medium">Choosing the best agent…</span>
          </span>
        )}
        {running && plan && (
          <span className="text-muted-foreground">
            · <Elapsed since={message.createdAt} />
          </span>
        )}
      </div>

      {blocks.map((b, i) =>
        b.kind === 'text' ? (
          <div key={i} className="rise-in">
            <Markdown text={b.text} />
          </div>
        ) : b.kind === 'work' ? (
          <WorkGroup key={i} parts={b.parts} running={running && i === blocks.length - 1} root={workspace} />
        ) : b.kind === 'artifacts' ? (
          <div key={i} className={cn('rise-in my-3 grid gap-2', b.items.length > 1 ? 'sm:grid-cols-2' : 'max-w-md')}>
            {b.items.map((a) => (
              <ArtifactChip key={a.id} threadId={threadId} id={a.id} version={a.version} />
            ))}
          </div>
        ) : b.kind === 'approval' ? (
          <ApprovalCard key={b.request.id} request={b.request} state={b.state} rule={b.rule} agent={plan ? PROVIDERS[plan.provider].name : 'The agent'} />
        ) : (
          <div key={i} className={cn('rise-in my-2.5 flex items-start gap-2 text-[13px]', b.level === 'warn' ? 'text-warning' : 'text-muted-foreground')}>
            {b.level === 'warn' ? <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> : <Info className="mt-0.5 size-3.5 shrink-0" />}
            {b.text}
          </div>
        )
      )}

      {plan && running && blocks.length === 0 && <div className="shimmer-text text-[15px]">Thinking…</div>}

      {message.error && (
        <div className="mt-3 rounded-2xl border border-destructive/25 bg-destructive/5 p-4">
          <div className="flex items-center gap-2 text-sm font-medium text-destructive">
            <CircleAlert className="size-4" /> Something went wrong
          </div>
          <pre className="selectable scroll-thin mt-2 max-h-44 overflow-auto font-mono text-xs leading-relaxed whitespace-pre-wrap text-muted-foreground">
            {message.error}
          </pre>
          <div className="mt-3 flex gap-2">
            <Button size="sm" variant="outline" onClick={() => retryLast(threadId)}>
              <RotateCw /> Try again
            </Button>
            <Button size="sm" variant="ghost" onClick={() => openSettings('agents')}>
              Check agents
            </Button>
          </div>
        </div>
      )}

      {!running && message.runId && message.changes && message.changes.length > 0 && (
        <ChangesBar runId={message.runId} files={message.changes} undone={message.undone} />
      )}

      {message.status === 'canceled' && (
        <div className="mt-2 flex items-center gap-1.5 text-[13px] text-muted-foreground">
          <Ban className="size-3.5" /> Stopped
        </div>
      )}

      {!running && message.status !== 'canceled' && message.text && (
        <div
          className={cn('-ml-1.5 mt-2 flex items-center gap-0.5 opacity-0 transition-opacity group-hover/msg:opacity-100', isLast && 'opacity-100')}
        >
          <IconAction
            label={copied ? 'Copied' : 'Copy'}
            onClick={async () => {
              if (await copyText(message.text)) {
                setCopied(true)
                setTimeout(() => setCopied(false), 1400)
              }
            }}
          >
            {copied ? <Check /> : <Copy />}
          </IconAction>
          {isLast && (
            <IconAction label="Regenerate" onClick={() => retryLast(threadId)}>
              <RotateCw />
            </IconAction>
          )}
          <span className="ml-2 text-xs text-muted-foreground tabular-nums" title={usageDetail(message.usage)}>
            {message.durationMs != null && formatDuration(message.durationMs)}
            {message.usage?.outputTokens ? `${SEP}${formatTokens((message.usage.inputTokens ?? 0) + message.usage.outputTokens)} tokens` : ''}
            {message.usage?.costUsd && message.usage.costUsd >= 0.005 ? `${SEP}$${message.usage.costUsd.toFixed(2)}` : ''}
          </span>
        </div>
      )}
    </div>
  )
})

/** "4.2k in (3.1k from cache) · 640 out" for the footer's tooltip. */
function usageDetail(u?: { inputTokens?: number; outputTokens?: number; cachedTokens?: number }): string | undefined {
  if (!u?.outputTokens) return undefined
  const cached = u.cachedTokens ? ` (${formatTokens(u.cachedTokens)} from cache)` : ''
  return `${formatTokens(u.inputTokens)} in${cached} · ${formatTokens(u.outputTokens)} out`
}

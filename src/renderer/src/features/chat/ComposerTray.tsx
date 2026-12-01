import { useEffect, useState } from 'react'
import { Check, ChevronRight, Circle, Clock, GitBranch, Globe, ListTodo, Pencil, ShieldAlert, X } from '@/components/icons'
import { PROVIDERS } from '@shared/providers'
import { parsePlan, plainToolName, type PlanItem } from '@shared/steps'
import type { Attachment } from '@shared/types'
import { useThreads, type Part, type ToolCall } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Spinner } from '@/components/form'
import { WorkspaceMenu } from '@/components/pickers'
import { cn, formatDuration } from '@/lib/utils'
import { useApp } from '@/store/app'

type Approval = Extract<Part, { kind: 'approval' }>

/** The time, once a second while `on`, for the live "Working · 0:42". */
function useTick(on: boolean): number {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!on) return
    setNow(Date.now())
    const id = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(id)
  }, [on])
  return now
}

/** What the agent is waiting on you for: an action to allow, or the browser to hand back. */
function ApprovalRow({ part, agent }: { part: Approval; agent: string }) {
  const [busy, setBusy] = useState(false)
  const { request } = part
  const answer = async (allow: boolean, remember = false) => {
    setBusy(true)
    try {
      await window.worky.agent.approve(request.id, { allow, remember })
    } finally {
      setBusy(false)
    }
  }
  const handoff = request.kind === 'handoff'
  return (
    <div className="rise-in px-3.5 pt-3 pb-2.5" role="alertdialog" aria-label={handoff ? `${agent} handed you the browser` : `${agent} needs your approval`}>
      <div className="flex items-start gap-2.5">
        <span className={cn('mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md [&_svg]:size-3.5', handoff ? 'bg-foreground text-background' : 'bg-warning/15 text-warning')}>
          {handoff ? <Globe /> : <ShieldAlert />}
        </span>
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-medium">
            {handoff ? 'Your turn in the browser' : request.title}
            <span className="font-normal text-muted-foreground">{handoff ? '' : ` · ${agent} is waiting for your OK`}</span>
          </div>
          {request.kind === 'command' ? (
            <code className="selectable mt-1 line-clamp-3 block font-mono text-[12.5px] break-all whitespace-pre-wrap text-foreground/85">
              <span className="text-muted-foreground select-none">$ </span>
              {request.detail}
            </code>
          ) : (
            <div className="selectable mt-0.5 line-clamp-3 text-[13px] break-words text-foreground/85">{request.detail}</div>
          )}
          {request.reason && <div className="mt-0.5 line-clamp-2 text-[12.5px] text-muted-foreground">{request.reason.replace(/[*`_]/g, '')}</div>}
          {handoff && <div className="mt-0.5 text-[12.5px] text-muted-foreground">Do it in the Browser tab. {agent} carries on when you press Continue.</div>}
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center justify-end gap-1.5">
        <Button size="sm" variant="ghost" className="h-8" disabled={busy} onClick={() => void answer(false)}>
          {handoff ? 'Stop the task' : 'Deny'}
        </Button>
        {!handoff && request.rule && request.ruleLabel && (
          <Button size="sm" variant="outline" className="h-8" disabled={busy} onClick={() => void answer(true, true)} title={request.rule}>
            {request.ruleLabel.replace(/`/g, '')}
          </Button>
        )}
        <Button size="sm" className="h-8 min-w-20" disabled={busy} onClick={() => void answer(true)}>
          {handoff ? 'Continue' : 'Allow'}
        </Button>
      </div>
    </div>
  )
}

function PlanMark({ status }: { status: PlanItem['status'] }) {
  if (status === 'done') return <Check className="size-3.5 text-muted-foreground" />
  if (status === 'active') return <Spinner className="size-3.5 text-foreground" />
  return <Circle className="size-3 text-muted-foreground/60" />
}

/** The agent's to-do list while it works: progress at a glance, the whole list on a click. */
function PlanRow({ items }: { items: PlanItem[] }) {
  const [open, setOpen] = useState(false)
  const done = items.filter((i) => i.status === 'done').length
  const active = items.find((i) => i.status === 'active') ?? items.find((i) => i.status === 'todo')
  return (
    <div>
      <button onClick={() => setOpen(!open)} aria-expanded={open} aria-label={`Plan, ${done} of ${items.length} done`} className="flex h-10 w-full items-center gap-2.5 px-3.5 text-left text-[13px]">
        <ListTodo className="size-4 shrink-0 text-muted-foreground" />
        <span className="shrink-0 font-medium">Plan</span>
        <span className="shrink-0 text-muted-foreground tabular-nums">
          {done} of {items.length}
        </span>
        {active && <span className="min-w-0 flex-1 truncate text-foreground/80">{active.text}</span>}
        {!active && <span className="flex-1" />}
        <span className="h-1 w-14 shrink-0 overflow-hidden rounded-full bg-foreground/10" aria-hidden>
          <span className="block h-full rounded-full bg-foreground/70 transition-[width] duration-500" style={{ width: `${(done / items.length) * 100}%` }} />
        </span>
        <ChevronRight className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')} />
      </button>
      {open && (
        <ul className="scroll-thin max-h-48 space-y-1 overflow-y-auto px-3.5 pb-3">
          {items.map((it, i) => (
            <li key={i} className="flex items-start gap-2.5 text-[13px]">
              <span className="flex h-5 w-4 shrink-0 items-center justify-center">
                <PlanMark status={it.status} />
              </span>
              <span className={cn('min-w-0', it.status === 'done' ? 'text-muted-foreground line-through decoration-muted-foreground/40' : it.status === 'active' ? 'font-medium' : 'text-foreground/80')}>
                {it.text}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function QueuedRow({ queued, running, onEdit, onRemove }: { queued: { text: string; attachments: Attachment[] }; running: boolean; onEdit: () => void; onRemove: () => void }) {
  return (
    <div className="flex h-10 items-center gap-2.5 pr-2 pl-3.5 text-[13px]">
      <Clock className="size-4 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate">
        <span className="text-muted-foreground">{running ? 'Sends when the agent finishes: ' : 'Queued: '}</span>
        {queued.text || `${queued.attachments.length} file${queued.attachments.length === 1 ? '' : 's'}`}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-xs" className="size-7 text-muted-foreground" aria-label="Edit queued message" onClick={onEdit}>
            <Pencil />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Edit</TooltipContent>
      </Tooltip>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon-xs" className="size-7 text-muted-foreground" aria-label="Remove queued message" onClick={onRemove}>
            <X />
          </Button>
        </TooltipTrigger>
        <TooltipContent>Don’t send</TooltipContent>
      </Tooltip>
    </div>
  )
}

/** The latest plan in the running reply, if the agent keeps one. */
function currentPlan(parts: Part[]): PlanItem[] {
  const last = [...parts].reverse().find((p): p is { kind: 'tool'; tool: ToolCall } => p.kind === 'tool' && /^(Update plan|Read plan)$/.test(plainToolName(p.tool.name)))
  return last ? parsePlan(last.tool) : []
}

/**
 * Everything about the current run that needs you or tells you where it stands, attached to the
 * top of the message box: approvals and hand-offs, the agent's plan, a queued follow-up, and the
 * project the chat works in.
 */
export { PlanMark }

export function ComposerTray({ running, onEditQueued }: { running: boolean; onEditQueued: (q: { text: string; attachments: Attachment[] }) => void }) {
  const thread = useThreads((s) => (s.activeId ? s.threads[s.activeId] : undefined))
  const setQueued = useThreads((s) => s.setQueued)
  const last = thread?.messages.at(-1)
  const live = running && last?.role === 'assistant' && last.status === 'running' ? last : undefined
  const agent = live?.plan ? PROVIDERS[live.plan.provider].name : 'The agent'
  const pending = live ? (live.parts.filter((p) => p.kind === 'approval' && p.state === 'pending') as Approval[]) : []
  const plan = live ? currentPlan(live.parts) : []
  const queued = thread?.queued
  const root = thread?.messages.length ? thread.workspace : (useApp.getState().settings?.workspace ?? null)
  const [branch, setBranch] = useState('')
  useEffect(() => {
    if (!root) return setBranch('')
    let alive = true
    void window.worky.fs.branch(root).then((b) => alive && setBranch(b === 'HEAD' ? '' : b))
    return () => {
      alive = false
    }
  }, [root, running])
  const now = useTick(running)
  const rows = [
    ...pending.map((p) => <ApprovalRow key={p.request.id} part={p} agent={agent} />),
    ...(plan.length > 1 ? [<PlanRow key="plan" items={plan} />] : []),
    ...(queued && thread
      ? [
          <QueuedRow
            key="queued"
            queued={queued}
            running={running}
            onEdit={() => {
              setQueued(thread.id, null)
              onEditQueued(queued)
            }}
            onRemove={() => setQueued(thread.id, null)}
          />
        ]
      : [])
  ]
  return (
    <div>
      {rows.length > 0 && <div className="divide-y divide-border/60 border-b border-border/60">{rows}</div>}
      <div className="flex h-9 items-center gap-0.5 px-1.5 text-[12.5px] text-muted-foreground">
        <WorkspaceMenu compact />
        {branch && (
          <span className="flex min-w-0 items-center gap-1.5 px-2" title={`Branch ${branch}`}>
            <GitBranch className="size-3.5 shrink-0" />
            <span className="truncate">{branch}</span>
          </span>
        )}
        <div className="flex-1" />
        {live && (
          <span className="flex shrink-0 items-center gap-1.5 px-2.5 tabular-nums">
            {pending.length ? 'Waiting for you' : `Working · ${formatDuration(Math.max(0, now - live.createdAt))}`}
          </span>
        )}
      </div>
    </div>
  )
}

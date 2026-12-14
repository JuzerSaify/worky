import { useState } from 'react'
import { Check, ChevronRight, Circle, Clock, ListTodo, Pencil, X } from '@/components/icons'
import { parsePlan, plainToolName, type PlanItem } from '@shared/steps'
import type { Attachment } from '@shared/types'
import { useThreads, type Part, type ToolCall } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Spinner } from '@/components/form'
import { cn } from '@/lib/utils'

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
export function currentPlan(parts: Part[]): PlanItem[] {
  const last = [...parts].reverse().find((p): p is { kind: 'tool'; tool: ToolCall } => p.kind === 'tool' && /^(Update plan|Read plan)$/.test(plainToolName(p.tool.name)))
  return last ? parsePlan(last.tool) : []
}

/**
 * Everything about the current run that needs you or tells you where it stands, attached to the
 * top of the message box: approvals and hand-offs, the agent's plan, a queued follow-up, and the
 * project the chat works in.
 */
export { PlanMark }

/**
 * What's worth knowing right above the message box while an agent works: its plan, and a
 * follow-up you queued. Nothing at all when there's neither.
 */
export function ComposerTray({ running, onEditQueued }: { running: boolean; onEditQueued: (q: { text: string; attachments: Attachment[] }) => void }) {
  const thread = useThreads((s) => (s.activeId ? s.threads[s.activeId] : undefined))
  const setQueued = useThreads((s) => s.setQueued)
  const last = thread?.messages.at(-1)
  const live = running && last?.role === 'assistant' && last.status === 'running' ? last : undefined
  const plan = live ? currentPlan(live.parts) : []
  const queued = thread?.queued
  const rows = [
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
  if (!rows.length) return null
  return <div className="tray-rows divide-y divide-border/60">{rows}</div>
}

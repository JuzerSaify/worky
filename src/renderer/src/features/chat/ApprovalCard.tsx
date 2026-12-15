import { Ban, Check, Clock, FilePen, Globe, ListTodo, Monitor, MousePointerClick, Plug, ShieldQuestion, SquareTerminal } from '@/components/icons'
import { useState } from 'react'
import type { ApprovalRequest } from '@shared/types'
import { Button } from '@/components/ui/button'
import type { ApprovalState } from '@/store/threads'
import { cn } from '@/lib/utils'

const KIND_ICON: Record<ApprovalRequest['kind'], React.ReactNode> = {
  command: <SquareTerminal />,
  edit: <FilePen />,
  web: <Globe />,
  mcp: <Plug />,
  browser: <MousePointerClick />,
  handoff: <Globe />,
  computer: <Monitor />,
  plan: <ListTodo />,
  other: <ShieldQuestion />
}

const RESOLVED: Record<Exclude<ApprovalState, 'pending'>, { label: string; icon: React.ReactNode; tone: string }> = {
  allowed: { label: 'Allowed', icon: <Check />, tone: 'text-success' },
  denied: { label: 'Denied', icon: <Ban />, tone: 'text-destructive' },
  expired: { label: 'No answer', icon: <Clock />, tone: 'text-muted-foreground' }
}

/** Inline permission prompt: a card while the agent waits, then one line saying how it went. */
export function ApprovalCard({ request, state, rule, agent }: { request: ApprovalRequest; state: ApprovalState; rule?: string; agent?: string }) {
  const firstLine = request.detail.split('\n')[0]

  const handoff = request.kind === 'handoff'
  if (request.kind === 'plan') return <PlanCard request={request} state={state} />
  if (state !== 'pending') {
    const r = handoff ? { ...RESOLVED[state], label: state === 'allowed' ? 'Done' : state === 'denied' ? 'Stopped' : RESOLVED[state].label } : RESOLVED[state]
    return (
      <div className="my-2 flex items-center gap-2 text-[13px] text-muted-foreground [&_svg]:size-3.5 [&_svg]:shrink-0">
        <span className={cn('flex items-center gap-1.5 font-medium', r.tone)}>
          {r.icon}
          {r.label}
        </span>
        <span className="shrink-0">·</span>
        <span className="min-w-0 truncate">{request.kind === 'command' ? <code className="font-mono text-[12px]">{firstLine}</code> : handoff ? request.detail : request.title}</span>
        {rule && <span className="shrink-0">· always allowed in this chat</span>}
      </div>
    )
  }

  return <PendingApproval request={request} agent={agent ?? 'The agent'} />
}

/**
 * Plan then run: the steps Worky means to take, and nothing happens until you say yes. Once
 * answered it folds to one line; the steps stay in the work log and the Overview.
 */
function PlanCard({ request, state }: { request: ApprovalRequest; state: ApprovalState }) {
  const [busy, setBusy] = useState(false)
  const steps = request.steps ?? []
  const answer = async (allow: boolean) => {
    setBusy(true)
    try {
      await window.worky.agent.approve(request.id, { allow })
    } finally {
      setBusy(false)
    }
  }
  if (state !== 'pending') {
    const label = state === 'allowed' ? 'Plan approved' : state === 'denied' ? 'Plan not approved' : 'No answer to the plan'
    const tone = state === 'allowed' ? 'text-success' : 'text-muted-foreground'
    return (
      <div className="my-2 flex items-center gap-2 text-[13px] text-muted-foreground [&_svg]:size-3.5 [&_svg]:shrink-0">
        <span className={cn('flex items-center gap-1.5 font-medium', tone)}>
          {state === 'allowed' ? <Check /> : state === 'denied' ? <Ban /> : <Clock />}
          {label}
        </span>
        <span className="shrink-0">·</span>
        <span className="min-w-0 truncate">{steps.length} steps</span>
      </div>
    )
  }
  return (
    <div className="rise-in w-full max-w-[560px] rounded-[20px] border bg-card p-4 shadow-xs" role="alertdialog" aria-label="Worky's plan, waiting for your OK">
      <div className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground [&_svg]:size-3.5">
        <ListTodo className="text-foreground/70" />
        Plan · nothing happens until you say so
      </div>
      <div className="mt-1.5 text-[15px] font-semibold">{request.title}</div>
      {request.detail && <div className="selectable mt-0.5 text-[13.5px] text-muted-foreground">{request.detail}</div>}
      <ol className="mt-3 space-y-1.5">
        {steps.map((s, i) => (
          <li key={i} className="flex gap-2.5 text-[13.5px] leading-snug">
            <span className="mt-px flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-[11px] font-medium text-muted-foreground tabular-nums">{i + 1}</span>
            <span className="selectable min-w-0">{s}</span>
          </li>
        ))}
      </ol>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button size="sm" className="h-9 rounded-full px-4" disabled={busy} onClick={() => void answer(true)} autoFocus>
          Run this plan
        </Button>
        <Button size="sm" variant="outline" className="h-9 rounded-full px-4" disabled={busy} onClick={() => void answer(false)}>
          Not now
        </Button>
        <span className="ml-auto text-[12px] text-muted-foreground">To change it, choose Not now and say what to change.</span>
      </div>
    </div>
  )
}

/**
 * The agent is paused until you answer: what it wants to do, and the buttons, right in the chat.
 * The yes is solid ink and comes first; "always" is offered when the agent can remember the rule.
 */
function PendingApproval({ request, agent }: { request: ApprovalRequest; agent: string }) {
  const [busy, setBusy] = useState(false)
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
    <div className="rise-in w-full max-w-[460px] rounded-[20px] border bg-card p-4 shadow-xs" role="alertdialog" aria-label={handoff ? `${agent} handed you the browser` : `${agent} needs your OK`}>
      <div className="flex items-center gap-1.5 text-[12.5px] text-muted-foreground [&_svg]:size-3.5">
        <span className="text-warning">{KIND_ICON[request.kind]}</span>
        {handoff ? 'Your turn in the browser' : 'Needs your OK'}
      </div>
      <div className="mt-1.5 text-[15px] font-semibold">{handoff ? `${agent} is waiting for you` : request.title}</div>
      {request.kind === 'command' ? (
        <code className="selectable mt-1 line-clamp-3 block font-mono text-[12.5px] break-all whitespace-pre-wrap text-muted-foreground">
          <span className="select-none">$ </span>
          {request.detail}
        </code>
      ) : (
        <div className="selectable mt-0.5 line-clamp-3 text-[13.5px] break-words text-muted-foreground">{request.detail}</div>
      )}
      {request.reason && <div className="mt-1 line-clamp-2 text-[12.5px] text-muted-foreground/80">{request.reason.replace(/[*`_]/g, '')}</div>}
      {handoff && <div className="mt-1 text-[12.5px] text-muted-foreground">Do it in the Browser tab, then press Continue.</div>}
      <div className="mt-3.5 flex flex-wrap items-center gap-2">
        <Button size="sm" className="h-9 rounded-full px-4" disabled={busy} onClick={() => void answer(true)}>
          {handoff ? 'Continue' : 'Allow'}
        </Button>
        {!handoff && request.rule && request.ruleLabel && (
          <Button size="sm" variant="outline" className="h-9 rounded-full px-4" disabled={busy} onClick={() => void answer(true, true)} title={request.rule}>
            {request.ruleLabel.replace(/`/g, '')}
          </Button>
        )}
        <Button size="sm" variant="outline" className="h-9 rounded-full px-4" disabled={busy} onClick={() => void answer(false)}>
          {handoff ? 'Stop the task' : 'Deny'}
        </Button>
      </div>
    </div>
  )
}

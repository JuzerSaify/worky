import { Ban, Check, Clock, FilePen, Globe, Monitor, MousePointerClick, Plug, ShieldQuestion, SquareTerminal } from '@/components/icons'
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

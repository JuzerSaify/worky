import { useState } from 'react'
import { Ban, Check, Clock, FilePen, Globe, MousePointerClick, Plug, ShieldQuestion, SquareTerminal } from '@/components/icons'
import type { ApprovalRequest } from '@shared/types'
import type { ApprovalState } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { Markdown } from '@/components/markdown'
import { cn } from '@/lib/utils'

const KIND_ICON: Record<ApprovalRequest['kind'], React.ReactNode> = {
  command: <SquareTerminal />,
  edit: <FilePen />,
  web: <Globe />,
  mcp: <Plug />,
  browser: <MousePointerClick />,
  handoff: <Globe />,
  other: <ShieldQuestion />
}

const RESOLVED: Record<Exclude<ApprovalState, 'pending'>, { label: string; icon: React.ReactNode; tone: string }> = {
  allowed: { label: 'Allowed', icon: <Check />, tone: 'text-success' },
  denied: { label: 'Denied', icon: <Ban />, tone: 'text-destructive' },
  expired: { label: 'No answer', icon: <Clock />, tone: 'text-muted-foreground' }
}

/** Inline permission prompt: the agent is paused until the user answers. */
export function ApprovalCard({ request, state, rule, agent }: { request: ApprovalRequest; state: ApprovalState; rule?: string; agent: string }) {
  const [busy, setBusy] = useState(false)
  const answer = async (allow: boolean, remember = false) => {
    setBusy(true)
    try {
      await window.worky.agent.approve(request.id, { allow, remember })
    } finally {
      setBusy(false)
    }
  }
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

  if (handoff) {
    return (
      <div className="rise-in my-3 overflow-hidden rounded-2xl border bg-card shadow-xs" role="alertdialog" aria-label={`${agent} handed you the browser`}>
        <div className="flex items-start gap-3 px-4 pt-3.5">
          <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-foreground text-background [&_svg]:size-4">
            <Globe />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-[14px] font-medium">{request.title}</div>
            <div className="mt-0.5 text-[13.5px] text-foreground/85">{request.detail}</div>
            <div className="mt-1 text-[12.5px] text-muted-foreground">Do it in the Browser tab on the right. {agent} carries on when you press Continue.</div>
          </div>
        </div>
        <div className="mt-3 flex items-center gap-2 border-t bg-muted/30 px-4 py-2.5">
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void answer(false)}>
            Stop the task
          </Button>
          <div className="flex-1" />
          <Button size="sm" disabled={busy} onClick={() => void answer(true)}>
            Continue
          </Button>
        </div>
      </div>
    )
  }

  return (
    <div className="rise-in my-3 overflow-hidden rounded-2xl border border-warning/40 bg-card shadow-xs" role="alertdialog" aria-label={`${agent} needs your approval`}>
      <div className="flex items-start gap-3 px-4 pt-3.5">
        <span className="mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-lg bg-warning/12 text-warning [&_svg]:size-4">{KIND_ICON[request.kind]}</span>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium">{request.title}</div>
          <div className="text-[13px] text-muted-foreground">{agent} is waiting for your OK</div>
        </div>
      </div>
      <div className="px-4 pt-3">
        {request.kind === 'command' ? (
          <pre className="selectable scroll-thin max-h-40 overflow-auto rounded-lg bg-muted px-3 py-2 font-mono text-[12.5px] leading-relaxed whitespace-pre-wrap">
            <span className="text-muted-foreground select-none">$ </span>
            {request.detail}
          </pre>
        ) : (
          <pre className="selectable scroll-thin max-h-40 overflow-auto rounded-lg bg-muted px-3 py-2 font-mono text-[12.5px] leading-relaxed break-all whitespace-pre-wrap">
            {request.detail}
          </pre>
        )}
        {request.reason && (
          <div className="mt-2 text-[13px] text-muted-foreground [&_p]:my-0">
            <Markdown text={request.reason} />
          </div>
        )}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 border-t bg-muted/30 px-4 py-2.5">
        <Button size="sm" variant="ghost" disabled={busy} onClick={() => void answer(false)}>
          Deny
        </Button>
        <div className="flex-1" />
        {request.rule && request.ruleLabel && (
          <Button size="sm" variant="outline" disabled={busy} onClick={() => void answer(true, true)} title={request.rule}>
            {request.ruleLabel.replace(/`/g, '')}
          </Button>
        )}
        <Button size="sm" disabled={busy} onClick={() => void answer(true)}>
          Allow
        </Button>
      </div>
    </div>
  )
}

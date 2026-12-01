import { Ban, Check, Clock, FilePen, Globe, MousePointerClick, Plug, ShieldQuestion, SquareTerminal } from '@/components/icons'
import type { ApprovalRequest } from '@shared/types'
import type { ApprovalState } from '@/store/threads'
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
export function ApprovalCard({ request, state, rule }: { request: ApprovalRequest; state: ApprovalState; rule?: string; agent?: string }) {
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

  // Pending: the question and its buttons sit above the message box; the chat keeps its place.
  return (
    <div className="my-2 flex items-center gap-2 text-[13px] text-muted-foreground [&_svg]:size-3.5 [&_svg]:shrink-0">
      <span className="flex items-center gap-1.5 font-medium text-foreground/85">
        <span className="text-warning">{KIND_ICON[request.kind]}</span>
        {handoff ? 'Your turn in the browser' : 'Waiting for your OK'}
      </span>
      <span className="shrink-0">·</span>
      <span className="min-w-0 truncate">{request.kind === 'command' ? <code className="font-mono text-[12px]">{firstLine}</code> : handoff ? request.detail : request.title}</span>
      <span className="shrink-0">· answer below</span>
    </div>
  )
}

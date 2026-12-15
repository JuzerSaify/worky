import { Ban, Check, ChevronRight, Clock, FilePen, Globe, ListTodo, Monitor, MousePointerClick, Plug, ShieldQuestion, SquareTerminal } from '@/components/icons'
import { useMemo, useRef, useState } from 'react'
import { DiffLines, parseDiff } from '@/components/DiffLines'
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
export function ApprovalCard({ request, state, rule, note, agent }: { request: ApprovalRequest; state: ApprovalState; rule?: string; note?: string; agent?: string }) {
  const firstLine = request.detail.split('\n')[0]

  const handoff = request.kind === 'handoff'
  if (request.kind === 'plan') return <PlanCard request={request} state={state} />
  if (request.kind === 'edit' && typeof request.diff === 'string') return <ReviewCard request={request} state={state} rule={rule} note={note} />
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

/** "+3 −1", the size of a change at a glance. */
function Counts({ add, del }: { add: number; del: number }) {
  return (
    <span className="shrink-0 font-mono text-[11.5px] tabular-nums">
      {add > 0 && <span className="text-success">+{add}</span>}
      {add > 0 && del > 0 && ' '}
      {del > 0 && <span className="text-destructive">−{del}</span>}
      {add === 0 && del === 0 && <span className="text-muted-foreground">no line changes</span>}
    </span>
  )
}

/**
 * Review before apply: the change Worky wants to make to a file, as a before/after diff, and
 * nothing is written until you choose. Skip can carry a note saying what to do instead, which
 * the agent reads. Once answered it folds to one line that can open the diff again.
 */
function ReviewCard({ request, state, rule, note }: { request: ApprovalRequest; state: ApprovalState; rule?: string; note?: string }) {
  const [busy, setBusy] = useState(false)
  const [noting, setNoting] = useState(false)
  const [text, setText] = useState('')
  const [open, setOpen] = useState(false)
  const input = useRef<HTMLTextAreaElement>(null)
  const lines = useMemo(() => parseDiff(request.diff ?? ''), [request.diff])
  const name = request.detail.split(/[\\/]/).pop() || request.detail
  const add = request.additions ?? 0
  const del = request.deletions ?? 0

  const answer = async (allow: boolean, remember = false, withNote?: string) => {
    setBusy(true)
    try {
      await window.worky.agent.approve(request.id, { allow, remember, ...(withNote ? { note: withNote } : {}) })
    } finally {
      setBusy(false)
    }
  }

  if (state !== 'pending') {
    const label = state === 'allowed' ? 'Applied' : state === 'denied' ? 'Skipped' : 'No answer'
    const tone = state === 'allowed' ? 'text-success' : state === 'denied' ? 'text-destructive' : 'text-muted-foreground'
    return (
      <div className="my-1.5 w-full max-w-[640px]">
        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          className="flex w-full min-w-0 items-center gap-2 rounded-md text-left text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40 [&_svg]:size-3.5 [&_svg]:shrink-0"
        >
          <span className={cn('flex items-center gap-1.5 font-medium', tone)}>
            {state === 'allowed' ? <Check /> : state === 'denied' ? <Ban /> : <Clock />}
            {label}
          </span>
          <span className="shrink-0">·</span>
          <span className="min-w-0 truncate">{request.title}</span>
          <Counts add={add} del={del} />
          {rule && <span className="shrink-0">· applying all changes in this chat</span>}
          <ChevronRight className={cn('ml-auto transition-transform duration-150', open && 'rotate-90')} />
        </button>
        {note && <div className="mt-1 pl-5 text-[12.5px] text-muted-foreground">You said: “{note}”</div>}
        {open && (
          <div className="scroll-thin mt-1.5 max-h-[280px] overflow-auto rounded-xl border bg-card py-1">
            <DiffLines lines={lines} compact />
          </div>
        )}
      </div>
    )
  }

  const skipWithNote = () => {
    const t = text.trim()
    if (t) void answer(false, false, t)
  }

  return (
    <div className="rise-in w-full max-w-[640px] overflow-hidden rounded-[20px] border bg-card shadow-xs" role="alertdialog" aria-label={`Review the change to ${name}`}>
      <div className="flex items-center gap-2 px-4 pt-3.5 pb-2.5">
        <FilePen className="size-4 shrink-0 text-foreground/70" />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-[14.5px] font-semibold">{request.title}</span>
            {request.newFile && <span className="shrink-0 rounded-full bg-success/12 px-2 py-px text-[11px] font-medium text-success">New file</span>}
          </div>
          <div className="truncate text-[12px] text-muted-foreground" title={request.detail}>
            {request.detail}
          </div>
        </div>
        <Counts add={add} del={del} />
      </div>
      <div className="scroll-thin max-h-[340px] overflow-auto border-y bg-background/60 py-1">
        {lines.length ? <DiffLines lines={lines} compact /> : <div className="px-4 py-3 text-[12.5px] text-muted-foreground">An empty file.</div>}
        {request.truncated && <div className="px-4 py-1.5 text-[11.5px] text-muted-foreground">A long change: the rest isn’t shown here.</div>}
      </div>
      {request.reason && <div className="line-clamp-2 px-4 pt-2.5 text-[12.5px] text-muted-foreground">{request.reason.replace(/[*`_]/g, '')}</div>}
      {noting ? (
        <div className="px-3 pt-3 pb-3">
          <textarea
            ref={input}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                skipWithNote()
              } else if (e.key === 'Escape') setNoting(false)
            }}
            rows={2}
            maxLength={2000}
            autoFocus
            placeholder="What should Worky do instead?"
            aria-label="What should Worky do instead?"
            className="w-full resize-none rounded-xl border bg-background px-3 py-2 text-[13.5px] outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
          />
          <div className="mt-2 flex items-center gap-2">
            <Button size="sm" className="h-9 rounded-full px-4" disabled={busy || !text.trim()} onClick={skipWithNote}>
              Skip and tell Worky
            </Button>
            <Button size="sm" variant="ghost" className="h-9 rounded-full px-3" disabled={busy} onClick={() => setNoting(false)}>
              Back
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 px-3 pt-3 pb-3">
          <Button size="sm" className="h-9 rounded-full px-4" disabled={busy} onClick={() => void answer(true)} autoFocus>
            Apply
          </Button>
          {request.rule && request.ruleLabel && (
            <Button size="sm" variant="outline" className="h-9 rounded-full px-4" disabled={busy} onClick={() => void answer(true, true)}>
              {request.ruleLabel}
            </Button>
          )}
          <Button size="sm" variant="outline" className="h-9 rounded-full px-4" disabled={busy} onClick={() => void answer(false)}>
            Skip
          </Button>
          <button
            type="button"
            className="ml-auto rounded-md px-1.5 py-1 text-[12.5px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
            disabled={busy}
            onClick={() => setNoting(true)}
          >
            Skip and say why…
          </button>
        </div>
      )}
    </div>
  )
}

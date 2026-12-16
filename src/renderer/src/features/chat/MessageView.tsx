import { memo, useEffect, useState } from 'react'
import { Ban, Brain, Check, CircleAlert, Copy, ExternalLink, FileText, Info, Pencil, Rocket, RotateCw, TriangleAlert, Workflow } from '@/components/icons'
import { describeFailure, type FailureCode } from '@shared/failures'
import { EFFORT_META, formatCost } from '@shared/models'
import { useThreads, type Message, type Part } from '@/store/threads'
import { Markdown } from '@/components/markdown'
import { ModelIcon, modelName } from '@/components/model-icon'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useApp } from '@/store/app'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { copyText, cn, formatDuration, formatTokens } from '@/lib/utils'
import { retryLast, sendPrompt } from '@/lib/run'
import { saveAsWorkflow } from '@/lib/chat'
import { SEP, WorkGroup } from './WorkGroup'
import { ChangesBar } from './ChangesBar'
import { ApprovalCard } from './ApprovalCard'
import { ArtifactChip } from '../artifacts/ArtifactChip'

export const UserMessage = memo(function UserMessage({ message, threadId, canEdit }: { message: Message; threadId: string; canEdit: boolean }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(message.text)
  const [copied, setCopied] = useState(false)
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
      {editing ? (
        <div className="w-full max-w-[80%] rounded-3xl bg-bubble p-3">
          <textarea
            autoFocus
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setEditing(false)
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                resend()
              }
            }}
            rows={Math.min(10, Math.max(2, draft.split('\n').length))}
            className="block w-full resize-none bg-transparent px-2 py-1 text-[15px] leading-relaxed outline-none"
            aria-label="Edit message"
          />
          <div className="mt-2 flex items-center justify-end gap-2">
            <span className="mr-auto pl-2 text-[12px] text-muted-foreground">Sending reruns the chat from here.</span>
            <Button size="sm" variant="ghost" className="rounded-full" onClick={() => (setDraft(message.text), setEditing(false))}>
              Cancel
            </Button>
            <Button size="sm" className="rounded-full" disabled={!draft.trim()} onClick={resend}>
              Send
            </Button>
          </div>
        </div>
      ) : (
        <div className="group/msg flex max-w-[80%] items-center gap-1">
          <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover/msg:opacity-100 focus-within:opacity-100">
            <IconAction
              label={copied ? 'Copied' : 'Copy'}
              onClick={() => {
                void copyText(message.text)
                setCopied(true)
                setTimeout(() => setCopied(false), 1200)
              }}
            >
              {copied ? <Check /> : <Copy />}
            </IconAction>
            {canEdit && (
              <IconAction label="Edit" onClick={() => (setDraft(message.text), setEditing(true))}>
                <Pencil />
              </IconAction>
            )}
          </div>
          <div className="selectable min-w-0 rounded-[22px] bg-bubble px-4 py-2.5 text-[15px] leading-relaxed whitespace-pre-wrap text-foreground">{message.text}</div>
        </div>
      )}
    </div>
  )

  function resend() {
    const text = draft.trim()
    if (!text) return
    setEditing(false)
    const cut = useThreads.getState().truncateFrom(threadId, message.id)
    void sendPrompt(text, cut?.attachments ?? message.attachments)
  }
})

const PUBLISH = /^(Publish artifact|(worky\.)?worky_artifact)$/

type Block =
  | { kind: 'text'; text: string }
  | { kind: 'work'; parts: Part[] }
  | { kind: 'notice'; level: 'info' | 'warn'; text: string }
  | { kind: 'steer'; text: string }
  | Extract<Part, { kind: 'approval' }>
  | { kind: 'artifacts'; items: Array<{ id: string; version: number }> }

function toBlocks(parts: Part[]): Block[] {
  const out: Block[] = []
  for (const p of parts) {
    if (p.kind === 'text') out.push({ kind: 'text', text: p.text })
    else if (p.kind === 'notice') out.push({ kind: 'notice', level: p.level, text: p.text })
    else if (p.kind === 'steer') out.push({ kind: 'steer', text: p.text })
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
    else if (p.kind === 'tool' && p.tool.id.startsWith('plan-')) {
      // The proposed plan: its card says it all (the to-do tray still reads this step).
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

/** Ask again: the same way, or thinking harder this time. */
function RegenerateMenu({ threadId }: { threadId: string }) {
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-xs" className="size-7 text-muted-foreground data-[state=open]:bg-accent" aria-label="Regenerate">
              <RotateCw />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent>Regenerate</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="start" side="top" className="w-64 rounded-xl p-1.5">
        <DropdownMenuItem className="gap-2.5 rounded-lg" onSelect={() => retryLast(threadId)}>
          <RotateCw /> Try again
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="gap-2.5 rounded-lg" onSelect={() => retryLast(threadId, { effort: 'high' })}>
          <Brain /> Again at High effort
        </DropdownMenuItem>
        <DropdownMenuItem className="gap-2.5 rounded-lg" onSelect={() => retryLast(threadId, { effort: 'max' })}>
          <Rocket /> Again at Max effort
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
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
  const showUsage = useApp((s) => s.settings?.prefs?.showUsage !== false)
  const running = message.status === 'running'
  const plan = message.plan
  const blocks = toBlocks(message.parts)
  const [copied, setCopied] = useState(false)
  const workspace = useThreads((s) => s.threads[threadId]?.workspace ?? null)
  const isBotThread = useThreads((s) => Boolean(s.threads[threadId]?.botId))
  const isPrivate = useThreads((s) => Boolean(s.threads[threadId]?.private))

  const waitingForWords = running && blocks.every((b) => b.kind !== 'text')
  const agentName = plan ? modelName(plan.provider, plan.modelLabel, plan.model) : null
  return (
    <div className="group/msg flex flex-col items-start gap-1.5">
      {blocks.map((b, i) =>
        b.kind === 'text' ? (
          <div key={i} className="rise-in w-full min-w-0 py-0.5">
            <Markdown text={b.text} className="bubble-md answer-md" />
          </div>
        ) : b.kind === 'work' ? (
          <WorkGroup
            key={i}
            parts={b.parts}
            running={running && i === blocks.length - 1}
            finished={running || message.status === 'success' || i < blocks.length - 1}
            root={workspace}
          />
        ) : b.kind === 'artifacts' ? (
          <div key={i} className={cn('rise-in my-1 grid w-full gap-2', b.items.length > 1 ? 'sm:grid-cols-2' : 'max-w-md')}>
            {b.items.map((a) => (
              <ArtifactChip key={a.id} threadId={threadId} id={a.id} version={a.version} />
            ))}
          </div>
        ) : b.kind === 'steer' ? (
          // What you added mid-task sits where the agent took it in, in your colour, on your side.
          <div key={i} className="rise-in my-1 flex w-full justify-end">
            <div className="max-w-[80%]">
              <div className="mb-1 text-right text-[11.5px] text-muted-foreground">Added while working</div>
              <div className="selectable rounded-[18px] bg-bubble px-3.5 py-2 text-[14px] leading-relaxed whitespace-pre-wrap text-foreground">{b.text}</div>
            </div>
          </div>
        ) : b.kind === 'approval' ? (
          <ApprovalCard key={b.request.id} request={b.request} state={b.state} rule={b.rule} note={b.note} agent={agentName ?? 'The agent'} />
        ) : (
          <div key={i} className={cn('rise-in my-1 flex items-start gap-2 px-1 text-[13px]', b.level === 'warn' ? 'text-warning' : 'text-muted-foreground')}>
            {b.level === 'warn' ? <TriangleAlert className="mt-0.5 size-3.5 shrink-0" /> : <Info className="mt-0.5 size-3.5 shrink-0" />}
            {b.text}
          </div>
        )
      )}

      {/* Before the first words: the agent is "typing", or Worky is still picking one. */}
      {waitingForWords && blocks.length === 0 && (
        <div className="rise-in flex items-center gap-2.5">
          <div className="typing flex h-8 items-center gap-1 text-muted-foreground" aria-hidden>
            <span />
            <span />
            <span />
          </div>
          <span className="text-[12.5px] text-muted-foreground">{agentName ? `${agentName} is thinking` : 'Getting started…'}</span>
        </div>
      )}

      {message.error && <FailureCard threadId={threadId} message={message.error} code={message.errorCode} />}

      {!running && message.runId && message.changes && message.changes.length > 0 && (
        <div className="w-full max-w-[88%]">
          <ChangesBar runId={message.runId} files={message.changes} undone={message.undone} />
        </div>
      )}

      {message.status === 'canceled' && (
        <div className="flex items-center gap-1.5 px-1 text-[13px] text-muted-foreground">
          <Ban className="size-3.5" /> Stopped
        </div>
      )}

      {/* Who answered, and what you can do with it. Hover the name for how Worky approached the task. */}
      {plan && (!running || blocks.some((b) => b.kind === 'text')) && (
        <div
          className={cn(
            'flex items-center gap-0.5 pl-1 text-[12px] text-muted-foreground',
            running || isLast ? 'opacity-100' : 'opacity-0 transition-opacity group-hover/msg:opacity-100'
          )}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <span className="mr-1 flex cursor-default items-center gap-1.5">
                <ModelIcon provider={plan.provider} model={plan.model} label={plan.modelLabel} size={13} />
                <span>{agentName}</span>
                {running ? (
                  <span className="-ml-1.5 tabular-nums">
                    {SEP}
                    <Elapsed since={message.createdAt} />
                  </span>
                ) : (
                  <span className={cn('-ml-1.5 tabular-nums', !showUsage && 'hidden')} title={usageDetail(message.usage)}>
                    {message.durationMs != null && `${SEP}${formatDuration(message.durationMs)}`}
                    {message.usage?.outputTokens ? `${SEP}${formatTokens((message.usage.inputTokens ?? 0) + message.usage.outputTokens)} tokens` : ''}
                    {message.usage?.costUsd ? `${SEP}${formatCost(message.usage.costUsd)}` : ''}
                  </span>
                )}
              </span>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start" className="max-w-sm leading-relaxed">
              {plan.reason || `${EFFORT_META[plan.effort]?.label ?? 'Medium'} effort`}
            </TooltipContent>
          </Tooltip>
          {!running && message.text && (
            <>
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
              {isLast && <RegenerateMenu threadId={threadId} />}
              {message.status === 'success' && !isBotThread && !isPrivate && message.parts.some((p) => p.kind === 'tool') && (
                <IconAction label="Save as workflow: run it again any time, or on a schedule" onClick={() => saveAsWorkflow(threadId, message.id)}>
                  <Workflow />
                </IconAction>
              )}
            </>
          )}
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

/** A failed run: what went wrong in plain words, the next step, and the raw details folded away. */
function FailureCard({ threadId, message, code }: { threadId: string; message: string; code?: FailureCode }) {
  const openSettings = useApp((s) => s.openSettings)
  const openReport = useApp((s) => s.openReport)
  const f = describeFailure(code, message)
  // Problems with the person's own key, credit, budget or connection aren't Worky bugs.
  const reportable = !code || code === 'server' || code === 'bad_request' || code === 'unknown'
  const [open, setOpen] = useState(false)
  return (
    <div className="rise-in w-full max-w-[88%] rounded-[20px] border border-destructive/20 bg-destructive/[0.04] p-4">
      <div className="flex items-start gap-2.5">
        <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-medium">{f.title}</div>
          <p className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{f.hint}</p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2 pl-6.5">
        {f.actions.map((a, i) =>
          a === 'retry' ? (
            <Button key={a} size="sm" variant={i === 0 ? 'default' : 'outline'} className="rounded-full" onClick={() => retryLast(threadId)}>
              <RotateCw /> Try again
            </Button>
          ) : a === 'settings' ? (
            <Button key={a} size="sm" variant={i === 0 ? 'default' : 'outline'} className="rounded-full" onClick={() => openSettings('agent')}>
              Open agent settings
            </Button>
          ) : a === 'budget' ? (
            <Button key={a} size="sm" variant={i === 0 ? 'default' : 'outline'} className="rounded-full" onClick={() => openSettings('usage')}>
              Change the budget
            </Button>
          ) : (
            <Button key={a} size="sm" variant={i === 0 ? 'default' : 'outline'} className="rounded-full" onClick={() => void window.worky.shell.openExternal('https://platform.deepseek.com/top_up')}>
              Top up DeepSeek <ExternalLink />
            </Button>
          )
        )}
        <div className="ml-auto flex items-center gap-3">
          {reportable && (
            <button
              onClick={() => openReport({ title: `Reply failed: ${f.title}`, what: `A reply failed with this message:\n\n> ${message.slice(0, 1500).replace(/\n/g, '\n> ')}\n\nWhat I was doing: ` })}
              className="text-[12px] text-muted-foreground hover:text-foreground"
            >
              Report this
            </button>
          )}
          <button onClick={() => setOpen((o) => !o)} className="text-[12px] text-muted-foreground hover:text-foreground">
            {open ? 'Hide details' : 'Details'}
          </button>
        </div>
      </div>
      {open && (
        <pre className="selectable scroll-thin mt-3 max-h-44 overflow-auto rounded-xl bg-background/60 p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground">{message}</pre>
      )}
    </div>
  )
}

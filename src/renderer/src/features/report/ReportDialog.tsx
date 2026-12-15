import { useEffect, useMemo, useState } from 'react'
import { diagnosticsText, issueUrl, type CrashRecord, type DiagnosticsSnapshot } from '@shared/diagnostics'
import { useApp } from '@/store/app'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Bug, Check, ChevronRight, Copy, ExternalLink, TriangleAlert } from '@/components/icons'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { copyText, cn } from '@/lib/utils'

const KIND: Record<CrashRecord['kind'], string> = {
  main: 'Worky ran into an error it didn’t expect.',
  window: 'Worky’s window stopped working and was reloaded.',
  process: 'A part of Worky that works in the background stopped.'
}

function crashTitle(c: CrashRecord): string {
  const first = c.message.split(/[\n.]/)[0]?.trim() || 'Crash'
  return `Crash: ${first.slice(0, 90)}`
}

/** The whole report as Markdown, for copying (or pasting into an email). */
function reportText(title: string, what: string, diag: string): string {
  return [`# ${title || 'Problem report'}`, '', '## What happened', '', what.trim() || '(not described)', ...(diag ? ['', '## Diagnostics', '', diag] : [])].join('\n')
}

/**
 * Report a problem: the person says what happened, sees exactly what Worky would include (with
 * their name, home folder, keys and emails taken out), then opens it on GitHub or copies it.
 * Nothing is sent from Worky itself. After a crash it opens on its own, if they allow that.
 */
export function ReportDialog() {
  const start = useApp((s) => s.report)
  const close = useApp((s) => s.closeReport)
  const settings = useApp((s) => s.settings)
  const update = useApp((s) => s.update)
  const toast = useApp((s) => s.toast)
  const open = start !== null
  const crashes = start?.crashes ?? []
  const crashMode = crashes.length > 0

  const [title, setTitle] = useState('')
  const [what, setWhat] = useState('')
  const [include, setInclude] = useState(true)
  const [snap, setSnap] = useState<DiagnosticsSnapshot | null>(null)
  const [copied, setCopied] = useState(false)

  // Each time it opens: start from what it was opened with (with anything private taken out).
  useEffect(() => {
    if (!start) return
    let live = true
    setCopied(false)
    setInclude(true)
    setTitle(start.title ?? (crashes[0] ? crashTitle(crashes[0]) : ''))
    setWhat('')
    if (start.what) void window.worky.diagnostics.redact(start.what).then((w) => live && setWhat(w))
    void window.worky.diagnostics.snapshot().then((d) => live && setSnap(d))
    return () => {
      live = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [start])

  const diag = useMemo(() => (include && snap ? diagnosticsText(snap) : ''), [include, snap])
  const ready = title.trim().length > 0 && (what.trim().length > 0 || crashMode)

  const done = () => {
    if (crashMode) void window.worky.diagnostics.seen()
    close()
  }

  const openOnGitHub = () => {
    if (!snap) return
    const body = what.trim() || (crashMode ? KIND[crashes[0].kind] : '')
    void window.worky.shell.openExternal(issueUrl({ title: title.trim(), what: body, version: snap.version, os: snap.os, extra: diag }))
    toast({ title: 'Opened on GitHub', description: 'Check it over there, then press Create.', tone: 'success' })
    done()
  }

  const copy = async () => {
    if (await copyText(reportText(title.trim(), what, diag))) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(o) => !o && done()}>
      <DialogContent onOpenAutoFocus={(e) => crashMode && e.preventDefault()} className="gap-0 rounded-2xl p-0 sm:max-w-[560px]">
        <div className="flex min-w-0 items-start gap-3 px-6 pt-6 pb-4">
          <div className={cn('grid size-9 shrink-0 place-items-center rounded-[10px]', crashMode ? 'bg-amber-500/12 text-amber-600 dark:text-amber-400' : 'bg-accent text-foreground')}>
            {crashMode ? <TriangleAlert className="size-[18px]" /> : <Bug className="size-[18px]" />}
          </div>
          <div className="min-w-0">
            <DialogTitle className="text-[18px] font-medium tracking-[-0.01em]">{crashMode ? 'Worky hit a problem' : 'Report a problem'}</DialogTitle>
            <DialogDescription className="mt-0.5 text-[13px] leading-snug">
              {crashMode
                ? `${KIND[crashes[0].kind]} A short report helps get it fixed.`
                : 'Tell us what went wrong. You’ll see everything that’s included before it goes anywhere.'}
            </DialogDescription>
          </div>
        </div>

        <div className="min-w-0 space-y-3 px-6">
          {crashMode && (
            <div className="min-w-0 rounded-xl border bg-muted/30 px-3 py-2.5 text-[12.5px] text-muted-foreground">
              {crashes.slice(-2).map((c) => (
                <div key={c.id} className="truncate">
                  <span className="text-foreground/80">{new Date(c.at).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' })}</span> · {c.message}
                </div>
              ))}
            </div>
          )}
          <label className="block">
            <span className="mb-1.5 block text-[12.5px] font-medium text-muted-foreground">Title</span>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Replies stop halfway through a long task" className="h-9 rounded-lg text-[13.5px]" maxLength={140} />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-[12.5px] font-medium text-muted-foreground">What happened{crashMode ? ' (optional)' : ''}</span>
            <textarea
              value={what}
              onChange={(e) => setWhat(e.target.value)}
              rows={4}
              autoFocus={!crashMode}
              placeholder={crashMode ? 'What were you doing when it happened?' : 'What you did, what you expected, and what happened instead.'}
              className="scroll-thin max-h-48 min-h-[92px] w-full resize-none rounded-lg border border-input bg-transparent px-3 py-2 text-[13.5px] leading-relaxed outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
            />
          </label>

          <div className="rounded-xl border">
            <div className="flex items-center justify-between gap-3 px-3 py-2.5">
              <div className="min-w-0">
                <div className="text-[13px] font-medium">Include diagnostics</div>
                <div className="text-[12px] text-muted-foreground">Version, system, a few settings and recent errors. No chats, files or keys.</div>
              </div>
              <Switch checked={include} onCheckedChange={setInclude} aria-label="Include diagnostics" />
            </div>
            {include && (
              <Collapsible>
                <CollapsibleTrigger className="group flex w-full items-center gap-1 border-t px-3 py-2 text-left text-[12.5px] text-muted-foreground hover:text-foreground">
                  <ChevronRight className="size-3.5 transition-transform group-data-[state=open]:rotate-90" />
                  See exactly what’s included
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <pre className="scroll-thin mx-3 mb-3 max-h-48 overflow-auto rounded-lg bg-muted/50 p-2.5 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
                    {snap ? diag : 'Loading…'}
                  </pre>
                </CollapsibleContent>
              </Collapsible>
            )}
          </div>
        </div>

        <div className="mt-5 flex min-w-0 items-center justify-between gap-2 border-t bg-muted/30 px-6 py-3">
          {crashMode ? (
            <Button
              variant="ghost"
              size="sm"
              className="text-muted-foreground"
              onClick={() => {
                if (settings) void update({ prefs: { ...settings.prefs, crashPrompt: false } })
                toast({ title: 'Won’t ask again', description: 'You can still report problems from Settings → About.' })
                done()
              }}
            >
              Don’t ask again
            </Button>
          ) : (
            <span className="text-[12px] text-muted-foreground">Opens in your browser. Nothing is sent from Worky.</span>
          )}
          <div className="flex shrink-0 gap-2">
            {crashMode && (
              <Button variant="ghost" size="sm" onClick={done}>
                Not now
              </Button>
            )}
            <Button variant="outline" size="sm" disabled={!snap} onClick={() => void copy()}>
              {copied ? <Check /> : <Copy />}
              {copied ? 'Copied' : 'Copy'}
            </Button>
            <Button size="sm" disabled={!ready || !snap} onClick={openOnGitHub}>
              Open on GitHub <ExternalLink />
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

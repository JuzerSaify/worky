import { useEffect, useState } from 'react'
import { formatBytes, progressText } from '@shared/update'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Markdown } from '@/components/markdown'
import { Logo } from '@/components/brand'
import { cn } from '@/lib/utils'

/** The notes, or a quiet placeholder while they load (or when there are none). */
function Notes({ notes, loading }: { notes?: string; loading: boolean }) {
  if (notes) {
    return (
      <div className="scroll-thin max-h-[46vh] overflow-y-auto px-6 pb-2 text-[13.5px] leading-relaxed [&_h2]:mt-4 [&_h2]:text-[14px] [&_h3]:mt-3 [&_h3]:text-[13.5px] [&_li]:my-1">
        <Markdown text={notes} />
      </div>
    )
  }
  return (
    <div className="px-6 pb-2">
      {loading ? (
        <div className="space-y-2.5 py-1" aria-label="Loading release notes">
          {[92, 78, 85, 60].map((w) => (
            <div key={w} className="h-3 animate-pulse rounded bg-muted" style={{ width: `${w}%` }} />
          ))}
        </div>
      ) : (
        <p className="text-[13.5px] text-muted-foreground">Release notes aren’t available offline. They’re on GitHub.</p>
      )}
    </div>
  )
}

/**
 * A normal update: what's new before installing (with download progress and the restart choice),
 * and once after the restart, what changed. Small updates never open this.
 */
export function UpdateDialog() {
  const which = useApp((s) => s.updateDialog)
  const setWhich = useApp((s) => s.setUpdateDialog)
  const u = useApp((s) => s.updateInfo)
  const settings = useApp((s) => s.settings)
  const [current, setCurrent] = useState<string>()
  const [ownNotes, setOwnNotes] = useState<{ version: string; notes?: string; done: boolean }>()
  useEffect(() => {
    void window.worky.app.info().then((i) => setCurrent(i.version))
  }, [])
  // "What's new" for the version that's running, when it wasn't just installed by an update.
  const whatsNewVersion = which === 'whatsnew' ? (u.justUpdated?.to ?? current) : undefined
  useEffect(() => {
    if (!whatsNewVersion || u.justUpdated?.notes) return
    let live = true
    setOwnNotes({ version: whatsNewVersion, done: false })
    void window.worky.updater.notes(whatsNewVersion).then((notes) => live && setOwnNotes({ version: whatsNewVersion, notes, done: true }))
    return () => {
      live = false
    }
  }, [whatsNewVersion, u.justUpdated?.notes])

  const running = useThreads((s) => Object.values(s.threads).filter((t) => t.messages.at(-1)?.status === 'running').length)
  const close = () => setWhich(null)
  const open = which !== null && (which === 'whatsnew' || ['available', 'downloading', 'ready'].includes(u.status))

  if (which === 'whatsnew') {
    const notes = u.justUpdated?.notes ?? (ownNotes?.version === whatsNewVersion ? ownNotes?.notes : undefined)
    return (
      <Dialog open={open} onOpenChange={(o) => !o && close()}>
        <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} className="max-w-[540px] gap-0 rounded-2xl p-0">
          <div className="flex items-center gap-3 px-6 pt-6 pb-4">
            <Logo size={36} className="rounded-[9px]" />
            <div>
              <DialogTitle className="text-[18px] font-medium tracking-[-0.01em]">What’s new in Worky {whatsNewVersion}</DialogTitle>
              <DialogDescription className="mt-0.5 text-[13px]">
                {u.justUpdated ? `Updated from ${u.justUpdated.from}. Your chats and settings are as you left them.` : 'Release notes for this version.'}
              </DialogDescription>
            </div>
          </div>
          <Notes notes={notes} loading={!notes && !(ownNotes?.done ?? false)} />
          <div className="mt-4 flex items-center justify-between gap-2 border-t bg-muted/30 px-6 py-3">
            <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => void window.worky.shell.openExternal('https://github.com/JuzerSaify/worky/releases')}>
              All releases
            </Button>
            <Button size="sm" onClick={close}>
              Got it
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    )
  }

  const busy = u.status === 'downloading'
  const ready = u.status === 'ready'
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} className="max-w-[540px] gap-0 rounded-2xl p-0">
        <div className="flex items-center gap-3 px-6 pt-6 pb-4">
          <Logo size={36} className="rounded-[9px]" />
          <div className="min-w-0">
            <DialogTitle className="text-[18px] font-medium tracking-[-0.01em]">Worky {u.version}</DialogTitle>
            <DialogDescription className="mt-0.5 text-[13px]">
              {current ? `You have ${current}` : ''}
              {u.total ? ` · ${formatBytes(u.total)} download` : ''}
              {ready ? ' · Downloaded' : ''}
            </DialogDescription>
          </div>
        </div>
        <Notes notes={u.notes} loading={!u.notes} />
        {busy && (
          <div className="px-6 pt-3">
            <div className="h-1.5 overflow-hidden rounded-full bg-accent" role="progressbar" aria-valuenow={u.percent ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label="Download progress">
              <div className="h-full rounded-full bg-foreground transition-[width] duration-500" style={{ width: `${Math.max(u.percent ?? 0, 2)}%` }} />
            </div>
            <div className="mt-1.5 text-xs text-muted-foreground tabular-nums">{progressText(u.transferred, u.total, u.bytesPerSecond) || `${u.percent ?? 0}%`}</div>
          </div>
        )}
        {u.error && !busy && <p className="px-6 pt-3 text-[13px] text-destructive">{u.error}</p>}
        <div className="mt-4 flex items-center justify-between gap-2 border-t bg-muted/30 px-6 py-3">
          <span className="text-xs text-muted-foreground">
            {u.waiting ? 'Restarts as soon as Worky finishes its tasks.' : ready && running ? `${running} task${running === 1 ? ' is' : 's are'} still running.` : ready ? 'Installs when you quit, if you’d rather wait.' : ''}
          </span>
          <div className="flex shrink-0 gap-2">
            {u.waiting ? (
              <>
                <Button variant="ghost" size="sm" onClick={() => void window.worky.updater.cancelWait()}>
                  Don’t restart
                </Button>
                <Button variant="outline" size="sm" onClick={() => void window.worky.updater.install(true)}>
                  Restart now
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" size="sm" onClick={close}>
                  Later
                </Button>
                {ready ? (
                  running ? (
                    <Button size="sm" onClick={() => void window.worky.updater.install()}>
                      Restart when done
                    </Button>
                  ) : (
                    <Button size="sm" onClick={() => void window.worky.updater.install()}>
                      Restart to update
                    </Button>
                  )
                ) : (
                  <Button size="sm" disabled={busy} className={cn(busy && 'tabular-nums')} onClick={() => void window.worky.updater.download()}>
                    {busy ? `Downloading… ${u.percent ?? 0}%` : settings?.autoUpdate === false ? 'Download' : 'Download now'}
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

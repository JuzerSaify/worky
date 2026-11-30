import { useState } from 'react'
import { FileDiff, Undo2 } from '@/components/icons'
import type { ChangedFile } from '@shared/types'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { cn } from '@/lib/utils'

export const STATUS_TONE: Record<ChangedFile['status'], string> = {
  added: 'text-success',
  modified: 'text-warning',
  deleted: 'text-destructive'
}
export const STATUS_LETTER: Record<ChangedFile['status'], string> = { added: 'A', modified: 'M', deleted: 'D' }

/** "+12 −3", leaving out a side that is zero. */
export function LineCounts({ file, className }: { file: Pick<ChangedFile, 'additions' | 'deletions' | 'binary'>; className?: string }) {
  if (file.binary) return <span className={cn('text-muted-foreground', className)}>binary</span>
  return (
    <span className={cn('space-x-1.5 tabular-nums', className)}>
      {file.additions > 0 && <span className="text-success">+{file.additions}</span>}
      {file.deletions > 0 && <span className="text-destructive">−{file.deletions}</span>}
    </span>
  )
}

const REVIEW_ORDER: ChangedFile['status'][] = ['modified', 'added', 'deleted']
/** The file to open first when reviewing: edits before new files before deletions. */
function firstToReview(files: ChangedFile[]): ChangedFile {
  return [...files].sort((a, b) => REVIEW_ORDER.indexOf(a.status) - REVIEW_ORDER.indexOf(b.status))[0]
}

/** Under a finished reply: what the run changed, with Review and Undo. */
export function ChangesBar({ runId, files, undone = [] }: { runId: string; files: ChangedFile[]; undone?: string[] }) {
  const showDiff = useApp((s) => s.showDiff)
  const toast = useApp((s) => s.toast)
  const markUndone = useThreads((s) => s.markUndone)
  const [confirm, setConfirm] = useState(false)
  const [conflicts, setConflicts] = useState<string[]>([])
  const [busy, setBusy] = useState(false)

  const remaining = files.filter((f) => !undone.includes(f.path))
  const add = files.reduce((n, f) => n + f.additions, 0)
  const del = files.reduce((n, f) => n + f.deletions, 0)
  const allUndone = remaining.length === 0

  const undo = async (force: boolean) => {
    setBusy(true)
    try {
      const res = await window.worky.checkpoint.undo(runId, { paths: remaining.map((f) => f.path), force })
      if (res.error) return toast({ title: 'Couldn’t undo the run', description: res.error, tone: 'danger' })
      if (res.conflicts.length) return setConflicts(res.conflicts)
      markUndone(runId, res.restored)
      setConfirm(false)
      setConflicts([])
      toast({ title: `Restored ${res.restored.length} file${res.restored.length === 1 ? '' : 's'}`, tone: 'success' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <div className="rise-in mt-3 flex items-center gap-3 rounded-xl border bg-card px-3.5 py-2.5">
        <FileDiff className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1 text-[13px]">
          {allUndone ? (
            <span className="text-muted-foreground">Changes undone</span>
          ) : (
            <>
              <span className="font-medium">
                {files.length} file{files.length === 1 ? '' : 's'} changed
              </span>
              <LineCounts file={{ additions: add, deletions: del }} className="ml-2" />
              {undone.length > 0 && <span className="ml-2 text-muted-foreground">· {undone.length} reverted</span>}
            </>
          )}
        </div>
        <Button size="sm" variant="ghost" className="h-7" onClick={() => showDiff(runId, firstToReview(remaining.length ? remaining : files).path)}>
          Review
        </Button>
        {!allUndone && (
          <Button size="sm" variant="outline" className="h-7" onClick={() => setConfirm(true)}>
            <Undo2 /> Undo
          </Button>
        )}
      </div>

      <Dialog
        open={confirm}
        onOpenChange={(o) => {
          setConfirm(o)
          if (!o) setConflicts([])
        }}
      >
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{conflicts.length ? 'Some files changed after the run' : 'Undo this run?'}</DialogTitle>
            <DialogDescription>
              {conflicts.length
                ? 'These files were edited after the agent finished. Undoing will discard those edits too.'
                : `Puts ${remaining.length} file${remaining.length === 1 ? '' : 's'} back the way ${remaining.length === 1 ? 'it was' : 'they were'} before this run. Files the agent created are deleted.`}
            </DialogDescription>
          </DialogHeader>
          <ul className="scroll-thin max-h-48 space-y-1 overflow-y-auto rounded-lg border p-2.5 font-mono text-xs">
            {(conflicts.length ? remaining.filter((f) => conflicts.includes(f.path)) : remaining).map((f) => (
              <li key={f.path} className="flex items-center gap-2">
                <span className={cn('w-3 font-semibold', STATUS_TONE[f.status])}>{STATUS_LETTER[f.status]}</span>
                <span className="truncate">{f.path}</span>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(false)}>
              Cancel
            </Button>
            <Button variant={conflicts.length ? 'destructive' : 'default'} disabled={busy} onClick={() => void undo(conflicts.length > 0)}>
              {busy ? 'Undoing…' : conflicts.length ? 'Undo anyway' : 'Undo changes'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

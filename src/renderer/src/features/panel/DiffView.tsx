import { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ExternalLink, PanelRight, Undo2 } from '@/components/icons'
import { artifactTypeForName } from '@shared/artifacts'
import { openAsArtifact } from '@/lib/artifacts'
import type { ChangedFile } from '@shared/types'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/form'
import { cn } from '@/lib/utils'
import { LineCounts, STATUS_LETTER, STATUS_TONE } from '../chat/ChangesBar'

interface Line {
  kind: 'add' | 'del' | 'ctx' | 'hunk'
  text: string
  old?: number
  new?: number
}

/** Parse a unified diff into numbered lines for display. */
function parseDiff(diff: string): Line[] {
  const out: Line[] = []
  let o = 0
  let n = 0
  for (const raw of diff.split('\n')) {
    if (raw.startsWith('diff --git') || raw.startsWith('index ') || raw.startsWith('--- ') || raw.startsWith('+++ ') || raw.startsWith('new file') || raw.startsWith('deleted file')) continue
    const hunk = raw.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/)
    if (hunk) {
      o = Number(hunk[1])
      n = Number(hunk[3])
      const newCount = hunk[4] === undefined ? 1 : Number(hunk[4])
      const oldCount = hunk[2] === undefined ? 1 : Number(hunk[2])
      // Label by the side that has lines: the new file, or the old one for a deletion.
      const [start, count] = newCount > 0 ? [n, newCount] : [o, oldCount]
      out.push({ kind: 'hunk', text: hunk[5].trim() || (count <= 1 ? `Line ${start}` : `Lines ${start}–${start + count - 1}`) })
    } else if (raw.startsWith('+')) out.push({ kind: 'add', text: raw.slice(1), new: n++ })
    else if (raw.startsWith('-')) out.push({ kind: 'del', text: raw.slice(1), old: o++ })
    else if (raw.startsWith(' ')) out.push({ kind: 'ctx', text: raw.slice(1), old: o++, new: n++ })
    else if (raw.startsWith('Binary files')) out.push({ kind: 'hunk', text: 'Binary file — no preview' })
  }
  return out
}

export function DiffView({ runId, file, root, onBack }: { runId: string; file: ChangedFile; root: string; onBack: () => void }) {
  const [diff, setDiff] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const toast = useApp((s) => s.toast)
  const markUndone = useThreads((s) => s.markUndone)
  const reverted = useThreads((s) => Object.values(s.threads).some((t) => t.messages.some((m) => m.runId === runId && m.undone?.includes(file.path))))

  useEffect(() => {
    setDiff(null)
    setError('')
    window.worky.checkpoint
      .diff(runId, file.path)
      .then(setDiff)
      .catch((e) => setError(String(e?.message ?? e)))
  }, [runId, file.path])

  const lines = useMemo(() => (diff ? parseDiff(diff) : []), [diff])
  const name = file.path.split('/').pop()

  const revert = async (force = false) => {
    setBusy(true)
    try {
      const res = await window.worky.checkpoint.undo(runId, { paths: [file.path], force })
      if (res.error) return toast({ title: 'Couldn’t revert the file', description: res.error, tone: 'danger' })
      if (res.conflicts.length) {
        if (confirm(`${name} was edited after the run. Revert it anyway and lose those edits?`)) return revert(true)
        return
      }
      markUndone(runId, res.restored)
      toast({ title: `Reverted ${name}`, tone: 'success' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b px-2">
        <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label="Back to files">
          <ArrowLeft />
        </Button>
        <span className={cn('w-4 text-center font-mono text-xs font-semibold', STATUS_TONE[file.status])}>{STATUS_LETTER[file.status]}</span>
        <div className="min-w-0 flex-1 px-1">
          <div className="truncate text-[13px] font-medium" title={file.path}>
            {name}
          </div>
        </div>
        <LineCounts file={file} className="px-1 text-xs" />
        {reverted ? (
          <span className="px-2 text-xs text-muted-foreground">Reverted</span>
        ) : (
          <Button size="sm" variant="outline" className="h-7" disabled={busy} onClick={() => void revert()}>
            <Undo2 /> Revert
          </Button>
        )}
        {file.status !== 'deleted' && !reverted && artifactTypeForName(file.path) && (
          <Button
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            aria-label="Preview as artifact"
            title="Preview as artifact"
            onClick={async () => {
              const abs = `${root}/${file.path}`
              const r = await window.worky.fs.read(abs)
              if (r.text != null && !r.binary) openAsArtifact({ title: name ?? file.path, type: artifactTypeForName(file.path)!, content: r.text, path: abs })
            }}
          >
            <PanelRight />
          </Button>
        )}
        {file.status !== 'deleted' && !reverted && (
          <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={() => window.worky.shell.openPath(`${root}/${file.path}`)} aria-label="Open file">
            <ExternalLink />
          </Button>
        )}
      </div>
      <div className="truncate border-b bg-muted/30 px-4 py-1.5 font-mono text-[11px] text-muted-foreground">{file.path}</div>
      {error ? (
        <p className="p-6 text-center text-sm text-muted-foreground">{error}</p>
      ) : diff === null ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : (
        <div className="scroll-thin selectable flex-1 overflow-auto py-1 font-mono text-[12px] leading-[1.6]">
          {lines.map((l, i) =>
            l.kind === 'hunk' ? (
              <div key={i} className="mt-1 bg-muted/50 px-4 py-1 font-sans text-[11px] text-muted-foreground">
                {l.text}
              </div>
            ) : (
              <div
                key={i}
                className={cn('flex', l.kind === 'add' && 'bg-success/10', l.kind === 'del' && 'bg-destructive/10')}
              >
                <span className="w-10 shrink-0 pr-2 text-right text-muted-foreground/50 select-none">{l.old ?? ''}</span>
                <span className="w-10 shrink-0 pr-2 text-right text-muted-foreground/50 select-none">{l.new ?? ''}</span>
                <span className={cn('w-4 shrink-0 select-none', l.kind === 'add' ? 'text-success' : l.kind === 'del' ? 'text-destructive' : 'text-transparent')}>
                  {l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}
                </span>
                <span className="pr-4 whitespace-pre">{l.text || ' '}</span>
              </div>
            )
          )}
        </div>
      )}
    </div>
  )
}

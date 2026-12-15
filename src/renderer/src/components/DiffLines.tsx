import { cn } from '@/lib/utils'

export interface DiffLine {
  kind: 'add' | 'del' | 'ctx' | 'hunk'
  text: string
  old?: number
  new?: number
}

/** Parse a unified diff into numbered lines for display. */
export function parseDiff(diff: string): DiffLine[] {
  const out: DiffLine[] = []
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

/**
 * A diff as rows: old and new line numbers, a +/− gutter, the text. Added lines sit on a green
 * wash and removed ones on a red one; the hunk labels say which lines follow.
 */
export function DiffLines({ lines, compact = false, className }: { lines: DiffLine[]; compact?: boolean; className?: string }) {
  const num = compact ? 'w-8' : 'w-10'
  return (
    <div className={cn('selectable font-mono text-[12px] leading-[1.6]', className)}>
      {lines.map((l, i) =>
        l.kind === 'hunk' ? (
          <div key={i} className={cn('bg-muted/50 px-4 py-1 font-sans text-[11px] text-muted-foreground', i > 0 && 'mt-1')}>
            {l.text}
          </div>
        ) : (
          <div key={i} className={cn('flex', l.kind === 'add' && 'bg-success/10', l.kind === 'del' && 'bg-destructive/10')}>
            <span className={cn(num, 'shrink-0 pr-2 text-right text-muted-foreground/50 select-none')}>{l.old ?? ''}</span>
            <span className={cn(num, 'shrink-0 pr-2 text-right text-muted-foreground/50 select-none')}>{l.new ?? ''}</span>
            <span className={cn('w-4 shrink-0 select-none', l.kind === 'add' ? 'text-success' : l.kind === 'del' ? 'text-destructive' : 'text-transparent')}>
              {l.kind === 'add' ? '+' : l.kind === 'del' ? '−' : ' '}
            </span>
            <span className="pr-4 whitespace-pre">{l.text || ' '}</span>
          </div>
        )
      )}
    </div>
  )
}

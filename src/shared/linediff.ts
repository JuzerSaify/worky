/**
 * A line diff in unified format, for showing a change before it's made (review before apply).
 * Common lines at both ends are set aside first, so a small edit to a big file stays cheap; the
 * middle is aligned by longest common subsequence when that's affordable, and shown as removed
 * then added when it isn't.
 */

export interface LineDiff {
  /** Unified diff hunks ("@@ -a,b +c,d @@" and lines starting with space, - or +). */
  diff: string
  additions: number
  deletions: number
  /** The diff was cut to `maxLines` lines. */
  truncated: boolean
}

type Op = { k: ' ' | '-' | '+'; text: string }

const MAX_CELLS = 4_000_000

function middleOps(a: string[], b: string[]): Op[] {
  const n = a.length
  const m = b.length
  if (!n) return b.map((text) => ({ k: '+', text }))
  if (!m) return a.map((text) => ({ k: '-', text }))
  if (n * m > MAX_CELLS) return [...a.map((text) => ({ k: '-' as const, text })), ...b.map((text) => ({ k: '+' as const, text }))]
  // lcs[i][j]: common lines of a[i..] and b[j..], one flat array.
  const w = m + 1
  const lcs = new Uint32Array((n + 1) * w)
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--) lcs[i * w + j] = a[i] === b[j] ? lcs[(i + 1) * w + j + 1] + 1 : Math.max(lcs[(i + 1) * w + j], lcs[i * w + j + 1])
  const ops: Op[] = []
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      ops.push({ k: ' ', text: a[i++] })
      j++
    } else if (lcs[(i + 1) * w + j] >= lcs[i * w + j + 1]) ops.push({ k: '-', text: a[i++] })
    else ops.push({ k: '+', text: b[j++] })
  }
  while (i < n) ops.push({ k: '-', text: a[i++] })
  while (j < m) ops.push({ k: '+', text: b[j++] })
  return ops
}

const split = (t: string) => {
  if (!t) return []
  const lines = t.replace(/\r\n/g, '\n').split('\n')
  if (lines[lines.length - 1] === '') lines.pop()
  return lines
}

export function lineDiff(before: string, after: string, context = 3, maxLines = 400): LineDiff {
  const a = split(before)
  const b = split(after)
  let p = 0
  while (p < a.length && p < b.length && a[p] === b[p]) p++
  let s = 0
  while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++
  const ops: Op[] = [
    ...a.slice(0, p).map((text) => ({ k: ' ' as const, text })),
    ...middleOps(a.slice(p, a.length - s), b.slice(p, b.length - s)),
    ...a.slice(a.length - s).map((text) => ({ k: ' ' as const, text }))
  ]
  const additions = ops.filter((o) => o.k === '+').length
  const deletions = ops.filter((o) => o.k === '-').length
  if (!additions && !deletions) return { diff: '', additions, deletions, truncated: false }

  // Hunks: changed lines with `context` lines around them; nearby changes share a hunk.
  const changed = ops.map((o, idx) => (o.k !== ' ' ? idx : -1)).filter((idx) => idx >= 0)
  const ranges: Array<[number, number]> = []
  for (const idx of changed) {
    const from = Math.max(0, idx - context)
    const to = Math.min(ops.length, idx + context + 1)
    const last = ranges[ranges.length - 1]
    if (last && from <= last[1]) last[1] = Math.max(last[1], to)
    else ranges.push([from, to])
  }
  // Line numbers in the old and new file at each op.
  const oldAt: number[] = []
  const newAt: number[] = []
  let o = 1
  let nn = 1
  for (const op of ops) {
    oldAt.push(o)
    newAt.push(nn)
    if (op.k !== '+') o++
    if (op.k !== '-') nn++
  }
  const out: string[] = []
  let truncated = false
  for (const [from, to] of ranges) {
    const slice = ops.slice(from, to)
    const oldCount = slice.filter((x) => x.k !== '+').length
    const newCount = slice.filter((x) => x.k !== '-').length
    const oldStart = oldCount ? oldAt[from] : oldAt[from] - 1
    const newStart = newCount ? newAt[from] : newAt[from] - 1
    out.push(`@@ -${oldStart},${oldCount} +${newStart},${newCount} @@`)
    for (const x of slice) {
      if (out.length >= maxLines) {
        truncated = true
        break
      }
      out.push(`${x.k}${x.text}`)
    }
    if (truncated) break
  }
  return { diff: out.join('\n'), additions, deletions, truncated }
}

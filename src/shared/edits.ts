/**
 * Search-and-replace edits as the agent makes them. Models copy the text to replace from what
 * they read, and small slips (indentation, trailing spaces, line endings) are the most common
 * reason an edit fails. An exact match always wins; when there is none, a match that differs only
 * in whitespace at the start or end of lines is used if it is the only one, re-indented to fit.
 * When nothing matches, the error quotes the closest lines in the file, with their numbers, so
 * the next try can be right without reading the file again.
 */

export interface EditResult {
  text: string
  error?: string
  /** Set when the text matched only after ignoring whitespace at the start or end of lines. */
  loose?: boolean
}

const leading = (s: string) => /^[ \t]*/.exec(s)![0]

/** Lines of `old` matched against the file ignoring whitespace at either end of each line. */
function looseMatches(lines: string[], want: string[]): number[] {
  const w = want.map((l) => l.trim())
  const hits: number[] = []
  outer: for (let i = 0; i + w.length <= lines.length; i++) {
    for (let k = 0; k < w.length; k++) if (lines[i + k].trim() !== w[k]) continue outer
    hits.push(i)
  }
  return hits
}

/** Shifts new text from the indentation the model used to the indentation the file has. */
function reindent(text: string, from: string, to: string): string {
  if (from === to) return text
  return text
    .split('\n')
    .map((l) => {
      if (!l.trim()) return l
      if (l.startsWith(from)) return to + l.slice(from.length)
      // A line indented less than the first one: keep its depth relative to the file.
      return from.length === 0 ? to + l : l
    })
    .join('\n')
}

/** Strips blank lines at the start and end, which models add or drop around a snippet. */
function trimBlankLines(lines: string[]): string[] {
  let a = 0
  let b = lines.length
  while (a < b && !lines[a].trim()) a++
  while (b > a && !lines[b - 1].trim()) b--
  return lines.slice(a, b)
}

/** Similarity of two lines from 0 to 1, by shared words (fast, and good enough to point near). */
function likeness(a: string, b: string): number {
  const words = (s: string) => s.toLowerCase().match(/[a-z0-9_$]+|[^\sa-z0-9_$]/g) ?? []
  const wa = words(a)
  const wb = words(b)
  if (!wa.length || !wb.length) return 0
  const pool = new Map<string, number>()
  for (const w of wb) pool.set(w, (pool.get(w) ?? 0) + 1)
  let same = 0
  for (const w of wa) {
    const n = pool.get(w) ?? 0
    if (n > 0) {
      same++
      pool.set(w, n - 1)
    }
  }
  return (2 * same) / (wa.length + wb.length)
}

/**
 * Where the file most resembles the text the model meant to replace: numbered lines around the
 * best match, or nothing when no line is close.
 */
export function closestLines(text: string, want: string, context = 2, maxLines = 14): string | null {
  const lines = text.split(/\r?\n/)
  const target = trimBlankLines(want.split(/\r?\n/))
  if (!target.length || !lines.length) return null
  let best = -1
  let bestScore = 0
  // Score each place by how well the snippet's lines line up there.
  const span = Math.min(target.length, 6)
  for (let i = 0; i < lines.length; i++) {
    let score = 0
    for (let k = 0; k < span && i + k < lines.length; k++) score += likeness(lines[i + k], target[k])
    score /= span
    if (score > bestScore) {
      bestScore = score
      best = i
    }
  }
  if (best < 0 || bestScore < 0.35) return null
  const from = Math.max(0, best - context)
  const to = Math.min(lines.length, best + Math.min(target.length, maxLines - 2 * context) + context)
  const width = String(to).length
  return lines
    .slice(from, to)
    .map((l, i) => `${String(from + i + 1).padStart(width)}\t${l}`)
    .join('\n')
}

export function applyEdit(text: string, from: string, to: string, all: boolean): EditResult {
  if (!from) return { text, error: 'old_string is empty. To add text, include a nearby line in old_string and repeat it in new_string.' }
  if (from === to) return { text, error: 'old_string and new_string are the same, so nothing would change.' }
  const crlf = text.includes('\r\n')
  // Models usually send \n; a file with \r\n is matched and written back with \r\n.
  const source = crlf && !from.includes('\r\n') ? from.replace(/\n/g, '\r\n') : from
  const target = crlf && !to.includes('\r\n') ? to.replace(/\n/g, '\r\n') : to
  const count = text.split(source).length - 1
  if (count > 1 && !all) return { text, error: `old_string appears ${count} times. Add surrounding lines so it matches once, or set replace_all.` }
  if (count >= 1) return { text: all ? text.split(source).join(target) : text.replace(source, () => target) }

  // No exact match: try again ignoring whitespace at the ends of each line.
  const eol = crlf ? '\r\n' : '\n'
  const lines = text.split(/\r?\n/)
  const want = trimBlankLines(from.replace(/\r\n/g, '\n').split('\n'))
  if (want.length && want.some((l) => l.trim().length >= 3)) {
    const hits = looseMatches(lines, want)
    if (hits.length === 1 || (hits.length > 1 && all)) {
      const next = trimBlankLines(to.replace(/\r\n/g, '\n').split('\n')).join('\n')
      const firstWant = want.find((l) => l.trim()) ?? ''
      // Replace from the last match back, so earlier line numbers stay valid.
      for (const at of [...hits].reverse()) {
        const fileFirst = lines.slice(at, at + want.length).find((l) => l.trim()) ?? ''
        const fitted = reindent(next, leading(firstWant), leading(fileFirst))
        lines.splice(at, want.length, ...(fitted.length || to.trim() ? fitted.split('\n') : []))
      }
      return { text: lines.join(eol), loose: true }
    }
    if (hits.length > 1) return { text, error: `old_string appears ${hits.length} times (ignoring indentation). Add surrounding lines so it matches once, or set replace_all.` }
  }

  const near = closestLines(text, from)
  return {
    text,
    error: near
      ? `old_string was not found in the file. The closest text is below, with line numbers (the numbers and the tab after them are not part of the file). Copy the lines you mean exactly from here, then try again:\n${near}`
      : 'old_string was not found in the file, and nothing in it looks close. Read the file again and copy the text exactly.'
  }
}

/** Rows of cells, as in a spreadsheet or CSV file. */
export type Cell = string | number | boolean | null | undefined | Date

/** Parses CSV (RFC 4180: quoted fields, doubled quotes, newlines inside quotes). Guesses the separator when none is given. */
export function csvToRows(text: string, separator?: string): string[][] {
  const src = text.replace(/^﻿/, '')
  const sep = separator ?? guessSeparator(src)
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  for (let i = 0; i < src.length; i++) {
    const ch = src[i]
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += ch
    } else if (ch === '"' && field === '') quoted = true
    else if (ch === sep) {
      row.push(field)
      field = ''
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++
      row.push(field)
      rows.push(row)
      row = []
      field = ''
    } else field += ch
  }
  if (field !== '' || row.length) {
    row.push(field)
    rows.push(row)
  }
  return rows
}

function guessSeparator(text: string): string {
  const head = text.split(/\r?\n/, 5).join('\n')
  const counts = [',', ';', '\t', '|'].map((s) => [s, head.split(s).length - 1] as const)
  return counts.sort((a, b) => b[1] - a[1])[0][1] > 0 ? counts[0][0] : ','
}

function cellText(v: Cell): string {
  if (v === null || v === undefined) return ''
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? '' : v.toISOString().slice(0, v.getUTCHours() || v.getUTCMinutes() ? 16 : 10).replace('T', ' ')
  return String(v)
}

export function rowsToCsv(rows: Cell[][]): string {
  return rows
    .map((r) =>
      r
        .map((v) => {
          const t = cellText(v)
          return /[",\r\n]/.test(t) || /^\s|\s$/.test(t) ? `"${t.replace(/"/g, '""')}"` : t
        })
        .join(',')
    )
    .join('\r\n')
}

/** Rows as a pipe table the model can read, capped at `max` rows, with long cells shortened. */
export function rowsToTable(rows: Cell[][], max = 400): string {
  if (!rows.length) return '(empty)'
  const shown = rows.slice(0, max).map((r) => r.map((v) => cellText(v).replace(/\s*\n\s*/g, ' ⏎ ').replace(/\|/g, '\\|').slice(0, 200)))
  const width = Math.max(...shown.map((r) => r.length))
  const lines = shown.map((r) => `| ${Array.from({ length: width }, (_, i) => r[i] ?? '').join(' | ')} |`)
  if (lines.length > 1) lines.splice(1, 0, `|${' --- |'.repeat(width)}`)
  if (rows.length > max) lines.push(`… ${rows.length - max} more rows (${rows.length} in all)`)
  return lines.join('\n')
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' }
const decode = (s: string) => s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e: string) => (e[0] === '#' ? String.fromCodePoint(parseInt(e[1] === 'x' || e[1] === 'X' ? e.slice(2) : e.slice(1), e[1] === 'x' || e[1] === 'X' ? 16 : 10)) : (ENTITIES[e.toLowerCase()] ?? m)))

/** The simple HTML a Word converter produces, as Markdown: headings, lists, tables, bold and italics. */
export function htmlToMarkdown(html: string): string {
  let s = html
  s = s.replace(/<table[^>]*>([\s\S]*?)<\/table>/gi, (_, body: string) => {
    const rows = [...body.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((r) =>
      [...r[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => decode(c[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim())
    )
    return '\n\n' + rowsToTable(rows, 1000) + '\n\n'
  })
  s = s.replace(/<h([1-6])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n: string, t: string) => `\n\n${'#'.repeat(Number(n))} ${t}\n\n`)
  s = s.replace(/<li[^>]*>/gi, '\n- ').replace(/<\/li>/gi, '')
  s = s.replace(/<(strong|b)>([\s\S]*?)<\/\1>/gi, '**$2**').replace(/<(em|i)>([\s\S]*?)<\/\1>/gi, '*$2*')
  s = s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|ul|ol|div)>/gi, '\n\n')
  s = decode(s.replace(/<[^>]+>/g, ''))
  return s
    .split('\n')
    .map((l) => l.replace(/[ \t]+$/g, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** A document's text (as readDocument gives it) as Markdown: page and sheet markers become small headings. */
export function documentMarkdown(text: string): string {
  return text.replace(/^── (.+?) ──$/gm, '#### $1')
}

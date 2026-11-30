/** RFC 4180-style CSV parsing (quoted fields, escaped quotes, CRLF), with delimiter detection. */
export function parseCsv(text: string, maxRows = 5000): { header: string[]; rows: string[][]; truncated: boolean } {
  const src = text.replace(/^﻿/, '')
  const firstLine = src.slice(0, src.indexOf('\n') >= 0 ? src.indexOf('\n') : src.length)
  const delim = [',', ';', '\t', '|'].map((d) => [d, firstLine.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const out: string[][] = []
  let row: string[] = []
  let field = ''
  let quoted = false
  let truncated = false
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"'
          i++
        } else quoted = false
      } else field += c
      continue
    }
    if (c === '"' && field === '') quoted = true
    else if (c === delim) {
      row.push(field)
      field = ''
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(field)
      field = ''
      if (row.length > 1 || row[0] !== '') out.push(row)
      row = []
      if (out.length > maxRows) {
        truncated = true
        break
      }
    } else field += c
  }
  if (!truncated && (field !== '' || row.length)) {
    row.push(field)
    out.push(row)
  }
  const [header = [], ...rows] = out
  return { header, rows: rows.slice(0, maxRows), truncated }
}

export function isNumeric(v: string): boolean {
  return /^\s*[-+]?[$€£¥]?\s*\d[\d,]*(\.\d+)?\s*%?\s*$/.test(v)
}

export function numericValue(v: string): number {
  return Number(v.replace(/[^\d.+-]/g, ''))
}

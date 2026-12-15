import { readFileSync } from 'node:fs'
import { extname } from 'node:path'
import { strToU8, zipSync } from 'fflate'
import { csvToRows, htmlToMarkdown, rowsToCsv, rowsToTable, type Cell } from '@shared/documents'

/**
 * Reading and writing the office files people work with: PDF, Word, Excel and CSV. Everything
 * runs in-process, offline, with no external programs. Readers return plain text the model can
 * quote; writers take simple structures the model can produce reliably.
 */

export const READABLE = new Set(['.pdf', '.docx', '.xlsx', '.csv', '.tsv'])
export const WRITABLE = new Set(['.docx', '.xlsx', '.csv'])

/** Files Read has to convert to text. CSV is already text, so Read shows it as-is (and Edit can change it). */
export function isDocument(file: string): boolean {
  return ['.pdf', '.docx', '.xlsx'].includes(extname(file).toLowerCase())
}

/** The text of a document, with pages, sheets and tables marked. Throws with a readable message. */
export async function readDocument(file: string): Promise<string> {
  const ext = extname(file).toLowerCase()
  const data = readFileSync(file)
  switch (ext) {
    case '.pdf': {
      const { extractText, getDocumentProxy } = await import('unpdf')
      const pdf = await getDocumentProxy(new Uint8Array(data))
      const { totalPages, text } = await extractText(pdf, { mergePages: false })
      const pages = (text as string[]).map((t, i) => `── Page ${i + 1} of ${totalPages} ──\n${t.trim()}`)
      const body = pages.join('\n\n')
      if (!body.replace(/── Page.*──/g, '').trim()) return `${totalPages} page PDF with no text layer (probably scanned images). Its text can't be read without OCR.`
      return body
    }
    case '.docx': {
      const mammoth = await import('mammoth')
      const { value } = await mammoth.convertToHtml({ buffer: data })
      return htmlToMarkdown(value) || '(the document is empty)'
    }
    case '.xlsx': {
      const { default: readXlsx } = await import('read-excel-file/node')
      const sheets = await readXlsx(data)
      return sheets
        .map((s: { sheet: string; data: unknown[][] }) => `── Sheet "${s.sheet}" (${s.data.length} rows) ──\n${rowsToTable(s.data as Cell[][], 400)}`)
        .join('\n\n')
    }
    case '.csv':
    case '.tsv': {
      const rows = csvToRows(data.toString('utf8'), ext === '.tsv' ? '\t' : undefined)
      return `${rows.length} rows\n${rowsToTable(rows, 400)}`
    }
  }
  throw new Error(`Worky can't read ${ext || 'this kind of'} files as a document.`)
}

export interface SheetSpec {
  name?: string
  rows: Cell[][]
}

/** The bytes of a new document. Word takes Markdown-style text; Excel and CSV take sheets of rows. */
export async function writeDocument(file: string, input: { content?: string; sheets?: SheetSpec[] }): Promise<Uint8Array> {
  const ext = extname(file).toLowerCase()
  if (ext === '.csv') {
    const rows = input.sheets?.[0]?.rows ?? (input.content ? csvToRows(input.content) : [])
    return strToU8(rowsToCsv(rows))
  }
  if (ext === '.xlsx') {
    const sheets = input.sheets?.length ? input.sheets : input.content ? [{ name: 'Sheet1', rows: csvToRows(input.content) }] : []
    if (!sheets.length) throw new Error('Give the rows to write in sheets: [{ name, rows: [[...], ...] }].')
    return xlsx(sheets)
  }
  if (ext === '.docx') return docx(input.content ?? '')
  throw new Error(`Worky writes .docx, .xlsx and .csv files, not ${ext || 'files without an extension'}.`)
}

// ── Word ──

async function docx(markdown: string): Promise<Uint8Array> {
  const d = await import('docx')
  const { Document, HeadingLevel, Packer, Paragraph, Table, TableCell, TableRow, TextRun, WidthType } = d
  const headings = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3, HeadingLevel.HEADING_4]
  const runs = (text: string) =>
    text
      .split(/(\*\*[^*]+\*\*|\*[^*]+\*)/g)
      .filter(Boolean)
      .map((part) =>
        part.startsWith('**') ? new TextRun({ text: part.slice(2, -2), bold: true }) : part.startsWith('*') && part.length > 2 ? new TextRun({ text: part.slice(1, -1), italics: true }) : new TextRun(part)
      )

  const children: Array<InstanceType<typeof Paragraph> | InstanceType<typeof Table>> = []
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const heading = /^(#{1,4})\s+(.*)$/.exec(line)
    if (heading) {
      children.push(new Paragraph({ heading: headings[heading[1].length - 1], children: runs(heading[2]) }))
      continue
    }
    if (/^\s*\|.*\|\s*$/.test(line)) {
      const block: string[] = []
      while (i < lines.length && /^\s*\|.*\|\s*$/.test(lines[i])) block.push(lines[i++])
      i--
      const rows = block.filter((r) => !/^\s*\|[\s:|-]+\|\s*$/.test(r)).map((r) => r.trim().slice(1, -1).split('|').map((c) => c.trim()))
      children.push(
        new Table({
          width: { size: 100, type: WidthType.PERCENTAGE },
          rows: rows.map((cells, r) => new TableRow({ children: cells.map((c) => new TableCell({ children: [new Paragraph({ children: r === 0 ? [new TextRun({ text: c, bold: true })] : runs(c) })] })) }))
        })
      )
      continue
    }
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line)
    if (bullet) {
      children.push(new Paragraph({ bullet: { level: 0 }, children: runs(bullet[1]) }))
      continue
    }
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
    if (numbered) {
      children.push(new Paragraph({ children: runs(line.trim()) }))
      continue
    }
    if (!line.trim()) continue
    children.push(new Paragraph({ children: runs(line), spacing: { after: 120 } }))
  }
  const doc = new Document({ creator: 'Worky', sections: [{ children }] })
  return new Uint8Array(await Packer.toBuffer(doc))
}

// ── Excel ──

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

function columnName(n: number): string {
  let s = ''
  for (n++; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s
  return s
}

function cellXml(value: Cell, ref: string, header: boolean): string {
  const style = header ? ' s="1"' : ''
  if (value === null || value === undefined || value === '') return ''
  if (typeof value === 'number' && Number.isFinite(value)) return `<c r="${ref}"${style}><v>${value}</v></c>`
  if (typeof value === 'boolean') return `<c r="${ref}" t="b"${style}><v>${value ? 1 : 0}</v></c>`
  const text = String(value)
  if (text.startsWith('=')) return `<c r="${ref}"${style}><f>${esc(text.slice(1))}</f></c>`
  return `<c r="${ref}" t="inlineStr"${style}><is><t xml:space="preserve">${esc(text)}</t></is></c>`
}

/** A minimal, valid .xlsx: one sheet per spec, the first row in bold, formulas kept (cells starting with "="). */
export function xlsx(sheets: SheetSpec[]): Uint8Array {
  const used = new Set<string>()
  const names = sheets.map((s, i) => {
    let name = (s.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31).trim() || `Sheet${i + 1}`
    while (used.has(name.toLowerCase())) name = `${name.slice(0, 28)} ${i + 1}`
    used.add(name.toLowerCase())
    return name
  })
  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>${sheets
        .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
        .join('')}</Types>`
    ),
    '_rels/.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`
    ),
    'xl/workbook.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${names
        .map((n, i) => `<sheet name="${esc(n)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`)
        .join('')}</sheets></workbook>`
    ),
    'xl/_rels/workbook.xml.rels': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${sheets
        .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
        .join('')}<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`
    ),
    'xl/styles.xml': strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`
    )
  }
  sheets.forEach((s, i) => {
    const rows = s.rows
      .map((row, r) => {
        const cells = (row ?? []).map((v, c) => cellXml(v, `${columnName(c)}${r + 1}`, r === 0)).join('')
        return `<row r="${r + 1}">${cells}</row>`
      })
      .join('')
    const freeze = s.rows.length > 1 ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : ''
    files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${freeze}<sheetData>${rows}</sheetData></worksheet>`
    )
  })
  return zipSync(files, { level: 6 })
}

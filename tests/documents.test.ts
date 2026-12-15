import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { unzipSync, strFromU8 } from 'fflate'
import { describe, expect, it } from 'vitest'
import { csvToRows, htmlToMarkdown, rowsToCsv, rowsToTable } from '@shared/documents'
import { readDocument, writeDocument } from '../src/main/agent/documents'

const dir = mkdtempSync(join(tmpdir(), 'worky-docs-'))

describe('CSV', () => {
  it('reads quotes, doubled quotes, newlines in fields and other separators', () => {
    expect(csvToRows('name,note\r\n"Smith, J","said ""hi""\nthen left"\n')).toEqual([
      ['name', 'note'],
      ['Smith, J', 'said "hi"\nthen left']
    ])
    expect(csvToRows('a;b\n1;2')).toEqual([
      ['a', 'b'],
      ['1', '2']
    ])
  })

  it('writes what it reads', () => {
    const rows = [['Item', 'Note'], ['Tea', 'with "milk", hot'], ['Cake', ' spaced ']]
    expect(csvToRows(rowsToCsv(rows))).toEqual(rows)
  })

  it('shows rows as a table, capped', () => {
    const t = rowsToTable([['a', 'b'], ['1', '2'], ['3', '4']], 2)
    expect(t).toContain('| a | b |')
    expect(t).toContain('1 more rows')
  })
})

describe('Word, Excel and CSV files', () => {
  it('writes a Word document and reads it back', async () => {
    const file = join(dir, 'report.docx')
    writeFileSync(file, await writeDocument(file, { content: '# Sales\n\nSales grew **12%** this quarter.\n\n- North up\n- South flat\n\n| Region | Total |\n| --- | --- |\n| North | 120 |' }))
    const text = await readDocument(file)
    expect(text).toContain('# Sales')
    expect(text).toContain('**12%**')
    expect(text).toContain('- North up')
    expect(text).toMatch(/\| North \| 120 \|/)
  })

  it('writes an Excel workbook that reads back, numbers and formulas kept', async () => {
    const file = join(dir, 'totals.xlsx')
    const bytes = await writeDocument(file, { sheets: [{ name: 'Q3', rows: [['Item', 'Amount'], ['Tea', 3.5], ['Cake <big>', 4], ['Total', '=SUM(B2:B3)']] }, { name: 'Notes', rows: [['ok']] }] })
    writeFileSync(file, bytes)
    const zip = unzipSync(bytes)
    expect(strFromU8(zip['xl/workbook.xml'])).toContain('name="Q3"')
    expect(strFromU8(zip['xl/worksheets/sheet1.xml'])).toContain('<f>SUM(B2:B3)</f>')
    const text = await readDocument(file)
    expect(text).toContain('Sheet "Q3"')
    expect(text).toContain('| Tea | 3.5 |')
    expect(text).toContain('Cake <big>')
    expect(text).toContain('Sheet "Notes"')
  })

  it('writes CSV from sheets and reads it as a table', async () => {
    const file = join(dir, 'list.csv')
    writeFileSync(file, await writeDocument(file, { sheets: [{ rows: [['a', 'b'], [1, 'x, y']] }] }))
    expect(readFileSync(file, 'utf8')).toBe('a,b\r\n1,"x, y"')
    expect(await readDocument(file)).toContain('| 1 | x, y |')
  })

  it('reads the text of a PDF, page by page', async () => {
    const file = join(dir, 'invoice.pdf')
    writeFileSync(file, tinyPdf(['Invoice 1042', 'Total due: 250 EUR']))
    const text = await readDocument(file)
    expect(text).toContain('Page 1 of 2')
    expect(text).toContain('Invoice 1042')
    expect(text).toContain('Page 2 of 2')
    expect(text).toContain('Total due: 250 EUR')
  })

  it('refuses formats it can’t write', async () => {
    await expect(writeDocument(join(dir, 'x.pdf'), { content: 'hi' })).rejects.toThrow(/docx, .xlsx and .csv/)
  })
})

describe('Word HTML to Markdown', () => {
  it('keeps headings, lists, emphasis and entities', () => {
    expect(htmlToMarkdown('<h2>Plan</h2><p>Do <strong>this</strong> &amp; that</p><ul><li>One</li><li>Two</li></ul>')).toBe('## Plan\n\nDo **this** & that\n\n- One\n- Two')
  })
})

/** A minimal valid PDF with one line of text per page. */
function tinyPdf(pages: string[]): Buffer {
  const objs: string[] = []
  const kids = pages.map((_, i) => `${3 + i * 2} 0 R`).join(' ')
  objs.push('<< /Type /Catalog /Pages 2 0 R >>')
  objs.push(`<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>`)
  const font = 3 + pages.length * 2
  pages.forEach((t, i) => {
    const stream = `BT /F1 18 Tf 72 720 Td (${t}) Tj ET`
    objs.push(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${font} 0 R >> >> /Contents ${4 + i * 2} 0 R >>`)
    objs.push(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`)
  })
  objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>')
  let out = '%PDF-1.4\n'
  const offsets: number[] = []
  objs.forEach((o, i) => {
    offsets.push(out.length)
    out += `${i + 1} 0 obj\n${o}\nendobj\n`
  })
  const xref = out.length
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('')}`
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`
  return Buffer.from(out, 'latin1')
}

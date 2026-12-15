import { describe, expect, it } from 'vitest'
import { applyEdit, closestLines } from '../src/shared/edits'

const file = ['function total(items) {', '  let sum = 0', '  for (const it of items) {', '    sum += it.price', '  }', '  return sum', '}', ''].join('\n')

describe('applyEdit: exact matches', () => {
  it('replaces one exact match', () => {
    const r = applyEdit(file, '    sum += it.price', '    sum += it.price * it.qty', false)
    expect(r.error).toBeUndefined()
    expect(r.loose).toBeUndefined()
    expect(r.text).toContain('sum += it.price * it.qty')
  })
  it('refuses an ambiguous match unless replace_all is set', () => {
    const t = 'a = 1\nb = 1\n'
    expect(applyEdit(t, '= 1', '= 2', false).error).toMatch(/appears 2 times/)
    expect(applyEdit(t, '= 1', '= 2', true).text).toBe('a = 2\nb = 2\n')
  })
  it('keeps Windows line endings', () => {
    const t = 'one\r\ntwo\r\nthree\r\n'
    const r = applyEdit(t, 'one\ntwo', 'one\n2', false)
    expect(r.text).toBe('one\r\n2\r\nthree\r\n')
  })
  it('rejects empty and no-op edits', () => {
    expect(applyEdit(file, '', 'x', false).error).toMatch(/empty/)
    expect(applyEdit(file, 'sum', 'sum', false).error).toMatch(/same/)
  })
})

describe('applyEdit: small slips in whitespace', () => {
  it('matches a snippet copied without its indentation, and indents the new text to fit', () => {
    const r = applyEdit(file, 'for (const it of items) {\n  sum += it.price\n}', 'for (const it of items) {\n  if (it.price > 0) sum += it.price\n}', false)
    expect(r.error).toBeUndefined()
    expect(r.loose).toBe(true)
    expect(r.text.split('\n').slice(2, 5)).toEqual(['  for (const it of items) {', '    if (it.price > 0) sum += it.price', '  }'])
  })
  it('matches despite trailing spaces and extra blank lines around the snippet', () => {
    const r = applyEdit(file, '\n  return sum   \n\n', '  return Math.round(sum)', false)
    expect(r.loose).toBe(true)
    expect(r.text).toContain('  return Math.round(sum)\n}')
  })
  it('deletes lines when the new text is empty', () => {
    const r = applyEdit(file, 'let sum = 0 ', '', false)
    expect(r.loose).toBe(true)
    expect(r.text).not.toContain('let sum')
    expect(r.text.split('\n')).toHaveLength(file.split('\n').length - 1)
  })
  it('still refuses when the loose match is ambiguous', () => {
    const t = 'if (a) {\n  go()\n}\nif (b) {\n    go()\n}\n'
    expect(applyEdit(t, 'go()', 'stop()', false).error).toMatch(/appears 2 times/)
  })
  it('does not loosely match on punctuation alone', () => {
    expect(applyEdit('}\n}\n', '  }', 'x', false).error).toBeTruthy()
  })
})

describe('applyEdit: when nothing matches', () => {
  it('quotes the closest lines with their numbers', () => {
    const r = applyEdit(file, '  for (const item of items) {\n    sum += item.price', 'x', false)
    expect(r.error).toMatch(/closest text/)
    expect(r.error).toContain('3\t  for (const it of items) {')
    expect(r.error).toContain('4\t    sum += it.price')
    expect(r.text).toBe(file)
  })
  it('says so when nothing is close', () => {
    expect(applyEdit(file, 'import zlib from "zlib"', 'x', false).error).toMatch(/nothing in it looks close/)
  })
})

describe('closestLines', () => {
  it('points at the best place, not just the first similar line', () => {
    const t = ['const a = load(x)', 'save(a)', 'const b = load(y)', 'save(b, { force: true })'].join('\n')
    const near = closestLines(t, 'const b = load(y)\nsave(b, { force: false })', 0)
    expect(near?.split('\n')[0]).toBe('3\tconst b = load(y)')
  })
})

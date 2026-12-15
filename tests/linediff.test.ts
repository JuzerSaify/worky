import { describe, expect, it } from 'vitest'
import { lineDiff } from '../src/shared/linediff'

describe('lineDiff', () => {
  it('shows one changed line with context and correct numbers', () => {
    const before = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].join('\n') + '\n'
    const after = before.replace('e\n', 'E\n')
    const d = lineDiff(before, after)
    expect(d.additions).toBe(1)
    expect(d.deletions).toBe(1)
    expect(d.diff.split('\n')).toEqual(['@@ -2,7 +2,7 @@', ' b', ' c', ' d', '-e', '+E', ' f', ' g', ' h'])
  })

  it('treats a new file as all added', () => {
    const d = lineDiff('', 'one\ntwo\n')
    expect(d.diff).toBe('@@ -0,0 +1,2 @@\n+one\n+two')
    expect(d.additions).toBe(2)
    expect(d.deletions).toBe(0)
  })

  it('keeps far-apart changes in separate hunks', () => {
    const lines = Array.from({ length: 30 }, (_, i) => `line ${i + 1}`)
    const after = [...lines]
    after[1] = 'second'
    after[27] = 'twenty-eighth'
    const d = lineDiff(lines.join('\n'), after.join('\n'))
    expect(d.diff.match(/^@@/gm)).toHaveLength(2)
    expect(d.diff).toContain('@@ -1,5 +1,5 @@')
    expect(d.diff).toContain('@@ -25,6 +25,6 @@')
  })

  it('aligns inserted lines instead of rewriting everything after them', () => {
    const d = lineDiff('a\nb\nc\nd\n', 'a\nb\nnew\nc\nd\n')
    expect(d.additions).toBe(1)
    expect(d.deletions).toBe(0)
    expect(d.diff).toBe('@@ -1,4 +1,5 @@\n a\n b\n+new\n c\n d')
  })

  it('reports nothing for identical text, whatever the line endings', () => {
    expect(lineDiff('a\r\nb\r\n', 'a\nb\n')).toEqual({ diff: '', additions: 0, deletions: 0, truncated: false })
  })

  it('cuts very long diffs', () => {
    const big = Array.from({ length: 2000 }, (_, i) => `x${i}`).join('\n')
    const d = lineDiff('', big, 3, 100)
    expect(d.truncated).toBe(true)
    expect(d.diff.split('\n')).toHaveLength(100)
    expect(d.additions).toBe(2000)
  })
})

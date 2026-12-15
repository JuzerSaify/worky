import { describe, expect, it } from 'vitest'
import { followedFile } from '../src/renderer/src/lib/follow'
import { documentMarkdown } from '@shared/documents'

const tool = (id: string, name: string, input: object, status = 'done') => ({ kind: 'tool', tool: { id, name, input: JSON.stringify(input), status, startedAt: 0 } })

function state(workspace: string | null, parts: unknown[]) {
  return {
    runs: { r1: ['t1', 'm1'] as [string, string] },
    threads: { t1: { id: 't1', workspace, messages: [{ id: 'm1', role: 'assistant', parts }] } } as never
  }
}

describe('following the agent in the Files tab', () => {
  it('follows files the agent writes or edits, resolved in the project', () => {
    const s = state('/home/me/shop/', [tool('a', 'Write file', { file_path: 'src/cart.ts' }), tool('b', 'Edit file', { file_path: '/tmp/x.md' }), tool('c', 'Write document', { file_path: './report.docx' })])
    expect(followedFile(s, 'r1', 'a')).toBe('/home/me/shop/src/cart.ts')
    expect(followedFile(s, 'r1', 'b')).toBe('/tmp/x.md')
    expect(followedFile(s, 'r1', 'c')).toBe('/home/me/shop/report.docx')
  })

  it('ignores reads, commands, unfinished steps and unknown runs', () => {
    const s = state('/p', [tool('a', 'Read file', { file_path: 'a.ts' }), tool('b', 'Run command', { command: 'ls' }), tool('c', 'Write file', { file_path: 'a.ts' }, 'running')])
    expect(followedFile(s, 'r1', 'a')).toBeNull()
    expect(followedFile(s, 'r1', 'b')).toBeNull()
    expect(followedFile(s, 'r1', 'c')).toBeNull()
    expect(followedFile(s, 'nope', 'a')).toBeNull()
    // A relative path with no project to resolve it in.
    expect(followedFile(state(null, [tool('a', 'Write file', { file_path: 'a.ts' })]), 'r1', 'a')).toBeNull()
  })
})

describe('document previews', () => {
  it('turns page and sheet markers into headings', () => {
    expect(documentMarkdown('── Page 1 of 2 ──\nHello\n\n── Sheet "Q3" (3 rows) ──\n| a |')).toBe('#### Page 1 of 2\nHello\n\n#### Sheet "Q3" (3 rows)\n| a |')
  })
})

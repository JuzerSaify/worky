import { describe, expect, it } from 'vitest'
import { handoffPrompt } from '../src/main/agent/prompts'
import type { HistoryEntry } from '@shared/types'

const history: HistoryEntry[] = [
  { role: 'user', text: 'Add a dark mode toggle' },
  { role: 'assistant', text: 'Added the toggle in Header.tsx.', agent: 'claude', files: ['src/Header.tsx'] },
  { role: 'user', text: 'Make it remember the choice' },
  { role: 'assistant', text: 'Saved it to localStorage.', agent: 'codex', files: ['src/theme.ts'] }
]

describe('handing a chat to another agent', () => {
  it('gives an agent with no session the whole chat, with who did what', () => {
    const p = handoffPrompt('Now add a test', 'agy', false, history)
    expect(p).toMatch(/^<earlier_conversation/)
    expect(p).toContain('User: Add a dark mode toggle')
    expect(p).toContain('Claude Code: Added the toggle in Header.tsx.\n(Changed: src/Header.tsx)')
    expect(p).toContain('Codex: Saved it to localStorage.')
    expect(p.endsWith('Now add a test')).toBe(true)
  })

  it('gives an agent with a session only the turns since its last reply', () => {
    const p = handoffPrompt('Now add a test', 'claude', true, history)
    expect(p).not.toContain('Add a dark mode toggle')
    expect(p).toContain('User: Make it remember the choice')
    expect(p).toContain('Codex: Saved it to localStorage.')
  })

  it('adds nothing when the agent saw every turn', () => {
    expect(handoffPrompt('Next', 'codex', true, history)).toBe('Next')
    expect(handoffPrompt('Hello', 'claude', false, [])).toBe('Hello')
  })

  it('passes on what a stopped agent had done', () => {
    const p = handoffPrompt('Refactor the API', 'codex', false, [], { from: 'Claude Code', why: 'usage limit', text: 'Moved routes into api/ and updated 3 of 5 handlers.' })
    expect(p).toContain('<handoff from="Claude Code" reason="usage limit">')
    expect(p).toContain('updated 3 of 5 handlers')
    expect(p).toMatch(/continue from there instead of starting over/)
  })
})

describe('project instructions', () => {
  it('adds the project’s instructions to every run in it', async () => {
    const { workyInstructions } = await import('../src/main/agent/prompts')
    const plan = { provider: 'claude' as const, effort: 'medium' as const, category: 'code' as const, reason: '', browserTools: false }
    const text = workyInstructions({ mode: 'code', cwd: '/p', plan, projectInstructions: 'Use pnpm, never npm.' })
    expect(text).toContain('Project instructions from the user')
    expect(text).toContain('Use pnpm, never npm.')
    expect(workyInstructions({ mode: 'code', cwd: '/p', plan, projectInstructions: '   ' })).not.toContain('Project instructions')
  })
})

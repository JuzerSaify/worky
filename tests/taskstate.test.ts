import { describe, expect, it } from 'vitest'
import type { LoopMessage } from '@shared/agent'
import { fold, foldRange, goalFor, newTaskState, noteStep, parseCompletion, renderState, seedFrom, transcriptOf, unfinished } from '../src/main/agent/taskstate'

const todos = (...items: Array<[string, 'pending' | 'in_progress' | 'completed']>) => ({ todos: items.map(([content, status]) => ({ content, status })) })

describe('task state (c): what a long task never loses', () => {
  it('tracks the agent’s own plan, its notes and the latest steps', () => {
    const s = newTaskState('Add up the region totals')
    noteStep(s, 'TodoWrite', todos(['Collect totals', 'in_progress'], ['Write the table', 'pending']), 'Plan updated', false)
    noteStep(s, 'TaskNote', { note: 'Region 3 total is 1003' }, 'Noted', false)
    noteStep(s, 'TaskNote', { note: 'Region 3 total is 1003' }, 'Noted', false)
    noteStep(s, 'Read', { file_path: 'data/part3.txt' }, 'Part 3 …', false)
    noteStep(s, 'Bash', { command: 'cat missing' }, 'No such file', true)
    expect(s.todos.map((t) => t.status)).toEqual(['in_progress', 'pending'])
    expect(s.notes).toEqual(['Region 3 total is 1003'])
    expect(s.recent.slice(-2)).toEqual(['Read data/part3.txt: ok', 'Bash cat missing: failed (No such file)'])
    expect(unfinished(s)).toHaveLength(2)
  })

  it('shows goal, plan, notes, summary and latest steps to the model', () => {
    const s = newTaskState('GOAL-1: tidy the notes')
    noteStep(s, 'TodoWrite', todos(['Read the notes', 'completed'], ['Rewrite as a list', 'in_progress']), '', false)
    noteStep(s, 'TaskNote', { note: 'There are 12 notes' }, '', false)
    s.summary = '- Read notes.txt (12 lines)'
    s.steps = 4
    const text = renderState(s)
    for (const part of ['GOAL-1: tidy the notes', '[x] Read the notes', '[>] Rewrite as a list', '- There are 12 notes', '- Read notes.txt (12 lines)', '4 so far']) expect(text).toContain(part)
  })

  it('keeps only the newest notes and steps, so the state stays small', () => {
    const s = newTaskState('x')
    for (let i = 0; i < 60; i++) noteStep(s, 'TaskNote', { note: `fact ${i}` }, '', false)
    expect(s.notes).toHaveLength(40)
    expect(s.notes.at(-1)).toBe('fact 59')
    expect(s.recent.length).toBeLessThanOrEqual(12)
  })
})

describe('folding older steps (c)', () => {
  const step = (i: number): LoopMessage[] => [
    { role: 'assistant', content: null, tool_calls: [{ id: `c${i}`, type: 'function', function: { name: 'Read', arguments: JSON.stringify({ file_path: `f${i}` }) } }] },
    { role: 'tool', tool_call_id: `c${i}`, content: `contents of f${i}` }
  ]
  const convo = (): LoopMessage[] => [{ role: 'system', content: 'sys' }, { role: 'user', content: 'THE REQUEST' }, ...Array.from({ length: 20 }, (_, i) => step(i)).flat()]

  it('never touches the request, keeps the newest steps, and cuts between whole steps', () => {
    const m = convo()
    const range = foldRange(m, 1, 12)!
    expect(range[0]).toBe(2)
    expect(m[range[1]].role).toBe('assistant')
    expect(m.length - range[1]).toBeGreaterThanOrEqual(12)
  })

  it('has nothing to fold in a short task', () => {
    expect(foldRange(convo().slice(0, 8), 1, 12)).toBeNull()
  })

  it('replaces the folded part with one marker and keeps its summary in the state', () => {
    const m = convo()
    const s = newTaskState('THE REQUEST')
    const range = foldRange(m, 1, 12)!
    const before = m.length
    const n = fold(m, range, '- f0 to f13 read; f3 holds the key', s)
    expect(m.length).toBe(before - n + 1)
    expect(m[1]).toEqual({ role: 'user', content: 'THE REQUEST' })
    expect(m[2].role).toBe('user')
    expect(m[2].content).toMatch(/folded/)
    expect(s.summary).toContain('f3 holds the key')
    // No tool result is left without the call that asked for it.
    const calls = new Set(m.flatMap((x) => (x.role === 'assistant' ? (x.tool_calls ?? []).map((c) => c.id) : [])))
    for (const x of m) if (x.role === 'tool') expect(calls.has(x.tool_call_id)).toBe(true)
    // A second fold adds to the summary instead of replacing it.
    fold(m, foldRange(m, 1, 4)!, '- later: f14 to f17', s)
    expect(s.summary).toMatch(/f3 holds the key[\s\S]*f14 to f17/)
  })

  it('writes the folded part for the summariser, newest end first when it is long', () => {
    const text = transcriptOf(convo().slice(2), 300)
    expect(text).toMatch(/^… \(start omitted\)/)
    expect(text).toContain('contents of f19')
  })
})

describe('finishing (a)', () => {
  it('reads the completion verdict, and treats an unreadable one as done', () => {
    expect(parseCompletion('{"ok": true, "done": false, "missing": ["the index page"]}')).toEqual({ done: false, missing: ['the index page'] })
    expect(parseCompletion('{"ok": true}')).toEqual({ done: true, missing: [] })
    expect(parseCompletion('nonsense')).toEqual({ done: true, missing: [] })
  })

  it('keeps the request a short follow-up continues as the goal', () => {
    const history = [
      { role: 'user' as const, text: 'Rename the photos and make an index page' },
      { role: 'assistant' as const, text: 'I stopped at the step limit.' }
    ]
    expect(goalFor('continue', history, true)).toBe('Rename the photos and make an index page\n(Then: continue)')
    expect(goalFor('Now write a haiku', history, false)).toBe('Now write a haiku')
  })

  it('carries the plan of an unfinished task into its follow-up, and nothing from a finished one', () => {
    const open = newTaskState('x')
    noteStep(open, 'TodoWrite', todos(['Rename', 'completed'], ['Index page', 'pending']), '', false)
    noteStep(open, 'TaskNote', { note: '42 photos' }, '', false)
    expect(seedFrom(open, true)).toMatchObject({ todos: [{ content: 'Rename' }, { content: 'Index page', status: 'pending' }], notes: ['42 photos'] })
    expect(seedFrom(open, false)).toBeUndefined()
    const done = newTaskState('x')
    noteStep(done, 'TodoWrite', todos(['Rename', 'completed']), '', false)
    expect(seedFrom(done, true)).toBeUndefined()
  })
})

describe('no fixed steps (e)', () => {
  it('lets the agent rewrite its own plan, and counts it', () => {
    const s = newTaskState('Book a table')
    noteStep(s, 'TodoWrite', todos(['Open the booking site', 'in_progress'], ['Pick 7 pm', 'pending']), '', false)
    noteStep(s, 'TodoWrite', todos(['Open the booking site', 'completed'], ['Pick 7 pm', 'in_progress']), '', false)
    expect(s.replans).toBe(0)
    // 7 pm is gone: the agent changes course.
    noteStep(s, 'TodoWrite', todos(['Open the booking site', 'completed'], ['Phone the restaurant instead', 'in_progress']), '', false)
    expect(s.replans).toBe(1)
    expect(s.todos[1].content).toBe('Phone the restaurant instead')
  })
})

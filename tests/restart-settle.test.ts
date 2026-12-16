import { describe, expect, it } from 'vitest'
import { settleAfterRestart } from '../src/renderer/src/store/settle'
import type { Message, Thread } from '../src/renderer/src/store/thread-types'

const tool = (id: string, status: 'running' | 'done' | 'error', output?: string) => ({ kind: 'tool' as const, tool: { id, name: 'computer_click', status, output, startedAt: 1000 } })
const msg = (status: Message['status'], parts: Message['parts']): Message => ({ id: 'm' + Math.random(), role: 'assistant', text: '', parts, status, createdAt: 1 }) as Message
const thread = (messages: Message[], extra: Partial<Thread> = {}): Thread => ({ id: 't', title: 'T', messages, createdAt: 1, updatedAt: 1, ...extra }) as Thread

describe('chats after a restart', () => {
  it('leaves a settled chat as the same object', () => {
    const t = thread([msg('success', [tool('a', 'done')])])
    expect(settleAfterRestart(t)).toBe(t)
  })

  it('stops a run that was going and the step it was on', () => {
    const t = thread([msg('running', [tool('a', 'done'), tool('b', 'running')])], { liveState: 'working' })
    const out = settleAfterRestart(t)
    expect(out).not.toBe(t)
    expect(out.liveState).toBeUndefined()
    expect(out.messages[0].status).toBe('canceled')
    const parts = out.messages[0].parts as Array<{ kind: 'tool'; tool: { status: string; output?: string; endedAt?: number } }>
    expect(parts[0].tool.status).toBe('done')
    expect(parts[1].tool).toMatchObject({ status: 'error', output: 'Stopped when Worky closed.', endedAt: 1000 })
    // The original is untouched: the screen only refreshes for new objects.
    expect((t.messages[0].parts[1] as { tool: { status: string } }).tool.status).toBe('running')
  })

  it('copes with messages saved without parts (your own messages, from older versions)', () => {
    const you = { id: 'u', role: 'user', text: 'hi', status: 'success', createdAt: 1 } as unknown as Message
    const out = settleAfterRestart(thread([you, msg('running', [tool('b', 'running')])]))
    expect(out.messages[0]).toBe(you)
    expect(out.messages[1].status).toBe('canceled')
  })

  it('also stops a step left turning in a chat an older version already marked stopped', () => {
    const out = settleAfterRestart(thread([msg('canceled', [tool('b', 'running')])]))
    expect(out.messages[0].status).toBe('canceled')
    expect((out.messages[0].parts[0] as { tool: { status: string } }).tool.status).toBe('error')
  })
})

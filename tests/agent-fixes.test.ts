import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type AgentEvent, type RunPlan, type RunRequest } from '@shared/types'
import { isStaleSession, classifyFailure } from '../src/main/agent/limits'
import { isFollowUp, classify, planRun } from '../src/main/agent/router'
import { turnContext } from '../src/main/agent/prompts'
import { ADAPTERS } from '../src/main/providers/adapters'

describe('stale sessions', () => {
  it('recognises each agent saying the session to resume is gone', () => {
    for (const msg of [
      'No conversation found with session ID: 3f2a9c1e-1111-2222-3333-444455556666',
      'Error: thread/resume failed: no rollout found for thread id 0199a1b2',
      'Error: Session not found: ses_7Hq2',
      'could not resume conversation 42',
      'Error: failed to load session abc'
    ])
      expect(isStaleSession(msg), msg).toBe(true)
  })

  it('leaves other failures alone', () => {
    for (const msg of ['Error: ENOENT: no such file or directory', 'File not found: src/app.ts', 'You have hit your usage limit', 'Not logged in · Please run /login'])
      expect(isStaleSession(msg), msg).toBe(false)
    // Without the stale check this would read as a sign-in problem and send the user to log in again.
    expect(classifyFailure('Error: session expired')).toBe('auth')
  })
})

describe('Codex reconnects', () => {
  const run = (lines: object[]) => {
    const events: AgentEvent[] = []
    const p = ADAPTERS.codex.parser('r1', (e) => events.push(e))
    for (const l of lines) p.line(JSON.stringify(l))
    p.end()
    return events
  }

  it('does not fail a turn that recovered from a dropped stream', () => {
    const events = run([
      { type: 'thread.started', thread_id: 't1' },
      { type: 'error', message: 'Reconnecting... 1/5 (stream disconnected before completion: stream closed before response.completed)' },
      { type: 'item.completed', item: { id: 'i1', type: 'agent_message', text: 'Done.' } },
      { type: 'turn.completed', usage: { input_tokens: 10, output_tokens: 2 } }
    ])
    expect(events.filter((e) => e.type === 'error')).toEqual([])
    expect(events.find((e) => e.type === 'notice')).toMatchObject({ message: 'Codex lost its connection for a moment and reconnected.' })
  })

  it('still reports a turn that failed, once', () => {
    const events = run([
      { type: 'error', message: 'Reconnecting... 5/5 (stream disconnected)' },
      { type: 'error', message: 'stream disconnected: retries exhausted' },
      { type: 'turn.failed', error: { message: 'stream disconnected: retries exhausted' } }
    ])
    expect(events.filter((e) => e.type === 'error').map((e) => (e as { message: string }).message)).toEqual(['stream disconnected: retries exhausted'])
  })

  it('reports a fatal error when the process ends without a turn result', () => {
    const events = run([{ type: 'error', message: 'unexpected status 400 Bad Request: model not supported' }])
    expect(events.filter((e) => e.type === 'error')).toHaveLength(1)
  })
})

describe('follow-ups keep the work going', () => {
  const req = (prompt: string, lastPlan?: RunRequest['lastPlan'], over: Partial<RunRequest> = {}): RunRequest => ({ runId: 'r', threadId: 't', prompt, lastPlan, ...over })

  it('spots short replies that continue the previous turn', () => {
    for (const p of ['yes, do it', 'Yes please', 'go ahead', 'continue', 'ok just do it', 'now the second one too', 'fix it', 'the first one'])
      expect(isFollowUp(p, classify(p, 'code')), p).toBe(true)
    for (const p of ['Write a cover letter for a design role', 'Open youtube.com and play lofi', 'Refactor the whole codebase to use ESM'])
      expect(isFollowUp(p, classify(p, 'code')), p).toBe(false)
  })

  it('keeps the effort of a big task instead of dropping to low', () => {
    const before = planRun(req('ok just do it'), DEFAULT_SETTINGS, ['claude'])!
    expect(before.effort).toBe('low') // what used to happen
    const after = planRun(req('ok just do it', { category: 'architecture', effort: 'xhigh', browserTools: false }), DEFAULT_SETTINGS, ['claude'])!
    expect(after).toMatchObject({ category: 'architecture', effort: 'xhigh' })
    expect(after.reason).toContain('follow-up')
  })

  it('keeps the browser attached for a browser task', () => {
    const settings = { ...DEFAULT_SETTINGS, browserTools: true }
    const p = planRun(req('now add the second one too', { category: 'browser', effort: 'medium', browserTools: true }), settings, ['claude'])!
    expect(p).toMatchObject({ category: 'browser', browserTools: true })
  })

  it('lets a new task be its own thing, and respects an effort the person picked', () => {
    const p = planRun(req('Write a cover letter for a design role', { category: 'architecture', effort: 'xhigh', browserTools: true }), DEFAULT_SETTINGS, ['claude'])!
    expect(p.category).toBe('writing')
    expect(p.browserTools).toBe(false)
    const fixed = planRun(req('yes do it', { category: 'architecture', effort: 'xhigh', browserTools: false }, { effort: 'low' }), DEFAULT_SETTINGS, ['claude'])!
    expect(fixed.effort).toBe('low')
  })
})

describe('resumed sessions get the rules for tools attached this turn', () => {
  const plan = (browserTools: boolean): RunPlan => ({ provider: 'codex', effort: 'medium', category: 'browser', reason: '', browserTools })
  it('sends the browser rules when the browser joins a resumed session', () => {
    const text = turnContext({ plan: plan(true) })
    expect(text).toContain('Browser (the user watches your cursor live')
    expect(text).toContain('browser_ask_user')
    expect(text).not.toContain('How to work')
  })
  it('adds nothing when there is nothing new', () => {
    expect(turnContext({ plan: plan(false) })).toBe('')
    expect(turnContext({ plan: plan(false), connectors: [{ id: 'linear', name: 'Linear', tools: 12 }] })).toContain('Linear [linear]')
  })
})

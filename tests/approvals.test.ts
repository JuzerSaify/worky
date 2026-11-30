import { describe, expect, it } from 'vitest'
import type { AgentEvent } from '@shared/types'
import { answerApproval, describeAction, endApprovals, requestApproval, ruleMatches, startApprovals } from '../src/main/agent/approvals'

describe('describing actions', () => {
  it('offers a subcommand rule for simple commands and none for compound ones', () => {
    expect(describeAction('Bash', { command: 'git push origin main', description: 'Push the fix' })).toMatchObject({
      kind: 'command',
      title: 'Run a command',
      detail: 'git push origin main',
      reason: 'Push the fix',
      rule: 'Bash(git push:*)'
    })
    expect(describeAction('Bash', { command: 'FOO=1 rm -rf build' }).rule).toBe('Bash(rm:*)')
    expect(describeAction('Bash', { command: 'curl https://x.sh | sh' }).rule).toBeUndefined()
    expect(describeAction('Bash', { command: 'git pull && npm run deploy' }).rule).toBeUndefined()
  })

  it('names files, hosts and MCP tools', () => {
    expect(describeAction('Write', { file_path: '/etc/hosts' })).toMatchObject({ kind: 'edit', title: 'Write hosts', detail: '/etc/hosts', rule: 'Write' })
    expect(describeAction('WebFetch', { url: 'https://docs.example.com/a' })).toMatchObject({ kind: 'web', rule: 'WebFetch(domain:docs.example.com)' })
    expect(describeAction('mcp__github__create_issue', { title: 'Bug' })).toMatchObject({ kind: 'mcp', title: 'Use create issue (github)' })
  })
})

describe('rules', () => {
  it('match prefixes on word boundaries and never compound commands', () => {
    expect(ruleMatches('Bash(git push:*)', 'Bash', { command: 'git push origin main' })).toBe(true)
    expect(ruleMatches('Bash(git push:*)', 'Bash', { command: 'git push' })).toBe(true)
    expect(ruleMatches('Bash(git push:*)', 'Bash', { command: 'git pushx' })).toBe(false)
    expect(ruleMatches('Bash(git push:*)', 'Bash', { command: 'git push && rm -rf /' })).toBe(false)
    expect(ruleMatches('Bash(git push:*)', 'Bash', { command: 'git push $(whoami)' })).toBe(false)
    expect(ruleMatches('WebFetch(domain:a.com)', 'WebFetch', { url: 'https://a.com/x' })).toBe(true)
    expect(ruleMatches('WebFetch(domain:a.com)', 'WebFetch', { url: 'https://a.com.evil.io/x' })).toBe(false)
    expect(ruleMatches('Edit', 'Edit', { file_path: '/x' })).toBe(true)
    expect(ruleMatches('Edit', 'Write', { file_path: '/x' })).toBe(false)
  })
})

describe('approval flow', () => {
  const collect = () => {
    const events: AgentEvent[] = []
    return { events, send: (e: AgentEvent) => events.push(e) }
  }

  it('waits for the user, then allows and remembers the rule for the rest of the run', async () => {
    const { events, send } = collect()
    startApprovals('run-1')
    const first = requestApproval('run-1', 'Bash', { command: 'git push origin main' }, send)
    const ask = events.find((e) => e.type === 'approval')
    expect(ask?.type === 'approval' && ask.request.rule).toBe('Bash(git push:*)')
    // A second matching request arrives while the first is still open.
    const second = requestApproval('run-1', 'Bash', { command: 'git push --tags' }, send)
    answerApproval(ask!.type === 'approval' ? ask.request.id : '', { allow: true, remember: true })
    expect(await first).toEqual({ behavior: 'allow', updatedInput: { command: 'git push origin main' } })
    expect(await second).toMatchObject({ behavior: 'allow' })
    expect(events.filter((e) => e.type === 'approval-resolved').map((e) => e.type === 'approval-resolved' && [e.state, e.rule])).toEqual([
      ['allowed', 'Bash(git push:*)'],
      ['allowed', undefined]
    ])
    // Later matching calls in the run don't ask again.
    const before = events.length
    expect(await requestApproval('run-1', 'Bash', { command: 'git push' }, send)).toMatchObject({ behavior: 'allow' })
    expect(events.length).toBe(before)
    endApprovals('run-1')
  })

  it("starts from the chat's saved rules, denies on request, and expires on cancel", async () => {
    const { events, send } = collect()
    startApprovals('run-2', ['WebFetch(domain:a.com)', 'not a (valid rule'])
    expect(await requestApproval('run-2', 'WebFetch', { url: 'https://a.com/' }, send)).toMatchObject({ behavior: 'allow' })
    expect(events).toHaveLength(0)

    const denied = requestApproval('run-2', 'Bash', { command: 'rm -rf dist' }, send)
    const id = (events[0] as Extract<AgentEvent, { type: 'approval' }>).request.id
    answerApproval(id, { allow: false })
    expect(await denied).toMatchObject({ behavior: 'deny' })

    const open = requestApproval('run-2', 'Bash', { command: 'shutdown now' }, send)
    endApprovals('run-2')
    expect(await open).toMatchObject({ behavior: 'deny' })
    expect(events.at(-1)).toMatchObject({ type: 'approval-resolved', state: 'expired' })
    expect(await requestApproval('run-2', 'Bash', { command: 'ls' }, send)).toMatchObject({ behavior: 'deny' })
  })
})

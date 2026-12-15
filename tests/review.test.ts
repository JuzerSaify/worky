import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { AgentEvent } from '@shared/types'
import { runNative, type NativeContext } from '../src/main/agent/native'
import type { PromptResult } from '../src/main/agent/approvals'
import { answerApproval, describeAction, endApprovals, requestApproval, ruleMatches, startApprovals } from '../src/main/agent/approvals'

function setup(answer: PromptResult) {
  const cwd = mkdtempSync(join(tmpdir(), 'worky-review-'))
  const asked: Array<{ tool: string; input: Record<string, unknown> }> = []
  const ctx: NativeContext = {
    cwd,
    autonomy: 'full',
    approvals: false,
    signal: new AbortController().signal,
    approve: async (tool, input) => {
      asked.push({ tool, input })
      return answer
    },
    readFiles: new Set(),
    reviewEdits: true
  }
  return { cwd, ctx, asked }
}

const allow: PromptResult = { behavior: 'allow', updatedInput: {} }

describe('review before apply', () => {
  it('shows an edit as a diff and makes it only after Apply', async () => {
    const { cwd, ctx, asked } = setup(allow)
    writeFileSync(join(cwd, 'a.ts'), 'const a = 1\nconst b = 2\n')
    const r = await runNative(ctx, 'Edit', { file_path: 'a.ts', old_string: 'const b = 2', new_string: 'const b = 3' })
    expect(r.error).toBeFalsy()
    expect(asked).toHaveLength(1)
    expect(asked[0].tool).toBe('Edit')
    expect(asked[0].input).toMatchObject({ additions: 1, deletions: 1, newFile: false })
    expect(String(asked[0].input.diff)).toContain('-const b = 2')
    expect(String(asked[0].input.diff)).toContain('+const b = 3')
    expect(readFileSync(join(cwd, 'a.ts'), 'utf8')).toBe('const a = 1\nconst b = 3\n')
  })

  it('leaves the file alone on Skip and passes the note back to the agent', async () => {
    const { cwd, ctx } = setup({ behavior: 'deny', message: 'The user said no to this, and said: "use let".' })
    writeFileSync(join(cwd, 'a.ts'), 'const a = 1\n')
    const r = await runNative(ctx, 'Write', { file_path: 'a.ts', content: 'var a = 1\n' })
    expect(r.error).toBe(true)
    expect(r.text).toContain('use let')
    expect(r.text).toContain('was not made')
    expect(readFileSync(join(cwd, 'a.ts'), 'utf8')).toBe('const a = 1\n')
  })

  it('marks new files and does not ask when nothing would change', async () => {
    const { cwd, ctx, asked } = setup(allow)
    await runNative(ctx, 'Write', { file_path: 'new.md', content: '# Hi\n' })
    expect(asked[0].input).toMatchObject({ newFile: true, additions: 1, deletions: 0 })
    expect(existsSync(join(cwd, 'new.md'))).toBe(true)
    const same = await runNative(ctx, 'Write', { file_path: 'new.md', content: '# Hi\n' })
    expect(same.text).toContain('already has exactly this content')
    expect(asked).toHaveLength(1)
  })

  it("lets an edit that can't apply report itself without asking first", async () => {
    const { cwd, ctx, asked } = setup(allow)
    writeFileSync(join(cwd, 'a.ts'), 'const a = 1\n')
    const r = await runNative(ctx, 'Edit', { file_path: 'a.ts', old_string: 'nothing like this at all', new_string: 'x' })
    expect(r.error).toBe(true)
    expect(asked).toHaveLength(0)
  })

  it('never asks in Read only mode, and never reviews when it is off', async () => {
    const ro = setup(allow)
    ro.ctx.autonomy = 'readonly'
    expect((await runNative(ro.ctx, 'Write', { file_path: 'x.txt', content: 'x' })).error).toBe(true)
    expect(ro.asked).toHaveLength(0)
    const off = setup(allow)
    off.ctx.reviewEdits = false
    await runNative(off.ctx, 'Write', { file_path: 'x.txt', content: 'x' })
    expect(off.asked).toHaveLength(0)
    expect(readFileSync(join(off.cwd, 'x.txt'), 'utf8')).toBe('x')
  })
})

describe('review cards and rules', () => {
  it('describes a reviewed change with its diff, and Apply all covers every kind of file change', () => {
    const d = describeAction('Write', { file_path: '/p/new.md', diff: '@@ -0,0 +1 @@\n+# Hi', additions: 1, deletions: 0, newFile: true })
    expect(d).toMatchObject({ kind: 'edit', title: 'Create new.md', diff: '@@ -0,0 +1 @@\n+# Hi', additions: 1, newFile: true, rule: 'Files', ruleLabel: 'Apply all changes in this chat' })
    expect(describeAction('Edit', { file_path: '/p/a.ts', diff: '' }).title).toBe('Edit a.ts')
    expect(describeAction('Write', { file_path: '/p/a.ts', diff: '', newFile: false }).title).toBe('Replace a.ts')
    for (const tool of ['Edit', 'Write', 'WriteDocument']) expect(ruleMatches('Files', tool, { file_path: '/x' })).toBe(true)
    expect(ruleMatches('Files', 'Bash', { command: 'ls' })).toBe(false)
    expect(ruleMatches('Files(x)', 'Edit', { file_path: '/x' })).toBe(false)
  })

  it('hands a Skip note to the agent and records it on the card', async () => {
    const events: AgentEvent[] = []
    startApprovals('run-r')
    const pending = requestApproval('run-r', 'Edit', { file_path: '/p/a.ts', diff: '' }, (e) => events.push(e))
    const id = (events[0] as Extract<AgentEvent, { type: 'approval' }>).request.id
    answerApproval(id, { allow: false, note: 'Keep the old name' })
    const r = await pending
    expect(r.behavior).toBe('deny')
    expect(r.behavior === 'deny' && r.message).toContain('Keep the old name')
    expect(events.at(-1)).toMatchObject({ type: 'approval-resolved', state: 'denied', note: 'Keep the old name' })
    endApprovals('run-r')
  })
})

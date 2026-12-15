import { describe, expect, it } from 'vitest'
import type { HistoryEntry, RunPlan } from '@shared/types'
import { explicitMemory, findDuplicate, looksSensitive, memoryLines, type MemoryItem } from '@shared/memory'
import { activeSkills, parseSkill, skillPath, type SkillInfo } from '@shared/skills'
import { factsFromFiles } from '../src/main/agent/context'
import { historyMessages, workyInstructions } from '../src/main/agent/prompts'

const item = (text: string, updatedAt = 1, over: Partial<MemoryItem> = {}): MemoryItem => ({ id: text, text, createdAt: updatedAt, updatedAt, source: 'user', ...over })

describe('memory', () => {
  it('saves what the person explicitly asks to remember, in the right place', () => {
    expect(explicitMemory('Remember that I use pnpm, never npm', false)).toEqual({ text: 'I use pnpm, never npm', scope: 'global' })
    expect(explicitMemory('From now on, keep replies short', true)).toEqual({ text: 'Keep replies short', scope: 'global' })
    expect(explicitMemory('Remember: this repo deploys from the release branch', false)?.scope).toBe('project')
    expect(explicitMemory('note that tests live next to the source files', true)?.scope).toBe('project')
  })

  it('leaves ordinary tasks and secrets alone', () => {
    expect(explicitMemory('Remember to run the tests after this change', true)).toBeNull()
    expect(explicitMemory('Fix the login bug', true)).toBeNull()
    expect(explicitMemory('remember my api key is sk-abcdefghijklmnop1234', false)).toBeNull()
    expect(explicitMemory('Remember to always run the linter before committing', true)?.scope).toBe('project')
    expect(looksSensitive('password: hunter2')).toBe(true)
    expect(looksSensitive('I prefer tabs')).toBe(false)
  })

  it('spots a repeat instead of saving it twice', () => {
    const list = [item('Uses pnpm for every project')]
    expect(findDuplicate(list, 'uses pnpm for every project.')).toBe(list[0])
    expect(findDuplicate(list, 'Prefers dark mode')).toBeUndefined()
  })

  it('puts the newest memories first and stays within its budget', () => {
    const lines = memoryLines([item('old fact', 1), item('new fact', 3), item('middle fact', 2)], 30)
    expect(lines).toEqual(['- new fact', '- middle fact'])
  })

  it('tells agents what it remembers and how to save more', () => {
    const plan: RunPlan = { provider: 'deepseek', effort: 'medium', category: 'code', reason: '', browserTools: false }
    const text = workyInstructions({ mode: 'code', cwd: '/w', plan, memory: { global: ['- Uses pnpm'], project: ['- Deploys from release'] }, canRemember: true })
    expect(text).toContain('About the user:\n- Uses pnpm')
    expect(text).toContain('About this project:\n- Deploys from release')
    expect(text).toContain('worky_remember')
  })
})

describe('skills', () => {
  it('reads name and description from SKILL.md front matter', () => {
    const md = '---\nname: release-notes\ndescription: >\n  Write release notes\n  from merged PRs\n---\n# Steps'
    expect(parseSkill(md, 'folder')).toEqual({ name: 'release-notes', description: 'Write release notes from merged PRs' })
    expect(parseSkill('# Title\nDo the thing well.', 'my-skill')).toEqual({ name: 'my-skill', description: 'Do the thing well.' })
  })

  it('uses skills written for any agent, once each, minus the ones turned off', () => {
    const s = (name: string, source: SkillInfo['source']): SkillInfo => ({ name, description: '', path: `/h/.${source}/skills/${name}/SKILL.md`, source, scope: 'user' })
    const all = [s('a', 'claude'), s('b', 'codex'), s('c', 'agents'), s('A', 'gemini')]
    expect(activeSkills(all).map((x) => x.name)).toEqual(['a', 'b', 'c'])
    expect(activeSkills(all, [all[0].path]).map((x) => x.name)).toEqual(['b', 'c', 'A'])
  })
})

describe('project context', () => {
  it('gives agents the stack, commands and notes they would otherwise go looking for', () => {
    const files: Record<string, string> = {
      'package.json': JSON.stringify({ scripts: { dev: 'vite', test: 'vitest', build: 'tsc' }, dependencies: { react: '1' }, devDependencies: { vitest: '1' } }),
      'pnpm-lock.yaml': '',
      'tsconfig.json': '{}',
      'AGENTS.md': '# notes',
      'CLAUDE.md': '# notes'
    }
    const facts = factsFromFiles((f) => f in files, (f) => files[f] ?? null)
    expect(facts).toContain('Stack: TypeScript, react, vitest')
    expect(facts).toContain('Package manager: pnpm')
    expect(facts).toContain('Commands: pnpm run dev, pnpm run build, pnpm test')
    expect(facts.find((f) => f.startsWith('Project notes'))).toMatch(/AGENTS\.md.*CLAUDE\.md/)
  })
})

describe('chat history', () => {
  const h = (role: 'user' | 'assistant', text: string, over: Partial<HistoryEntry> = {}): HistoryEntry => ({ role, text, ...over })

  it('replays the chat as alternating turns, starting with the user', () => {
    const msgs = historyMessages([h('assistant', 'Welcome!'), h('user', 'one'), h('user', 'two'), h('assistant', 'reply', { files: ['src/a.ts'] })])
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant'])
    expect(msgs[0].content).toBe('one\n\ntwo')
    expect(msgs[1].content).toContain('Files changed in that turn: src/a.ts')
  })

  it('keeps recent turns whole, shortens old ones and drops the oldest past the budget', () => {
    const long = 'x'.repeat(5000)
    const many = Array.from({ length: 10 }, (_, i) => [h('user', `q${i} ${long}`), h('assistant', `a${i}`)]).flat()
    const msgs = historyMessages(many, 12_000)
    expect(msgs.at(-1)!.content).toBe('a9')
    expect(msgs.some((m) => String(m.content).startsWith('q0'))).toBe(false)
    const shortened = historyMessages(many, 1_000_000)
    expect(String(shortened[0].content)).toContain('(shortened)')
  })

  it('never leaves the chat ending on an unanswered user turn', () => {
    expect(historyMessages([h('user', 'hello')]).map((m) => m.role)).toEqual(['user', 'assistant'])
  })
})

describe('skill paths', () => {
  it('shows where a skill lives the way people write it', () => {
    expect(skillPath({ path: '/home/me/.agents/skills/a/SKILL.md', scope: 'user' })).toBe('~/.agents/skills/a/SKILL.md')
    expect(skillPath({ path: 'C:\\Users\\me\\code\\app\\.claude\\skills\\b\\SKILL.md', scope: 'project' })).toBe('.claude/skills/b/SKILL.md')
  })
})

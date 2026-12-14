import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type ProviderId, type RunRequest, type Settings } from '@shared/types'
import { classify, effortForScore, planRun } from '../src/main/agent/router'

const ALL: ProviderId[] = ['claude', 'codex', 'agy', 'opencode']
const req = (prompt: string, over: Partial<RunRequest> = {}): RunRequest => ({ runId: 'r', threadId: 't', prompt, workMode: 'code', ...over })
const settings = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...over })

describe('task classification', () => {
  it.each([
    ['What does HTTP 418 mean?', 'quick'],
    ['Fix the failing login test, it throws undefined is not a function', 'debug'],
    ['Refactor the entire codebase to use the new auth module', 'architecture'],
    ['Add a dark mode toggle component to the settings page in React', 'code'],
    ['Go to github.com and star the worky repo', 'browser'],
    ['Research the best note-taking apps and compare pros and cons', 'research'],
    ['Write a friendly email to my landlord about the broken heater', 'writing'],
    ['Organize my downloads folder by file type', 'files']
  ])('%s → %s', (prompt, category) => {
    expect(classify(prompt, prompt.includes('email') || prompt.includes('downloads') || prompt.includes('Research') ? 'cowork' : 'code').category).toBe(category)
  })

  it('scores light-touch work lower and multi-step, high-bar work higher', () => {
    const light = classify('quick typo fix in README', 'code').score
    const heavy = classify('Carefully migrate the database schema. Then update the API. Finally add tests.', 'code').score
    expect(light).toBeLessThan(heavy)
  })
})

describe('effort', () => {
  it('maps scores to levels and never picks max on its own', () => {
    expect([0, 1, 2, 3, 4, 5, 6, 10].map(effortForScore)).toEqual(['low', 'low', 'medium', 'medium', 'high', 'high', 'xhigh', 'xhigh'])
  })

  it('clamps to what the chosen agent supports', () => {
    const plan = planRun(req('Fix the bug'), settings({ defaultProvider: 'codex', effort: 'max' }), ALL)!
    expect(plan.provider).toBe('codex')
    expect(plan.effort).toBe('xhigh')
  })
})

describe('routing', () => {
  it('honours an explicit choice', () => {
    expect(planRun(req('Explain this function'), settings({ defaultProvider: 'opencode' }), ALL)!.provider).toBe('opencode')
  })

  it('keeps a conversation on its agent for context', () => {
    expect(planRun(req('Now add tests', { lastProvider: 'agy' }), settings(), ALL)!.provider).toBe('agy')
  })

  it('moves a browser task off an agent that cannot drive the browser', () => {
    const plan = planRun(req('Open github.com and check the issues', { lastProvider: 'agy' }), settings(), ALL)!
    expect(plan.provider).not.toBe('agy')
    expect(plan.browserTools).toBe(true)
  })

  it('falls back when the requested agent is unavailable and says why', () => {
    const plan = planRun(req('Fix the bug'), settings({ defaultProvider: 'claude' }), ['codex', 'agy'])!
    expect(plan.provider).toBe('codex')
    expect(plan.reason).toMatch(/Claude Code isn't available/)
  })

  it('skips agents already tried in this run', () => {
    expect(planRun(req('Fix the failing test'), settings(), ALL, ['codex'])!.provider).toBe('claude')
    expect(planRun(req('Fix the failing test'), settings(), ['codex'], ['codex'])).toBeNull()
  })

  it('attaches browser tools only when the task needs the web', () => {
    expect(planRun(req('Refactor the parser module'), settings(), ALL)!.browserTools).toBe(false)
    expect(planRun(req('Check the UI renders on localhost:3000'), settings(), ALL)!.browserTools).toBe(true)
  })
})

describe('web detection', () => {
  it('treats bare domains as web tasks but not file names', () => {
    expect(classify('open github.com and check the issues', 'code').category).toBe('browser')
    expect(classify('compare prices on amazon.in', 'cowork').category).toBe('browser')
    expect(classify('fix the type error in app.ts', 'code').category).not.toBe('browser')
    expect(classify('bump the version in package.json', 'code').category).not.toBe('browser')
  })
})

describe('smarter Auto', () => {
  it('treats a refactor of one function as code, and a whole-system refactor as architecture', () => {
    expect(classify('Refactor this function to use async/await', 'code').category).toBe('code')
    expect(classify('Refactor the whole app to the new router', 'code').category).toBe('architecture')
  })

  it('treats a short question about this repo as a code question in a project', () => {
    expect(classify('How does auth work in this repo?', 'code').category).toBe('code')
    expect(classify('What does HTTP 418 mean?', 'code').category).toBe('quick')
  })

  it('picks a light Claude model for quick answers and the strongest for architecture', () => {
    const s = settings({ defaultProvider: 'auto', effort: 'auto' })
    const quick = planRun(req('What does HTTP 418 mean?', { workMode: 'cowork' }), s, ['claude'])!
    expect(quick.model).toBe('haiku')
    expect(quick.autoModel).toBe(true)
    const arch = planRun(req('Migrate the entire codebase to a monorepo, carefully'), s, ['claude'])!
    expect(arch.model).toBe('opus')
  })

  it('never overrides a model you picked, an agent you picked, or after a model was refused', () => {
    const pinned = settings({ defaultProvider: 'auto', effort: 'auto' })
    pinned.providers = { ...pinned.providers, claude: { ...pinned.providers.claude, model: 'sonnet' } }
    expect(planRun(req('Migrate the entire codebase to a monorepo'), pinned, ['claude'])!.model).toBe('sonnet')
    const picked = planRun(req('Migrate the entire codebase to a monorepo'), settings({ defaultProvider: 'claude' }), ['claude'])!
    expect(picked.model).toBeUndefined()
    const refused = planRun(req('Migrate the entire codebase to a monorepo'), settings({ defaultProvider: 'auto' }), ['claude'], [], undefined, { tierModels: false })!
    expect(refused.model).toBeUndefined()
  })

  it("doesn't send images to an agent that can't see them", () => {
    const plan = planRun(req('What is in this picture?', { workMode: 'cowork', images: ['/tmp/a.png'] }), settings({ defaultProvider: 'auto' }), ['deepseek', 'claude'])!
    expect(plan.provider).toBe('claude')
  })

  it('tries another agent first when the best one just failed at this kind of work', () => {
    const plan = planRun(req('Add a settings page component in React'), settings({ defaultProvider: 'auto' }), ['claude', 'codex'], [], undefined, {
      failed: (p, c) => p === 'claude' && c === 'code'
    })!
    expect(plan.provider).toBe('codex')
    expect(plan.reason).toContain('just failed')
  })
})

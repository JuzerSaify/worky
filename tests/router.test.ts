import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type RunRequest, type Settings } from '@shared/types'
import { classify, effortForScore, planTask } from '../src/main/agent/router'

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
})

describe('planning a task', () => {
  it('answers quick questions fast and thinks hard about architecture', () => {
    const quick = planTask(req('What does HTTP 418 mean?', { workMode: 'cowork' }), settings())
    expect(quick.provider).toBe('deepseek')
    expect(quick.model).toBe('deepseek-flash')
    expect(quick.thinking).toBe('off')
    const arch = planTask(req('Migrate the entire codebase to a monorepo, carefully. Then update CI. Finally add tests.'), settings())
    expect(arch.model).toBe('deepseek-flash')
    expect(arch.thinking).toBe('high')
    expect(['high', 'xhigh']).toContain(arch.effort)
  })

  it('honours the effort and model the person set', () => {
    expect(planTask(req('What does HTTP 418 mean?'), settings({ effort: 'max' })).effort).toBe('max')
    expect(planTask(req('What does HTTP 418 mean?'), settings({ effort: 'max' })).model).toBe('deepseek-v4-pro')
    expect(planTask(req('What does HTTP 418 mean?'), settings({ effort: 'max' })).thinking).toBe('max')
    const pinned = settings({ deepseek: { ...DEFAULT_SETTINGS.deepseek, model: 'deepseek-flash' } })
    expect(planTask(req('Migrate the entire codebase to a monorepo, carefully'), settings({ effort: 'max', deepseek: pinned.deepseek })).model).toBe('deepseek-flash')
  })

  it('says why, in plain words', () => {
    expect(planTask(req('Fix the failing login test, it throws undefined is not a function'), settings()).reason).toMatch(/^Debugging task · DeepSeek/)
  })

  it('attaches browser tools only when the task needs the web', () => {
    expect(planTask(req('Refactor the parser module'), settings()).browserTools).toBe(false)
    expect(planTask(req('Check the UI renders on localhost:3000'), settings()).browserTools).toBe(true)
    expect(planTask(req('Check the UI renders on localhost:3000'), settings({ browserTools: false })).browserTools).toBe(false)
  })

  it('keeps the effort and tools of the task a follow-up continues', () => {
    const first = planTask(req('Open github.com and check the open issues on the worky repo'), settings())
    const next = planTask(req('yes, go ahead', { lastPlan: first }), settings())
    expect(next.browserTools).toBe(true)
    expect(next.category).toBe(first.category)
    expect(next.reason).toMatch(/^Continuing/)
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
})

describe('browser tasks', () => {
  it('marks which browser tools only read', async () => {
    const { annotate, BROWSER_TOOLS } = await import('../src/main/browser/controller')
    const tools = annotate(BROWSER_TOOLS)
    expect(tools.find((t) => t.name === 'browser_snapshot')?.annotations).toMatchObject({ readOnlyHint: true })
    expect(tools.find((t) => t.name === 'browser_click')?.annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
  })

  it('tells the agent to do the steps in the browser and hand over sign-ins, or to use WebFetch without it', async () => {
    const { workyInstructions } = await import('../src/main/agent/prompts')
    const web = planTask(req('Go to github.com and star the worky repo'), settings())
    expect(workyInstructions({ mode: 'cowork', cwd: '/w', plan: web })).toMatch(/browser_ask_user/)
    const plain = planTask(req('Refactor the parser module'), settings())
    expect(workyInstructions({ mode: 'code', cwd: '/w', plan: plain })).toMatch(/WebFetch/)
  })

  it('briefs the agent to stay truthful', async () => {
    const { workyInstructions } = await import('../src/main/agent/prompts')
    const text = workyInstructions({ mode: 'code', cwd: '/w', plan: planTask(req('Fix the bug'), settings()) })
    expect(text).toMatch(/Truthfulness/)
  })
})

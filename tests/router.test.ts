import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type RunRequest, type Settings } from '@shared/types'
import { classify, planTask } from '../src/main/agent/router'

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

describe('planning a task', () => {
  it('uses the one effort level the person chose, never a guess', () => {
    // The default is Medium for everything: a quick question and an architecture task alike.
    const quick = planTask(req('What does HTTP 418 mean?', { workMode: 'cowork' }), settings())
    const arch = planTask(req('Migrate the entire codebase to a monorepo, carefully. Then update CI. Finally add tests.'), settings())
    for (const p of [quick, arch]) expect([p.provider, p.effort, p.model, p.thinking]).toEqual(['deepseek', 'medium', 'deepseek-flash', 'low'])
  })

  it.each([
    ['low', 'deepseek-flash', 'off'],
    ['medium', 'deepseek-flash', 'low'],
    ['high', 'deepseek-flash', 'high'],
    ['xhigh', 'deepseek-v4-pro', 'high'],
    ['max', 'deepseek-v4-pro', 'max']
  ] as const)('%s sends %s with thinking %s', (effort, model, thinking) => {
    const p = planTask(req('Refactor the parser module'), settings({ effort }))
    expect([p.effort, p.model, p.thinking]).toEqual([effort, model, thinking])
    // A run's own override wins over the setting.
    expect(planTask(req('Refactor the parser module', { effort }), settings({ effort: 'low' })).model).toBe(model)
  })

  it('keeps computer use on Flash at every level, at the same thinking', () => {
    for (const effort of ['xhigh', 'max'] as const) {
      const p = planTask(req('Open Notepad and type hello', { workMode: 'cowork' }), settings({ effort }))
      expect(p.computerUse).toBe(true)
      expect(p.model).toBe('deepseek-flash')
      expect(p.thinking).toBe(effort === 'max' ? 'max' : 'high')
    }
  })

  it('says why, in plain words', () => {
    expect(planTask(req('Fix the failing login test, it throws undefined is not a function'), settings()).reason).toBe('Debugging task · DeepSeek Flash · Medium effort, thinking low.')
    expect(planTask(req('Fix the typo', { effort: 'low' }), settings()).reason).toMatch(/Low effort, no thinking\.$/)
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

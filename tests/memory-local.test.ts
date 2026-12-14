import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type ProviderId, type RunPlan } from '@shared/types'
import { explicitMemory, findDuplicate, looksSensitive, memoryLines, type MemoryItem } from '@shared/memory'
import { nativeAgents, parseSkill, skillPath, skillsForAgent, type SkillInfo } from '@shared/skills'
import {
  agentsForServer,
  localModelId,
  localModelOptions,
  parseLmStudioModels,
  parseLocalModelId,
  parseOllamaShow,
  parseOllamaTags,
  type LocalServer
} from '@shared/local'
import { factsFromFiles } from '../src/main/agent/context'
import { ADAPTERS, claudeLocalEnv, opencodeLocalConfig, type AdapterContext } from '../src/main/providers/adapters'
import { planRun } from '../src/main/agent/router'
import { handoffPrompt, workyInstructions } from '../src/main/agent/prompts'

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
    const plan: RunPlan = { provider: 'codex', effort: 'medium', category: 'code', reason: '', browserTools: false }
    const text = workyInstructions({ mode: 'code', cwd: '/w', plan, memory: { global: ['- Uses pnpm'], project: ['- Deploys from release'] }, canRemember: true, workyTools: true })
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

  it('lists for each agent only the skills it does not load itself, minus the ones turned off', () => {
    const s = (name: string, source: SkillInfo['source']): SkillInfo => ({ name, description: '', path: `/h/.${source}/skills/${name}/SKILL.md`, source, scope: 'user' })
    const all = [s('a', 'claude'), s('b', 'codex'), s('c', 'agents'), s('d', 'gemini')]
    expect(skillsForAgent(all, 'claude').map((x) => x.name)).toEqual(['b', 'c', 'd'])
    expect(skillsForAgent(all, 'codex').map((x) => x.name)).toEqual(['a', 'd'])
    expect(skillsForAgent(all, 'agy', [all[0].path]).map((x) => x.name)).toEqual(['b'])
    expect(nativeAgents('claude')).toEqual(['claude', 'opencode'])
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
    const facts = factsFromFiles((f) => f in files, (f) => files[f] ?? null, 'claude')
    expect(facts).toContain('Stack: TypeScript, react, vitest')
    expect(facts).toContain('Package manager: pnpm')
    expect(facts).toContain('Commands: pnpm run dev, pnpm run build, pnpm test')
    // Claude Code reads CLAUDE.md itself; AGENTS.md is new to it.
    expect(facts.find((f) => f.startsWith('Project notes'))).toBe('Project notes to read first: AGENTS.md (conventions written for other agents)')
  })
})

const ollama = (version: string, models = parseOllamaTags({ models: [{ name: 'qwen3-coder:30b', size: 18e9, details: { parameter_size: '30.5B', quantization_level: 'Q4_K_M' } }] })): LocalServer => ({
  server: 'ollama',
  url: 'http://127.0.0.1:11434',
  running: true,
  version,
  models
})

describe('local models', () => {
  it('reads what Ollama and LM Studio have, leaving out embedding models', () => {
    const tags = parseOllamaTags({ models: [{ name: 'llama3.2:3b', details: { parameter_size: '3.2B' } }, { name: 'nomic-embed-text:latest', details: { family: 'nomic-bert' } }] })
    expect(tags.map((m) => m.id)).toEqual(['local:ollama:llama3.2:3b'])
    const lm = parseLmStudioModels({
      data: [
        { id: 'qwen2.5-vl-7b', type: 'vlm', quantization: 'Q4_K_M', max_context_length: 32768, capabilities: ['tool_use'] },
        { id: 'text-embedding-nomic', type: 'embeddings' }
      ]
    })
    expect(lm).toEqual([{ id: 'local:lmstudio:qwen2.5-vl-7b', server: 'lmstudio', name: 'qwen2.5-vl-7b', quant: 'Q4_K_M', tools: true, vision: true, context: 32768 }])
    expect(parseOllamaShow({ capabilities: ['completion', 'tools'], model_info: { 'qwen3moe.context_length': 262144 } })).toEqual({ tools: true, vision: false, context: 262144 })
  })

  it('round-trips model ids, including names with colons', () => {
    expect(parseLocalModelId(localModelId('ollama', 'qwen3-coder:30b'))).toEqual({ server: 'ollama', name: 'qwen3-coder:30b' })
    expect(parseLocalModelId('gpt-5.5')).toBeNull()
  })

  it('offers Claude Code only on Ollama with the Anthropic API, and never a model without tool calls', () => {
    expect(agentsForServer(ollama('0.13.5'))).toEqual(['opencode', 'codex'])
    expect(agentsForServer(ollama('0.15.2'))).toEqual(['opencode', 'codex', 'claude'])
    expect(agentsForServer({ ...ollama('0.15.2'), running: false })).toEqual([])
    const noTools = ollama('0.15.2', [{ id: 'local:ollama:gemma:2b', server: 'ollama', name: 'gemma:2b', tools: false }])
    expect(localModelOptions([noTools], 'opencode')).toEqual([])
    const opts = localModelOptions([ollama('0.15.2')], 'claude')
    expect(opts[0]).toMatchObject({ id: 'local:ollama:qwen3-coder:30b', label: 'qwen3-coder:30b', description: 'Ollama · 30.5B · Q4_K_M', efforts: [], local: 'ollama' })
  })

  const local = { server: 'ollama' as const, name: 'qwen3-coder:30b', url: 'http://127.0.0.1:11434' }
  const ctx = (provider: ProviderId, over: Partial<AdapterContext> = {}): AdapterContext => ({
    runId: 'r1',
    prompt: 'hi',
    instructions: 'brief',
    foldInstructions: false,
    plan: { provider, effort: 'high', category: 'quick', reason: '', browserTools: false, model: 'local:ollama:qwen3-coder:30b' },
    cwd: '/work',
    autonomy: 'balanced',
    argsSafe: true,
    local,
    ...over
  })

  it('points Claude Code at Ollama for every model slot', () => {
    const inv = ADAPTERS.claude.build(ctx('claude'))
    expect(inv.args).toEqual(expect.arrayContaining(['--model', 'qwen3-coder:30b']))
    expect(inv.args).not.toContain('--effort')
    expect(inv.env).toMatchObject(claudeLocalEnv(local))
    expect(inv.env).toMatchObject({ ANTHROPIC_BASE_URL: 'http://127.0.0.1:11434', ANTHROPIC_API_KEY: '', ANTHROPIC_DEFAULT_HAIKU_MODEL: 'qwen3-coder:30b' })
  })

  it("runs Codex in its open-source mode against the local server", () => {
    const inv = ADAPTERS.codex.build(ctx('codex'))
    const i = inv.args.indexOf('--oss')
    expect(inv.args.slice(i, i + 5)).toEqual(['--oss', '--local-provider', 'ollama', '-m', 'qwen3-coder:30b'])
    expect(inv.args.join(' ')).not.toContain('model_reasoning_effort')
    expect(inv.env).toBeUndefined()
    const custom = ADAPTERS.codex.build(ctx('codex', { local: { ...local, url: 'http://10.0.0.5:11434' } }))
    expect(custom.env).toEqual({ CODEX_OSS_BASE_URL: 'http://10.0.0.5:11434/v1' })
  })

  it('gives OpenCode the server as an OpenAI-compatible provider', () => {
    const inv = ADAPTERS.opencode.build(ctx('opencode', { flags: ['--variant', '--model'] }))
    expect(inv.args).toEqual(expect.arrayContaining(['-m', 'ollama/qwen3-coder:30b']))
    expect(inv.args).not.toContain('--variant')
    const config = JSON.parse(inv.env!.OPENCODE_CONFIG_CONTENT)
    expect(config).toEqual(opencodeLocalConfig(local))
    expect(config.provider.ollama.options.baseURL).toBe('http://127.0.0.1:11434/v1')
  })

  const quick = { model: 'local:ollama:qwen3-coder:30b', label: 'qwen3-coder:30b', agents: ['opencode', 'codex'] as ProviderId[] }

  it('answers quick questions on Auto with the local model when one is set', () => {
    const p = planRun({ runId: 'r', threadId: 't', prompt: 'what does HTTP 418 mean?' }, DEFAULT_SETTINGS, ['claude', 'codex'], [], undefined, { local: quick })!
    expect(p).toMatchObject({ provider: 'codex', model: quick.model })
    expect(p.reason).toContain('on your computer')
  })

  it('keeps real work, web tasks, picked agents and long chats on the cloud models', () => {
    const run = (prompt: string, over: object = {}, settings = DEFAULT_SETTINGS) => planRun({ runId: 'r', threadId: 't', prompt, ...over }, settings, ['claude', 'codex'], [], undefined, { local: quick })!
    // Auto may pick a stronger cloud model for real work (Opus for a refactor), never a local one.
    expect(run('Refactor the auth module to use sessions and add tests').model ?? '').not.toMatch(/^local:/)
    expect(run('what is on the front page of news.ycombinator.com right now?').model ?? '').not.toMatch(/^local:/)
    expect(run('what does HTTP 418 mean?', {}, { ...DEFAULT_SETTINGS, defaultProvider: 'claude' }).model).toBeUndefined()
    expect(run('what does HTTP 418 mean?', { history: Array(12).fill({ role: 'user', text: 'x' }) }).model ?? '').not.toMatch(/^local:/)
    expect(planRun({ runId: 'r', threadId: 't', prompt: 'what does HTTP 418 mean?' }, DEFAULT_SETTINGS, ['claude', 'codex'], [], undefined, { local: quick, noLocal: true })!.model ?? '').not.toMatch(/^local:/)
  })

  it('drops a local default model when its server is down, keeping the agent', () => {
    const settings = { ...DEFAULT_SETTINGS, providers: { ...DEFAULT_SETTINGS.providers, opencode: { ...DEFAULT_SETTINGS.providers.opencode, model: 'local:ollama:x' } } }
    const p = planRun({ runId: 'r', threadId: 't', prompt: 'hello', provider: 'opencode' }, settings, ['opencode'], [], undefined, { noLocal: true })!
    expect(p).toMatchObject({ provider: 'opencode', model: undefined })
  })

  it('treats a local turn as one the agent did not see in its own session', () => {
    const history = [
      { role: 'user' as const, text: 'first' },
      { role: 'assistant' as const, text: 'cloud reply', agent: 'codex' as const },
      { role: 'user' as const, text: 'quick one' },
      { role: 'assistant' as const, text: 'local reply', agent: 'codex' as const, local: true }
    ]
    const prompt = handoffPrompt('next', 'codex', true, history)
    expect(prompt).toContain('Codex (local model): local reply')
    expect(prompt).not.toContain('cloud reply')
  })
})

describe('skill paths', () => {
  it('shows where a skill lives the way people write it', () => {
    expect(skillPath({ path: '/home/me/.agents/skills/a/SKILL.md', scope: 'user' })).toBe('~/.agents/skills/a/SKILL.md')
    expect(skillPath({ path: 'C:\\Users\\me\\code\\app\\.claude\\skills\\b\\SKILL.md', scope: 'project' })).toBe('.claude/skills/b/SKILL.md')
  })
})

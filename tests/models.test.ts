import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type ProviderId } from '@shared/types'
import { CLAUDE_CATALOG, isVariantError, OPENCODE_EFFORTS, parseAgyModels, parseCodexModels, parseOpenCodeModels, stripJsonc, toEffort } from '../src/main/providers/models'
import { planRun } from '../src/main/agent/router'

describe('Codex model/list', () => {
  const data = [
    { id: 'gpt-6.2-sol', model: 'gpt-6.2-sol', displayName: 'GPT-6.2 Sol', hidden: false, isDefault: true, defaultReasoningEffort: 'medium', supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'medium' }, { reasoningEffort: 'high' }, { reasoningEffort: 'xhigh' }] },
    { id: 'gpt-6-luna', model: 'gpt-6-luna', displayName: 'GPT-6 Luna', hidden: false, defaultReasoningEffort: 'high', supportedReasoningEfforts: [{ reasoningEffort: 'minimal' }, { reasoningEffort: 'high' }, { reasoningEffort: 'max' }] },
    { id: 'internal', model: 'internal', displayName: 'Hidden', hidden: true, supportedReasoningEfforts: [] }
  ]
  it('keeps visible models with their supported efforts and adds a Default entry', () => {
    const models = parseCodexModels(data)
    expect(models.map((m) => m.label)).toEqual(['Default', 'GPT-6.2 Sol', 'GPT-6 Luna'])
    expect(models[0]).toMatchObject({ id: '', description: 'Uses GPT-6.2 Sol', efforts: ['low', 'medium', 'high', 'xhigh'] })
    expect(models[2]).toMatchObject({ id: 'gpt-6-luna', efforts: ['low', 'high', 'max'], defaultEffort: 'high' })
  })

  it('reads effort names in any spelling and never leaves a model without efforts', () => {
    expect(['xHigh', 'extra_high', 'X-High', 'Medium', 'minimal'].map(toEffort)).toEqual(['xhigh', 'xhigh', 'xhigh', 'medium', 'low'])
    expect(toEffort({ effort: 'high' })).toBe('high')
    const models = parseCodexModels([{ model: 'gpt-x', display_name: 'GPT X', reasoningEfforts: ['Low', 'xHigh'] }, { model: 'gpt-y' }])
    expect(models.find((m) => m.id === 'gpt-x')).toMatchObject({ label: 'GPT X', efforts: ['low', 'xhigh'] })
    expect(models.find((m) => m.id === 'gpt-y')!.efforts).toEqual(['low', 'medium', 'high', 'xhigh'])
  })
})

describe('Antigravity models', () => {
  const out = `gemini-4-neon-xhigh            Gemini 4 Neon (XHigh)
gemini-4-neon-high             Gemini 4 Neon (High)
gemini-4-neon-medium           Gemini 4 Neon (Medium)
gemini-4-neon-low              Gemini 4 Neon (Low)
gemini-pro-orchestrator-neon   Orchestrator (Neon)
gemini-3.8-flash-high          Gemini 3.8 Flash (High)
gemini-3.8-flash-medium        Gemini 3.8 Flash (Medium)
...`
  it('groups effort variants into one model and keeps fixed-effort models', () => {
    const models = parseAgyModels(out)
    const neon = models.find((m) => m.id === 'gemini-4-neon')!
    expect(neon).toMatchObject({ label: 'Gemini 4 Neon', efforts: ['low', 'medium', 'high', 'xhigh'], defaultEffort: 'medium' })
    expect(neon.variants).toEqual({ low: 'gemini-4-neon-low', medium: 'gemini-4-neon-medium', high: 'gemini-4-neon-high', xhigh: 'gemini-4-neon-xhigh' })
    expect(models.find((m) => m.id === 'gemini-pro-orchestrator-neon')).toMatchObject({ label: 'Orchestrator (Neon)', efforts: [] })
    expect(models.find((m) => m.id === 'gemini-3.8-flash')).toMatchObject({ efforts: ['medium', 'high'] })
  })

  it('lets models without variants use --effort when the CLI has it', () => {
    const models = parseAgyModels(out, ['low', 'medium', 'high'])
    expect(models.find((m) => m.id === 'gemini-pro-orchestrator-neon')).toMatchObject({ efforts: ['low', 'medium', 'high'] })
  })
})

describe('OpenCode models', () => {
  it('reads provider/model lines and ignores noise', () => {
    const models = parseOpenCodeModels('anthropic/claude-sonnet-5-5\nopenai/gpt-6.2-sol\n\nWARN cache refreshed\n', [])
    expect(models.map((m) => m.id)).toEqual(['', 'anthropic/claude-sonnet-5-5', 'openai/gpt-6.2-sol'])
    expect(models[1]).toMatchObject({ label: 'claude-sonnet-5-5', description: 'anthropic', efforts: [] })
  })

  it('offers effort on every model, and on Default when the config names a model', () => {
    const plain = parseOpenCodeModels('openai/gpt-6.2-sol\n', OPENCODE_EFFORTS)
    expect(plain[0]).toMatchObject({ id: '', efforts: [] })
    expect(plain[0].effortNote).toMatch(/specific OpenCode model/)
    expect(plain[1].efforts).toEqual(['low', 'medium', 'high', 'max'])
    const configured = parseOpenCodeModels('openai/gpt-6.2-sol\n', OPENCODE_EFFORTS, 'anthropic/claude-sonnet-5-5')
    expect(configured[0]).toMatchObject({ baseModel: 'anthropic/claude-sonnet-5-5', efforts: OPENCODE_EFFORTS })
  })

  it('reads JSONC config and spots variant errors', () => {
    const cfg = JSON.parse(stripJsonc('{\n  // default\n  "model": "openai/gpt-6.2-sol#high", /* note */\n  "url": "https://x.dev//a",\n}'))
    expect(cfg).toEqual({ model: 'openai/gpt-6.2-sol#high', url: 'https://x.dev//a' })
    expect(isVariantError('Error: unknown variant "max" for openai/gpt-6.2-sol')).toBe(true)
    expect(isVariantError('Error: model not found')).toBe(false)
  })
})

describe('Claude Code catalog', () => {
  it('lists the documented models, all from Low to Max with Medium as the default', () => {
    expect(CLAUDE_CATALOG.map((m) => m.label)).toEqual(['Default', 'Opus 5.5', 'Sonnet 5.5', 'Haiku 5.5', 'Fable 5.2'])
    for (const m of CLAUDE_CATALOG) expect(m).toMatchObject({ efforts: ['low', 'medium', 'high', 'xhigh', 'max'], defaultEffort: 'medium' })
  })
})

describe('model-aware effort', () => {
  const ALL: ProviderId[] = ['claude', 'codex', 'agy', 'opencode']
  const req = { runId: 'r', threadId: 't', prompt: 'Fix the bug' }
  it('clamps the requested effort to what the chosen model accepts', () => {
    const settings = { ...DEFAULT_SETTINGS, defaultProvider: 'codex' as const, effort: 'max' as const }
    const plan = planRun(req, settings, ALL, [], () => ['low', 'medium', 'high'])!
    expect(plan.effort).toBe('high')
  })
  it('leaves effort alone for a model that sets its own', () => {
    const settings = { ...DEFAULT_SETTINGS, defaultProvider: 'agy' as const, effort: 'xhigh' as const }
    expect(planRun(req, settings, ALL, [], () => [])!.effort).toBe('xhigh')
  })
})

import { describe, expect, it } from 'vitest'
import { CONNECTORS, scopeConnectors } from '@shared/connectors'
import { cacheRate, compactNumber, summarize, type UsageRecord } from '@shared/usage'
import { DEEPSEEK_MODELS, EFFORT_META, apiModel, estimateCost, formatCost, isPeak, EFFORT_NOTE, effortSettings, migrateEffort, modelFor, modelLabel, normalizeEffort, stepBudget, thinkingFor } from '@shared/models'
import { compact, estimateTokens, evidenceLine, isParallelSafe, parseArgs, parseVerdict, worthChecking, type LoopMessage } from '@shared/agent'

describe('the usage ledger', () => {
  const now = new Date('2026-11-30T15:00:00').getTime()
  const rec = (hoursAgo: number, tokens: number, extra: Partial<UsageRecord> = {}): UsageRecord => ({
    at: now - hoursAgo * 3_600_000,
    model: 'deepseek-chat',
    ok: true,
    durationMs: 60_000,
    inputTokens: tokens,
    outputTokens: 100,
    cachedTokens: tokens / 2,
    ...extra
  })
  const records = [rec(1, 1000), rec(2, 3000, { ok: false, model: 'deepseek-reasoner' }), rec(30, 500), rec(24 * 10, 9000)]

  it('sums runs, time, tokens and cache for a range, by day and by model', () => {
    const today = summarize(records, 1, now)
    expect(today).toMatchObject({ runs: 2, failed: 1, durationMs: 120_000, inputTokens: 4000, outputTokens: 200, cachedTokens: 2000 })
    expect(today.models).toEqual({ 'deepseek-chat': 1, 'deepseek-reasoner': 1 })
    const week = summarize(records, 7, now)
    expect(week.runs).toBe(3)
    expect(week.daily).toHaveLength(7)
    expect(week.daily.at(-1)).toBe(4200)
    expect(summarize(records, 30, now).runs).toBe(4)
    expect(cacheRate(today)).toBe(50)
    expect(cacheRate({ inputTokens: 0, cachedTokens: 0 })).toBe(0)
  })

  it('formats numbers compactly', () => {
    expect([999, 1234, 12_345, 1_234_567, 2_500_000_000].map(compactNumber)).toEqual(['999', '1.2K', '12K', '1.2M', '2.5B'])
  })

  it('loads only the apps a chat is about', () => {
    const ids = ['linear', 'notion', 'sentry', 'stripe', 'vercel', 'supabase']
    const connected = ids.map((id) => ({ id, name: CONNECTORS.find((c) => c.id === id)!.name }))
    const defs = CONNECTORS.filter((c) => ids.includes(c.id))
    expect(scopeConnectors(connected, 'Check Sentry for the crash and fix it', defs, false).map((c) => c.id)).toEqual(['sentry'])
    expect(scopeConnectors(connected.slice(0, 3), 'anything', defs, false)).toHaveLength(3)
  })
})

describe('models and effort', () => {
  it('maps each effort level to real DeepSeek settings', () => {
    expect(['low', 'medium', 'high', 'xhigh', 'max'].map((e) => modelFor(e as 'low').id)).toEqual(['deepseek-flash', 'deepseek-flash', 'deepseek-flash', 'deepseek-v4-pro', 'deepseek-v4-pro'])
    expect(['low', 'medium', 'high', 'xhigh', 'max'].map((e) => thinkingFor(e as 'low'))).toEqual(['off', 'low', 'high', 'high', 'max'])
    // Only values DeepSeek really takes: reasoning_effort is low, high or max (or thinking off).
    for (const m of Object.values(EFFORT_META)) expect(['off', 'low', 'high', 'max']).toContain(m.thinking)
    expect(Object.keys(EFFORT_META)).toEqual(['low', 'medium', 'high', 'xhigh', 'max'])
    expect(effortSettings('max', { computerUse: true }).model.id).toBe('deepseek-flash')
    expect(effortSettings('max', { computerUse: true }).thinking).toBe('max')
  })

  it('says plainly that DeepSeek has fewer real levels', () => {
    expect(EFFORT_NOTE).toMatch(/three thinking levels/)
    expect(EFFORT_META.high.thinking).toBe(EFFORT_META.xhigh.thinking)
    expect(EFFORT_META.xhigh.sends).toBe('V4 Pro, thinking high')
  })

  it('reads settings saved before 0.9.5 into the one control', () => {
    expect(normalizeEffort('auto')).toBe('medium')
    expect(normalizeEffort(undefined)).toBe('medium')
    expect(normalizeEffort('high')).toBe('high')
    expect(migrateEffort('auto', 'auto')).toBe('medium')
    expect(migrateEffort('low', 'deepseek-v4-pro')).toBe('xhigh')
    expect(migrateEffort('max', 'deepseek-v4-pro')).toBe('max')
    expect(migrateEffort('high', 'deepseek-flash')).toBe('high')
  })

  it('reads retired model names as the current model', () => {
    expect(apiModel('deepseek-chat')).toBe('deepseek-flash')
    expect(apiModel('deepseek-reasoner')).toBe('deepseek-flash')
    expect(apiModel('deepseek-v4-pro')).toBe('deepseek-v4-pro')
  })

  it('estimates what a run cost, at peak and off-peak', () => {
    const saturdayNoon = Date.UTC(2026, 11, 12, 12)
    const mondayEight = Date.UTC(2026, 11, 14, 8)
    expect(isPeak(saturdayNoon)).toBe(false)
    expect(isPeak(mondayEight)).toBe(true)
    expect(isPeak(Date.UTC(2026, 11, 14, 5))).toBe(false)
    const usage = { inputTokens: 1_000_000, cachedTokens: 800_000, outputTokens: 100_000 }
    // 0.8M × $0.003 + 0.2M × $0.15 + 0.1M × $0.60 = $0.0924
    expect(estimateCost('deepseek-flash', usage, saturdayNoon)).toBeCloseTo(0.0924, 6)
    expect(estimateCost('deepseek-flash', usage, mondayEight)).toBeCloseTo(0.1848, 6)
    expect(estimateCost('deepseek-chat', usage, saturdayNoon)).toBeCloseTo(0.0924, 6)
    expect(estimateCost('deepseek-v4-pro', { inputTokens: 1_000_000, outputTokens: 0 }, saturdayNoon)).toBeCloseTo(0.66, 6)
    expect(formatCost(0)).toBe('$0')
    expect(formatCost(0.0042)).toBe('$0.0042')
    expect(formatCost(0.314)).toBe('$0.31')
    expect(formatCost(12.44)).toBe('$12.4')
  })

  it('names models and efforts for people', () => {
    expect(modelLabel('deepseek-reasoner')).toBe('DeepSeek Thinking')
    expect(modelLabel('deepseek-flash')).toBe('DeepSeek Flash')
    expect(modelLabel('deepseek-v4-pro')).toBe('DeepSeek V4 Pro')
    expect(modelLabel('something-new')).toBe('DeepSeek')
    expect(DEEPSEEK_MODELS).toHaveLength(2)
    expect(Object.values(EFFORT_META).map((e) => e.label)).toEqual(['Low', 'Medium', 'High', 'Extra high', 'Max'])
  })

  it('gives heavy work more steps and quick work fewer', () => {
    expect(stepBudget('medium', 60)).toBe(60)
    expect(stepBudget('max', 60)).toBe(120)
    expect(stepBudget('low', 60)).toBe(36)
    expect(stepBudget('low', 10)).toBe(15)
  })
})

describe('agent loop helpers', () => {
  it('repairs the JSON arguments models get slightly wrong', () => {
    expect(parseArgs('{"a": 1}')).toEqual({ a: 1 })
    expect(parseArgs('')).toEqual({})
    expect(parseArgs('```json\n{"a": 1,}\n```')).toEqual({ a: 1 })
    expect(parseArgs('{"text": "line one\nline two"}')).toEqual({ text: 'line one\nline two' })
    expect(parseArgs('{"path": "a.txt"')).toEqual({ path: 'a.txt' })
    expect(parseArgs('not json at all')).toBeNull()
  })

  it('runs only looking tools side by side', () => {
    expect(['Read', 'Grep', 'WebFetch'].every(isParallelSafe)).toBe(true)
    expect(['Write', 'Edit', 'Bash', 'computer_click', 'computer_observe'].some(isParallelSafe)).toBe(false)
  })

  it('trims old tool output first to stay within the context window, never the recent turns', () => {
    const big = 'x'.repeat(40_000)
    const msgs: LoopMessage[] = [{ role: 'system', content: 'rules' }, { role: 'user', content: 'task' }]
    for (let i = 0; i < 12; i++) {
      msgs.push({ role: 'assistant', content: null, tool_calls: [{ id: `c${i}`, type: 'function', function: { name: 'Read', arguments: '{}' } }] })
      msgs.push({ role: 'tool', tool_call_id: `c${i}`, content: big })
    }
    const before = estimateTokens(msgs)
    const trimmed = compact(msgs, 60_000)
    expect(trimmed).toBeGreaterThan(0)
    expect(estimateTokens(msgs)).toBeLessThan(before)
    expect(msgs[0]).toEqual({ role: 'system', content: 'rules' })
    expect(msgs[1]).toEqual({ role: 'user', content: 'task' })
    expect(msgs.at(-1)!.content).toBe(big)
    // Every tool call keeps its answer, so the conversation stays valid.
    expect(msgs.filter((m) => m.role === 'tool')).toHaveLength(12)
  })

  it('reads the fact check verdict, and treats an unreadable one as fine', () => {
    expect(parseVerdict('{"ok": false, "problems": ["wrong total"]}')).toEqual({ ok: false, problems: ['wrong total'] })
    expect(parseVerdict('{"ok": true}')).toEqual({ ok: true, problems: [] })
    expect(parseVerdict('garbage').ok).toBe(true)
  })

  it('checks answers that report work, not small talk', () => {
    expect(worthChecking('Hi there!', 3)).toBe(false)
    expect(worthChecking('x'.repeat(200), 0)).toBe(false)
    expect(worthChecking('x'.repeat(200), 2)).toBe(true)
    expect(evidenceLine('Read', { file_path: 'a.txt' }, 'hello', false)).toContain('a.txt')
    expect(evidenceLine('Bash', { command: 'npm test' }, 'boom', true)).toMatch(/fail|error/i)
  })
})

describe('spend this month', () => {
  it('adds recorded costs and estimates older runs from their tokens', async () => {
    const { monthCost, recordCost } = await import('@shared/usage')
    const now = new Date(2026, 11, 15, 12).getTime()
    const lastMonth = new Date(2026, 10, 30, 12).getTime()
    const records = [
      { at: now - 3600_000, ok: true, durationMs: 1, inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 0.5 },
      { at: lastMonth, ok: true, durationMs: 1, inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 9 },
      // No recorded cost: 1M fresh input on Flash on a Sunday (off-peak) is $0.15.
      { at: new Date(2026, 11, 13, 12).getTime(), model: 'deepseek-flash', ok: true, durationMs: 1, inputTokens: 1_000_000, outputTokens: 0, cachedTokens: 0 }
    ]
    expect(recordCost(records[2])).toBeCloseTo(0.15)
    expect(monthCost(records, now)).toBeCloseTo(0.65)
  })
})

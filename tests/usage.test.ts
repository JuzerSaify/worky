import { describe, expect, it } from 'vitest'
import { CONNECTORS, scopeConnectors } from '@shared/connectors'
import { DEFAULT_SETTINGS } from '@shared/types'
import { compactNumber, mergeWindows, parseAgyUsage, parseClaudeRateLimit, parseCodexRateLimits, pressure, summarize, untilText, versionAtLeast, type UsageRecord } from '@shared/usage'
import { planRun } from '../src/main/agent/router'
import { connectorOf } from '../src/main/providers/adapters'

describe('plan limits from each CLI', () => {
  it('reads every window from a newer Claude rate_limit_event', () => {
    const w = parseClaudeRateLimit({
      status: 'allowed',
      resetsAt: 1789425000,
      rateLimitType: 'five_hour',
      unifiedWindows: { five_hour: { utilization: 0.05, resetsAt: 1789425000 }, seven_day: { utilization: 0.66, resetsAt: 1789567200 } }
    })
    expect(w).toEqual([
      { id: 'five_hour', label: '5-hour', usedPercent: 5, resetsAt: 1789425000_000, status: 'ok' },
      { id: 'seven_day', label: 'Weekly', usedPercent: 66, resetsAt: 1789567200_000, status: undefined }
    ])
  })

  it('reads an older, status-only Claude event and keeps the last known percentage', () => {
    const w = parseClaudeRateLimit({ status: 'allowed_warning', resetsAt: 1784283600, rateLimitType: 'five_hour' })
    expect(w).toEqual([{ id: 'five_hour', label: '5-hour', usedPercent: null, resetsAt: 1784283600_000, status: 'warning' }])
    const merged = mergeWindows([{ id: 'five_hour', label: '5-hour', usedPercent: 82 }], w)
    expect(merged[0]).toMatchObject({ usedPercent: 82, status: 'warning' })
    expect(parseClaudeRateLimit({ status: 'rejected', rateLimitType: 'seven_day' })[0]).toMatchObject({ usedPercent: 100, status: 'limited' })
    expect(parseClaudeRateLimit({ status: 'allowed', rateLimitType: 'five_hour', utilization: 1 })[0].usedPercent).toBe(100)
  })

  it('classifies Codex windows by length, not by primary/secondary', () => {
    const w = parseCodexRateLimits({
      rateLimits: { primary: { usedPercent: 25, windowDurationMins: 300, resetsAt: 1730947200 }, secondary: { usedPercent: 64, windowDurationMins: 10080, resetsAt: 1731400000 } }
    })
    expect(w.map((x) => [x.label, x.usedPercent])).toEqual([
      ['5-hour', 25],
      ['Weekly', 64]
    ])
    // An account with only a weekly window reports it as primary.
    expect(parseCodexRateLimits({ rateLimits: { primary: { usedPercent: 40, windowDurationMins: 10080 }, secondary: null } })[0].label).toBe('Weekly')
    // The rollout files' snake_case form.
    expect(parseCodexRateLimits({ rate_limits: { primary: { used_percent: 12, window_minutes: 300, resets_at: 1730947200 } } })[0]).toMatchObject({ label: '5-hour', usedPercent: 12 })
  })

  it('reads Antigravity /usage JSON and its Markdown form', () => {
    const json = JSON.stringify({
      status: 'SUCCESS',
      num_turns: 0,
      command: {
        name: 'usage',
        data: {
          groups: [
            { name: 'Gemini Models', buckets: [{ id: 'g5', window: '5h', remaining_fraction: 0.75, reset_time: '2026-11-30T17:00:00Z' }, { id: 'gw', window: 'weekly', remaining_fraction: 0.4 }] },
            { name: 'Claude and GPT Models', buckets: [{ id: 'c5', window: '5h', remaining_fraction: 1 }] }
          ]
        }
      }
    })
    const w = parseAgyUsage(json)
    expect(w.map((x) => [x.label, x.usedPercent])).toEqual([
      ['Gemini · 5-hour', 25],
      ['Gemini · Weekly', 60],
      ['Claude & GPT · 5-hour', 0]
    ])
    expect(w[0].resetsAt).toBe(Date.parse('2026-11-30T17:00:00Z'))
    const md = '- **Gemini Models**\n  - **Five Hour Limit Remaining:** 87.5% remaining (resets 2026-11-30 17:00 UTC)\n  - **Weekly Limit Remaining:** 60% remaining\n'
    expect(parseAgyUsage(md).map((x) => [x.label, x.usedPercent])).toEqual([
      ['Gemini · 5-hour', 12.5],
      ['Gemini · Weekly', 40]
    ])
    expect(parseAgyUsage('Error: not signed in')).toEqual([])
  })

  it('only asks Antigravity versions that answer without a model turn', () => {
    expect(versionAtLeast('agy 1.4.2', '1.1.11')).toBe(true)
    expect(versionAtLeast('1.1.11', '1.1.11')).toBe(true)
    expect(versionAtLeast('1.1.9', '1.1.11')).toBe(false)
    expect(versionAtLeast(undefined, '1.1.11')).toBe(false)
  })

  it('measures pressure from windows that have not reset yet', () => {
    const now = Date.now()
    expect(pressure({ updatedAt: now, windows: [{ id: 'a', label: '5-hour', usedPercent: 93, resetsAt: now + 60_000 }, { id: 'b', label: 'Weekly', usedPercent: 40 }] }, now)).toBe(93)
    expect(pressure({ updatedAt: now, windows: [{ id: 'a', label: '5-hour', usedPercent: 99, resetsAt: now - 1 }] }, now)).toBe(0)
    expect(pressure(undefined)).toBe(0)
  })
})

describe('the usage ledger', () => {
  const now = new Date('2026-11-30T15:00:00').getTime()
  const rec = (hoursAgo: number, provider: UsageRecord['provider'], tokens: number, extra: Partial<UsageRecord> = {}): UsageRecord => ({
    at: now - hoursAgo * 3_600_000,
    provider,
    ok: true,
    durationMs: 60_000,
    inputTokens: tokens,
    outputTokens: 100,
    cachedTokens: tokens / 2,
    ...extra
  })
  const records = [rec(1, 'claude', 1000), rec(2, 'claude', 3000, { ok: false, costUsd: 0.4 }), rec(30, 'codex', 500), rec(24 * 10, 'claude', 9000)]

  it('sums runs, time, tokens, cache and cost per agent for a range', () => {
    const today = summarize(records, 1, now)
    expect(today.claude).toMatchObject({ runs: 2, failed: 1, durationMs: 120_000, inputTokens: 4000, outputTokens: 200, cachedTokens: 2000, costUsd: 0.4 })
    expect(today.codex).toBeUndefined()
    const week = summarize(records, 7, now)
    expect(week.codex?.runs).toBe(1)
    expect(week.claude?.daily).toHaveLength(7)
    expect(week.claude?.daily.at(-1)).toBe(4200)
    expect(summarize(records, 30, now).claude?.runs).toBe(3)
  })

  it('formats numbers and countdowns compactly', () => {
    expect([999, 1234, 12_345, 1_234_567, 2_500_000_000].map(compactNumber)).toEqual(['999', '1.2K', '12K', '1.2M', '2.5B'])
    expect(untilText(now + 130 * 60_000, now)).toBe('2h 10m')
    expect(untilText(now + 4 * 86_400_000, now)).toBe('4d')
  })
})

describe('efficient routing', () => {
  const req = { runId: 'r', threadId: 't', prompt: 'Refactor the payment module' }
  const settings = { ...DEFAULT_SETTINGS, defaultProvider: 'auto' as const }
  it('steers Auto away from an agent at 90% of its plan', () => {
    const calm = planRun(req, settings, ['claude', 'codex'], [], undefined, { pressure: () => 10 })!
    const hot = planRun(req, settings, ['claude', 'codex'], [], undefined, { pressure: (p) => (p === calm.provider ? 95 : 10) })!
    expect(hot.provider).not.toBe(calm.provider)
    expect(hot.reason).toMatch(/95% of its plan limit/)
  })
  it('still uses a hot agent when it is the only one, or the person picked it', () => {
    expect(planRun(req, settings, ['claude'], [], undefined, { pressure: () => 99 })!.provider).toBe('claude')
    expect(planRun(req, { ...settings, defaultProvider: 'claude' }, ['claude', 'codex'], [], undefined, { pressure: () => 99 })!.provider).toBe('claude')
  })
  it('moves a chat off its agent when that agent runs hot', () => {
    expect(planRun({ ...req, lastProvider: 'codex' }, settings, ['claude', 'codex'], [], undefined, { pressure: (p) => (p === 'codex' ? 97 : 0) })!.provider).toBe('claude')
  })

  it('loads only the apps a chat is about for agents without tool search', () => {
    const ids = ['linear', 'notion', 'sentry', 'stripe', 'vercel', 'supabase']
    const connected = ids.map((id) => ({ id, name: CONNECTORS.find((c) => c.id === id)!.name }))
    const defs = CONNECTORS.filter((c) => ids.includes(c.id))
    expect(scopeConnectors(connected, 'Check Sentry for the crash and fix it', defs, false).map((c) => c.id)).toEqual(['sentry'])
    expect(scopeConnectors(connected, 'Check Sentry for the crash', defs, true)).toHaveLength(6)
    expect(scopeConnectors(connected.slice(0, 3), 'anything', defs, false)).toHaveLength(3)
  })

  it('knows which connected app a tool belongs to', () => {
    expect(connectorOf('mcp__linear__create_issue')).toBe('linear')
    expect(connectorOf('mcp__worky__worky_notify')).toBeUndefined()
    expect(connectorOf('cloudflare_observability_query_worker_observability')).toBe('cloudflare_observability')
    expect(connectorOf('notion_search')).toBe('notion')
    expect(connectorOf('Read')).toBeUndefined()
  })
})

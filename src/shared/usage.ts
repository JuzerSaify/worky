/**
 * Usage: Worky's own record of the runs it made with DeepSeek. Pure functions only (summaries
 * and formatting), so they're unit-tested without Electron.
 */
import { estimateCost } from './models'

/** One agent run, as Worky recorded it. */
export interface UsageRecord {
  at: number
  /** The DeepSeek model the run used ("deepseek-chat", "deepseek-reasoner"). */
  model?: string
  ok: boolean
  durationMs: number
  /** All input tokens, cached ones included. */
  inputTokens: number
  outputTokens: number
  /** Input tokens served from DeepSeek's context cache (cheaper and faster). */
  cachedTokens: number
  /** Estimated cost in US dollars (runs from before 0.9.2 are estimated when read). */
  costUsd?: number
}

export interface UsageTotals {
  runs: number
  failed: number
  durationMs: number
  inputTokens: number
  outputTokens: number
  cachedTokens: number
  costUsd: number
}

export interface RangeUsage extends UsageTotals {
  /** Tokens per day, oldest first, for the last `days` days (today last). */
  daily: number[]
  /** Runs per model id. */
  models: Record<string, number>
}

export interface UsageSnapshot {
  ranges: Record<UsageRange, RangeUsage>
  /** Spend since the first of this month, for the monthly budget. */
  monthCostUsd: number
}

export type UsageRange = '1d' | '7d' | '30d'
export const RANGE_DAYS: Record<UsageRange, number> = { '1d': 1, '7d': 7, '30d': 30 }

const DAY = 86_400_000

/** Start of the local day `days - 1` days before `now` (so "1d" means today). */
export function rangeStart(days: number, now = Date.now()): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime() - (days - 1) * DAY
}

export function emptyUsage(days: number): RangeUsage {
  return { runs: 0, failed: 0, durationMs: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 0, daily: new Array(days).fill(0), models: {} }
}

export function summarize(records: UsageRecord[], days: number, now = Date.now()): RangeUsage {
  const since = rangeStart(days, now)
  const u = emptyUsage(days)
  for (const r of records) {
    if (r.at < since || r.at > now) continue
    u.runs++
    if (!r.ok) u.failed++
    u.durationMs += r.durationMs
    u.inputTokens += r.inputTokens
    u.outputTokens += r.outputTokens
    u.cachedTokens += r.cachedTokens
    u.costUsd += recordCost(r)
    const m = r.model || 'deepseek'
    u.models[m] = (u.models[m] ?? 0) + 1
    const day = Math.min(days - 1, Math.floor((r.at - since) / DAY))
    u.daily[day] += r.inputTokens + r.outputTokens
  }
  return u
}

/** A run's cost: as recorded, or estimated from its tokens for runs from before costs were kept. */
export function recordCost(r: UsageRecord): number {
  return r.costUsd ?? estimateCost(r.model, r, r.at)
}

/** Spend since the first of the month `now` falls in (local time). */
export function monthCost(records: UsageRecord[], now = Date.now()): number {
  const d = new Date(now)
  const since = new Date(d.getFullYear(), d.getMonth(), 1).getTime()
  return records.reduce((sum, r) => (r.at >= since && r.at <= now ? sum + recordCost(r) : sum), 0)
}

/** Share of input tokens served from cache, 0–100. */
export function cacheRate(u: Pick<UsageTotals, 'inputTokens' | 'cachedTokens'>): number {
  return u.inputTokens ? Math.round((u.cachedTokens / u.inputTokens) * 100) : 0
}

/** 1234 → "1.2K", 1234567 → "1.2M". */
export function compactNumber(n: number): string {
  if (n < 1000) return String(Math.round(n))
  if (n < 1e6) return `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, '')}K`
  if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace(/\.0$/, '')}M`
  return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`
}

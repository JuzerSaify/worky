import type { ProviderId } from './types'

/**
 * Usage: plan limits each agent CLI reports, and Worky's own record of the runs it made.
 * Pure functions only (parsers and summaries), so they're unit-tested without Electron.
 */

/** One plan-limit window, such as Claude's 5-hour window or Codex's weekly one. */
export interface LimitWindow {
  /** Stable key: "five_hour", "seven_day", "gemini.5h"… */
  id: string
  /** For people: "5-hour", "Weekly", "Gemini · 5-hour". */
  label: string
  /** 0–100; null when the CLI only says whether you're near the limit. */
  usedPercent: number | null
  /** Epoch ms when the window resets. */
  resetsAt?: number
  status?: 'ok' | 'warning' | 'limited'
}

export interface ProviderLimits {
  windows: LimitWindow[]
  updatedAt: number
}

/** One agent run, as Worky recorded it. */
export interface UsageRecord {
  at: number
  provider: ProviderId
  model?: string
  ok: boolean
  durationMs: number
  /** All input tokens, cached ones included. */
  inputTokens: number
  outputTokens: number
  /** Input tokens served from the prompt cache (cheaper and faster). */
  cachedTokens: number
  /** Only when the CLI reports it (API-priced use); subscription runs don't have a price. */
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

export interface ProviderUsage extends UsageTotals {
  /** Tokens per day, oldest first, for the last `days` days (today last). */
  daily: number[]
}

export interface UsageSnapshot {
  limits: Partial<Record<ProviderId, ProviderLimits>>
  /** Per range ("1d", "7d", "30d"), per agent. */
  ranges: Record<UsageRange, Partial<Record<ProviderId, ProviderUsage>>>
  /** When each agent's limits were last asked for directly (not from a run). */
  probedAt: Partial<Record<ProviderId, number>>
}

export type UsageRange = '1d' | '7d' | '30d'
export const RANGE_DAYS: Record<UsageRange, number> = { '1d': 1, '7d': 7, '30d': 30 }

const WINDOW_LABELS: Record<string, string> = {
  five_hour: '5-hour',
  '5h': '5-hour',
  seven_day: 'Weekly',
  weekly: 'Weekly',
  seven_day_opus: 'Weekly · Opus',
  seven_day_sonnet: 'Weekly · Sonnet',
  overage: 'Extra usage'
}

/** A label for a window length in minutes: 300 → "5-hour", 10080 → "Weekly". */
export function minutesLabel(mins: number): string {
  if (mins === 300) return '5-hour'
  if (mins === 10_080) return 'Weekly'
  if (mins === 1_440) return 'Daily'
  if (mins % 1_440 === 0) return `${mins / 1_440}-day`
  if (mins % 60 === 0) return `${mins / 60}-hour`
  return `${mins}-minute`
}

/** Claude reports a fraction (0.62), the others a percent (62). */
const pct = (v: unknown, fraction = false): number | null => {
  if (v === null || v === undefined || v === '') return null
  const n = Number(v)
  if (!Number.isFinite(n)) return null
  return Math.max(0, Math.min(100, fraction ? n * 100 : n))
}

const epochMs = (v: unknown): number | undefined => {
  if (typeof v === 'string') {
    const t = Date.parse(v)
    return Number.isFinite(t) ? t : undefined
  }
  const n = Number(v)
  if (!Number.isFinite(n) || n <= 0) return undefined
  return n < 1e12 ? n * 1000 : n
}

const STATUS: Record<string, NonNullable<LimitWindow['status']>> = { allowed: 'ok', allowed_warning: 'warning', rejected: 'limited' }

/**
 * Claude Code's stream-json `rate_limit_event`. Newer CLIs send every window in
 * `unifiedWindows`; older ones send the window that matters now, often without a percentage.
 */
export function parseClaudeRateLimit(info: any): LimitWindow[] {
  if (!info || typeof info !== 'object') return []
  const status = STATUS[String(info.status)] ?? undefined
  const windows: LimitWindow[] = []
  if (info.unifiedWindows && typeof info.unifiedWindows === 'object') {
    for (const [id, w] of Object.entries<any>(info.unifiedWindows)) {
      const used = pct(w?.utilization, true)
      windows.push({ id, label: WINDOW_LABELS[id] ?? id.replace(/_/g, ' '), usedPercent: used, resetsAt: epochMs(w?.resetsAt), status: used !== null && used >= 100 ? 'limited' : undefined })
    }
    if (windows.length) {
      // The overall status belongs to the representative window.
      const rep = windows.find((w) => w.id === info.rateLimitType)
      if (rep && status) rep.status = status
      return windows
    }
  }
  const id = String(info.rateLimitType ?? 'five_hour')
  const used = pct(info.utilization, true)
  windows.push({ id, label: WINDOW_LABELS[id] ?? id.replace(/_/g, ' '), usedPercent: used ?? (status === 'limited' ? 100 : null), resetsAt: epochMs(info.resetsAt), status })
  return windows
}

/** Codex `account/rateLimits/read` (camelCase) or a rollout `rate_limits` object (snake_case). */
export function parseCodexRateLimits(result: any): LimitWindow[] {
  const snap = result?.rateLimits ?? result?.rate_limits ?? result
  if (!snap || typeof snap !== 'object') return []
  const out: LimitWindow[] = []
  for (const w of [snap.primary, snap.secondary]) {
    if (!w || typeof w !== 'object') continue
    const used = pct(w.usedPercent ?? w.used_percent)
    const mins = Number(w.windowDurationMins ?? w.window_minutes)
    if (used === null) continue
    // Don't assume primary is 5 hours: an account with only a weekly window reports it as primary.
    const label = Number.isFinite(mins) && mins > 0 ? minutesLabel(mins) : out.length ? 'Weekly' : '5-hour'
    const id = Number.isFinite(mins) && mins > 0 ? `w${mins}` : `w${out.length}`
    if (out.some((o) => o.id === id)) continue
    out.push({ id, label, usedPercent: used, resetsAt: epochMs(w.resetsAt ?? w.resets_at), status: used >= 100 ? 'limited' : used >= 90 ? 'warning' : 'ok' })
  }
  return out
}

/** "Gemini Models" → "Gemini", "Claude and GPT Models" → "Claude & GPT". */
function groupLabel(name: string): string {
  return name
    .replace(/\s+models?$/i, '')
    .replace(/\s+and\s+/i, ' & ')
    .trim()
}

/**
 * Antigravity `agy -p /usage --output-format json`: groups of models that share a 5-hour and a
 * weekly window, each with the fraction remaining. Falls back to the Markdown the CLI prints
 * ("- **Five Hour Limit Remaining:** 62% remaining (resets … UTC)").
 */
export function parseAgyUsage(out: string): LimitWindow[] {
  const windows: LimitWindow[] = []
  const add = (group: string, kind: string, remaining: number, reset?: number) => {
    const weekly = /week/i.test(kind)
    const g = groupLabel(group)
    const used = Math.max(0, Math.min(100, 100 - remaining))
    windows.push({ id: `${g.toLowerCase()}.${weekly ? 'weekly' : '5h'}`, label: `${g} · ${weekly ? 'Weekly' : '5-hour'}`, usedPercent: used, resetsAt: reset, status: used >= 100 ? 'limited' : used >= 90 ? 'warning' : 'ok' })
  }
  const start = out.indexOf('{')
  if (start >= 0) {
    try {
      const j = JSON.parse(out.slice(start, out.lastIndexOf('}') + 1))
      const groups = j?.command?.data?.groups ?? j?.data?.groups ?? j?.groups
      if (Array.isArray(groups)) {
        for (const g of groups) for (const b of g?.buckets ?? []) if (typeof b?.remaining_fraction === 'number') add(String(g.name ?? 'Models'), String(b.window ?? ''), b.remaining_fraction * 100, epochMs(b.reset_time))
        if (windows.length) return windows
        // A JSON reply in another shape may still carry the Markdown summary as its result.
        if (typeof j?.result === 'string') out = j.result
      }
    } catch {
      /* not JSON: try the Markdown form */
    }
  }
  let group = ''
  for (const line of out.split(/\r?\n/)) {
    const heading = line.match(/^\s*[-*]\s+\*\*(.{1,160}?)\*\*\s*$/)
    if (heading) {
      group = heading[1]
      continue
    }
    const row = line.match(/(Weekly|Five Hour|5-Hour)\s+Limit Remaining:?\**:?\s*([\d.]+)%\s*remaining(?:\s*\(resets ([^)]+)\))?/i)
    if (row && group) add(group, row[1], Number(row[2]), row[3] ? epochMs(row[3]) : undefined)
  }
  return windows
}

/** Merge a run's report into what's known: windows it names replace the old ones; others stay. */
export function mergeWindows(prev: LimitWindow[], next: LimitWindow[]): LimitWindow[] {
  const byId = new Map(prev.map((w) => [w.id, w]))
  for (const w of next) {
    const old = byId.get(w.id)
    // A status-only report keeps the last known percentage.
    byId.set(w.id, w.usedPercent === null && old ? { ...old, ...w, usedPercent: w.status === 'limited' ? 100 : old.usedPercent } : w)
  }
  return [...byId.values()]
}

/** How close an agent is to its plan limits, 0–100 (windows that already reset don't count). */
export function pressure(limits: ProviderLimits | undefined, now = Date.now()): number {
  if (!limits) return 0
  let max = 0
  for (const w of limits.windows) {
    if (w.resetsAt && w.resetsAt <= now) continue
    const v = w.status === 'limited' ? 100 : (w.usedPercent ?? (w.status === 'warning' ? 85 : 0))
    max = Math.max(max, v)
  }
  return max
}

const DAY = 86_400_000

/** Start of the local day `days - 1` days before `now` (so "1d" means today). */
export function rangeStart(days: number, now = Date.now()): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime() - (days - 1) * DAY
}

export function summarize(records: UsageRecord[], days: number, now = Date.now()): Partial<Record<ProviderId, ProviderUsage>> {
  const since = rangeStart(days, now)
  const out: Partial<Record<ProviderId, ProviderUsage>> = {}
  for (const r of records) {
    if (r.at < since || r.at > now) continue
    const u = (out[r.provider] ??= { runs: 0, failed: 0, durationMs: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 0, daily: new Array(days).fill(0) })
    u.runs++
    if (!r.ok) u.failed++
    u.durationMs += r.durationMs
    u.inputTokens += r.inputTokens
    u.outputTokens += r.outputTokens
    u.cachedTokens += r.cachedTokens
    u.costUsd += r.costUsd ?? 0
    const day = Math.min(days - 1, Math.floor((r.at - since) / DAY))
    u.daily[day] += r.inputTokens + r.outputTokens
  }
  return out
}

export function totals(byProvider: Partial<Record<ProviderId, UsageTotals>>): UsageTotals {
  const t: UsageTotals = { runs: 0, failed: 0, durationMs: 0, inputTokens: 0, outputTokens: 0, cachedTokens: 0, costUsd: 0 }
  for (const u of Object.values(byProvider)) {
    if (!u) continue
    t.runs += u.runs
    t.failed += u.failed
    t.durationMs += u.durationMs
    t.inputTokens += u.inputTokens
    t.outputTokens += u.outputTokens
    t.cachedTokens += u.cachedTokens
    t.costUsd += u.costUsd
  }
  return t
}

/** 1234 → "1.2K", 1234567 → "1.2M". */
export function compactNumber(n: number): string {
  if (n < 1000) return String(Math.round(n))
  if (n < 1e6) return `${(n / 1e3).toFixed(n < 1e4 ? 1 : 0).replace(/\.0$/, '')}K`
  if (n < 1e9) return `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0).replace(/\.0$/, '')}M`
  return `${(n / 1e9).toFixed(1).replace(/\.0$/, '')}B`
}

/** "resets in 2h 10m" style countdown. */
export function untilText(at: number, now = Date.now()): string {
  const ms = at - now
  if (ms <= 0) return 'now'
  const m = Math.round(ms / 60_000)
  if (m < 60) return `${Math.max(1, m)}m`
  const h = Math.floor(m / 60)
  if (h < 48) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`
  return `${Math.round(h / 24)}d`
}

/** "1.4.2" ≥ "1.1.11"? */
export function versionAtLeast(version: string | undefined, min: string): boolean {
  const v = version?.match(/\d+(?:\.\d+)+/)?.[0]
  if (!v) return false
  const a = v.split('.').map(Number)
  const b = min.split('.').map(Number)
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if ((a[i] ?? 0) !== (b[i] ?? 0)) return (a[i] ?? 0) > (b[i] ?? 0)
  }
  return true
}

/** Antigravity answers /usage without a model turn from this version on. */
export const AGY_USAGE_MIN = '1.1.11'

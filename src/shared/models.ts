import type { EffortLevel } from './types'

/**
 * The DeepSeek models Worky thinks with (DeepSeek API, December 2026). Both call tools and both
 * can think before they answer; thinking is a per-request switch with its own effort, not a
 * separate model. `deepseek-chat` and `deepseek-reasoner` were retired on 2026-07-24, so older
 * settings and chats that name them are read as the current model.
 */
export interface DeepSeekModel {
  id: string
  label: string
  description: string
}

export const DEEPSEEK_MODELS: DeepSeekModel[] = [
  { id: 'deepseek-flash', label: 'DeepSeek Flash', description: 'Fast and very low cost. Thinks when the task needs it.' },
  { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', description: 'DeepSeek’s strongest model, for the hardest work. About 4× the price.' }
]

export type ModelChoice = 'auto' | 'deepseek-flash' | 'deepseek-v4-pro'

/** How hard the model reasons before it answers: off, or DeepSeek's reasoning_effort. */
export type Thinking = 'off' | 'low' | 'high' | 'max'

/** Model names DeepSeek retired, mapped to what Worky uses now. */
const RETIRED: Record<string, string> = {
  'deepseek-chat': 'deepseek-flash',
  'deepseek-reasoner': 'deepseek-flash',
  'deepseek-v4-flash': 'deepseek-flash',
  'deepseek-v4-flash-vision-exp': 'deepseek-flash'
}

/** A saved model choice, with retired names read as Auto. */
export function normalizeChoice(choice: string | undefined): ModelChoice {
  return choice === 'deepseek-flash' || choice === 'deepseek-v4-pro' ? choice : 'auto'
}

export const EFFORT_META: Record<EffortLevel, { label: string; short: string; description: string }> = {
  low: { label: 'Fast', short: 'Fast', description: 'Quick answers and small, obvious edits.' },
  medium: { label: 'Standard', short: 'Std', description: 'Everyday tasks with a little planning.' },
  high: { label: 'Thinking', short: 'Think', description: 'Multi-step work that needs careful reasoning.' },
  xhigh: { label: 'Deep thinking', short: 'Deep', description: 'Hard bugs, migrations and architecture.' },
  max: { label: 'Heavy', short: 'Heavy', description: 'DeepSeek V4 Pro at full reasoning, with a longer step budget.' }
}

/** How much thinking an effort level gets. */
export function thinkingFor(effort: EffortLevel): Thinking {
  return effort === 'low' ? 'off' : effort === 'medium' ? 'low' : effort === 'max' ? 'max' : 'high'
}

/**
 * The model for an effort level. Auto uses Flash, and V4 Pro for Heavy; a model the person
 * picked is used for everything.
 */
export function modelFor(effort: EffortLevel, choice: ModelChoice | string | undefined = 'auto'): DeepSeekModel {
  const pinned = DEEPSEEK_MODELS.find((m) => m.id === normalizeChoice(choice))
  if (pinned) return pinned
  return effort === 'max' ? DEEPSEEK_MODELS[1] : DEEPSEEK_MODELS[0]
}

/** The model id to send: current ids as they are, retired ones as their replacement. */
export function apiModel(id: string | undefined): string {
  if (!id) return 'deepseek-flash'
  return RETIRED[id] ?? id
}

/** A label for a model id seen in a run (older chats name retired models). */
export function modelLabel(id: string | undefined): string {
  if (id === 'deepseek-reasoner') return 'DeepSeek Thinking'
  if (id === 'deepseek-chat') return 'DeepSeek'
  return DEEPSEEK_MODELS.find((m) => m.id === apiModel(id))?.label ?? 'DeepSeek'
}

/** How many tool steps a run may take for each effort level, given the base setting. */
export function stepBudget(effort: EffortLevel, base: number): number {
  const b = Math.max(5, Math.min(300, base || 60))
  return effort === 'max' ? Math.min(300, b * 2) : effort === 'low' ? Math.max(15, Math.round(b * 0.6)) : b
}

/**
 * DeepSeek's prices in US dollars per million tokens (api-docs.deepseek.com, December 2026),
 * off-peak. Peak hours cost double: 01:00–04:00 and 06:00–10:00 UTC, Monday to Friday.
 */
export const PRICES: Record<string, { hit: number; miss: number; out: number }> = {
  'deepseek-flash': { hit: 0.003, miss: 0.15, out: 0.6 },
  'deepseek-v4-pro': { hit: 0.022, miss: 0.66, out: 1.98 }
}

/** Whether DeepSeek bills a moment at its peak rate. Chinese public holidays aren't counted. */
export function isPeak(at: number): boolean {
  const d = new Date(at)
  const day = d.getUTCDay()
  if (day === 0 || day === 6) return false
  const h = d.getUTCHours()
  return (h >= 1 && h < 4) || (h >= 6 && h < 10)
}

/** What a run cost, estimated from its tokens and when it ran. */
export function estimateCost(model: string | undefined, usage: { inputTokens?: number; outputTokens?: number; cachedTokens?: number }, at: number): number {
  const p = PRICES[apiModel(model)] ?? PRICES['deepseek-flash']
  const cached = Math.max(0, usage.cachedTokens ?? 0)
  const fresh = Math.max(0, (usage.inputTokens ?? 0) - cached)
  const usd = (cached * p.hit + fresh * p.miss + Math.max(0, usage.outputTokens ?? 0) * p.out) / 1_000_000
  return isPeak(at) ? usd * 2 : usd
}

/** "$0.0042", "$0.31", "$12.40": enough digits to show a cheap run isn't free. */
export function formatCost(usd: number): string {
  if (usd <= 0) return '$0'
  if (usd < 0.01) return `$${usd.toFixed(4).replace(/0+$/, '')}`
  if (usd < 10) return `$${usd.toFixed(2)}`
  return `$${usd.toFixed(1)}`
}

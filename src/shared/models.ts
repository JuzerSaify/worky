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

/** How hard the model reasons before it answers: off, or DeepSeek's reasoning_effort. */
export type Thinking = 'off' | 'low' | 'high' | 'max'

/** Model names DeepSeek retired, mapped to what Worky uses now. */
const RETIRED: Record<string, string> = {
  'deepseek-chat': 'deepseek-flash',
  'deepseek-reasoner': 'deepseek-flash',
  'deepseek-v4-flash': 'deepseek-flash',
  'deepseek-v4-flash-vision-exp': 'deepseek-flash'
}

/**
 * Worky's one effort control, and what each level really sends to DeepSeek.
 *
 * DeepSeek has fewer real levels than five: thinking is on or off, and reasoning_effort takes only
 * low, high and max (it reads medium and xhigh as high). So Worky's levels are combinations of a
 * model and a thinking setting, and High and Extra high think equally hard: Extra high and Max
 * move to V4 Pro, DeepSeek's strongest model. Computer use always runs on Flash, the model
 * DeepSeek trained for it (V4 Pro isn't, and can't see images), at the same thinking setting.
 */
export const EFFORT_META: Record<EffortLevel, { label: string; short: string; description: string; model: 'deepseek-flash' | 'deepseek-v4-pro'; thinking: Thinking; sends: string }> = {
  low: {
    label: 'Low',
    short: 'Low',
    description: 'Answers straight away without thinking first. Quick questions and small edits.',
    model: 'deepseek-flash',
    thinking: 'off',
    sends: 'Flash, thinking off'
  },
  medium: {
    label: 'Medium',
    short: 'Med',
    description: 'Thinks briefly before each step. Everyday tasks.',
    model: 'deepseek-flash',
    thinking: 'low',
    sends: 'Flash, thinking low'
  },
  high: {
    label: 'High',
    short: 'High',
    description: 'Thinks hard before each step. Multi-step work and tricky bugs.',
    model: 'deepseek-flash',
    thinking: 'high',
    sends: 'Flash, thinking high'
  },
  xhigh: {
    label: 'Extra high',
    short: 'XHigh',
    description: 'DeepSeek’s strongest model, thinking hard. Hard bugs, migrations, architecture. About 4× the price.',
    model: 'deepseek-v4-pro',
    thinking: 'high',
    sends: 'V4 Pro, thinking high'
  },
  max: {
    label: 'Max',
    short: 'Max',
    description: 'V4 Pro at its longest thinking, with twice the step budget. The hardest problems.',
    model: 'deepseek-v4-pro',
    thinking: 'max',
    sends: 'V4 Pro, thinking max'
  }
}

/** The plain-words note shown under the effort control. */
export const EFFORT_NOTE =
  'DeepSeek has three thinking levels (low, high, max) plus off, and two models. Worky’s five levels combine them, so High and Extra high think equally hard; Extra high uses V4 Pro. Computer use always runs on Flash, the model trained for it.'

const LEVELS: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']

/** A saved effort, with the old Auto (and anything unknown) read as Medium. */
export function normalizeEffort(effort: string | undefined): EffortLevel {
  return LEVELS.includes(effort as EffortLevel) ? (effort as EffortLevel) : 'medium'
}

/**
 * Effort from settings saved before 0.9.5, which had Auto and a separate model pin. Auto reads as
 * Medium; a V4 Pro pin keeps V4 Pro (Extra high, or Max if that was already chosen).
 */
export function migrateEffort(effort: string | undefined, pinnedModel?: string): EffortLevel {
  const level = normalizeEffort(effort)
  if (pinnedModel === 'deepseek-v4-pro' && level !== 'max') return 'xhigh'
  return level
}

/** How much thinking an effort level gets. */
export function thinkingFor(effort: EffortLevel): Thinking {
  return EFFORT_META[effort]?.thinking ?? 'low'
}

/** The model for an effort level; computer use stays on Flash. */
export function modelFor(effort: EffortLevel, opts: { computerUse?: boolean } = {}): DeepSeekModel {
  const id = opts.computerUse ? 'deepseek-flash' : (EFFORT_META[effort]?.model ?? 'deepseek-flash')
  return DEEPSEEK_MODELS.find((m) => m.id === id) ?? DEEPSEEK_MODELS[0]
}

/** Exactly what one effort level sends to DeepSeek. */
export function effortSettings(effort: EffortLevel, opts: { computerUse?: boolean; live?: boolean } = {}): { model: DeepSeekModel; thinking: Thinking } {
  // Live answers in a beat: no thinking up to Medium (a step that failed gets a think before the
  // next one); High and above think as usual. It always runs on Flash, which sees the screen.
  const quick = opts.live && (effort === 'low' || effort === 'medium')
  return { model: modelFor(effort, { computerUse: opts.computerUse || opts.live }), thinking: quick ? 'off' : thinkingFor(effort) }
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

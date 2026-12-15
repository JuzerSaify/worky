import type { EffortLevel } from './types'

/**
 * The DeepSeek models Worky thinks with. Fast answers in one pass; Thinking reasons step by
 * step before it acts (both call tools). The ids are DeepSeek's stable API aliases, which
 * always point at DeepSeek's current model.
 */
export interface DeepSeekModel {
  id: string
  label: string
  description: string
  thinking: boolean
}

export const DEEPSEEK_MODELS: DeepSeekModel[] = [
  { id: 'deepseek-chat', label: 'DeepSeek', description: 'Fast, calls tools, very low cost', thinking: false },
  { id: 'deepseek-reasoner', label: 'DeepSeek Thinking', description: 'Reasons step by step before it acts', thinking: true }
]

export type ModelChoice = 'auto' | 'deepseek-chat' | 'deepseek-reasoner'

export const EFFORT_META: Record<EffortLevel, { label: string; short: string; description: string }> = {
  low: { label: 'Fast', short: 'Fast', description: 'Quick answers and small, obvious edits.' },
  medium: { label: 'Standard', short: 'Std', description: 'Everyday tasks with a little planning.' },
  high: { label: 'Thinking', short: 'Think', description: 'Multi-step work that needs careful reasoning.' },
  xhigh: { label: 'Deep thinking', short: 'Deep', description: 'Hard bugs, migrations and architecture.' },
  max: { label: 'Heavy', short: 'Heavy', description: 'Everything the model has, with a longer step budget.' }
}

/** The model for an effort level: thinking from "high" up, unless the person picked one model for everything. */
export function modelFor(effort: EffortLevel, choice: ModelChoice | string | undefined = 'auto'): DeepSeekModel {
  const pinned = DEEPSEEK_MODELS.find((m) => m.id === choice)
  if (pinned) return pinned
  return effort === 'high' || effort === 'xhigh' || effort === 'max' ? DEEPSEEK_MODELS[1] : DEEPSEEK_MODELS[0]
}

/** A label for a model id seen in a run (older chats may name other agents' models). */
export function modelLabel(id: string | undefined): string {
  return DEEPSEEK_MODELS.find((m) => m.id === id)?.label ?? 'DeepSeek'
}

/** How many tool steps a run may take for each effort level, given the base setting. */
export function stepBudget(effort: EffortLevel, base: number): number {
  const b = Math.max(5, Math.min(300, base || 60))
  return effort === 'max' ? Math.min(300, b * 2) : effort === 'low' ? Math.max(15, Math.round(b * 0.6)) : b
}

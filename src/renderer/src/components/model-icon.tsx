import { useId } from 'react'
import type { ProviderId } from '@shared/types'
import { ProviderIcon } from '@/components/brand'
import { Cpu } from '@/components/icons'
import { cn } from '@/lib/utils'
import claudeSvg from '@/assets/providers/claude.svg?raw'
import deepseekSvg from '@/assets/providers/deepseek.svg?raw'
import openaiSvg from '@/assets/models/openai.svg?raw'
import geminiSvg from '@/assets/models/gemini.svg?raw'
import grokSvg from '@/assets/models/grok.svg?raw'
import qwenSvg from '@/assets/models/qwen.svg?raw'
import mistralSvg from '@/assets/models/mistral.svg?raw'
import moonshotSvg from '@/assets/models/moonshot.svg?raw'
import metaSvg from '@/assets/models/meta.svg?raw'

/**
 * Models are shown by who made them (Claude, GPT, Gemini, DeepSeek…), not by the command-line
 * agent that runs them. Marks from @thesvg/icons (MIT) and Simple Icons (CC0); trademarks belong
 * to their owners and appear only to identify each model.
 */
export type ModelFamily = 'claude' | 'openai' | 'gemini' | 'deepseek' | 'grok' | 'qwen' | 'mistral' | 'kimi' | 'meta' | 'local' | 'other'

const SVG: Partial<Record<ModelFamily, string>> = {
  claude: claudeSvg,
  deepseek: deepseekSvg,
  openai: openaiSvg,
  gemini: geminiSvg,
  grok: grokSvg,
  qwen: qwenSvg,
  mistral: mistralSvg,
  kimi: moonshotSvg,
  meta: metaSvg
}

/** Brand colour for marks drawn in one colour; the rest follow the text colour. */
const TINT: Partial<Record<ModelFamily, string>> = { gemini: '#3186ff', qwen: '#615ced', mistral: '#fa520f', meta: '#0467df' }

const BY_PROVIDER: Record<ProviderId, ModelFamily> = { claude: 'claude', codex: 'openai', agy: 'gemini', deepseek: 'deepseek', opencode: 'other' }

/** Who made a model, from its id or name, else from the agent that runs it. */
export function modelFamily(provider: ProviderId, model?: string, label?: string): ModelFamily {
  const s = `${model ?? ''} ${label ?? ''}`.toLowerCase()
  if (s.startsWith('local:')) return 'local'
  if (/claude|opus|sonnet|haiku|fable|anthropic/.test(s)) return 'claude'
  if (/\bgpt|openai|\bo[1-9]\b|codex/.test(s)) return 'openai'
  if (/gemini|gemma|google/.test(s)) return 'gemini'
  if (/deepseek/.test(s)) return 'deepseek'
  if (/grok|xai/.test(s)) return 'grok'
  if (/qwen|alibaba/.test(s)) return 'qwen'
  if (/mistral|codestral|devstral|magistral/.test(s)) return 'mistral'
  if (/kimi|moonshot/.test(s)) return 'kimi'
  if (/llama|meta/.test(s)) return 'meta'
  return BY_PROVIDER[provider]
}

const DEFAULT_NAME: Record<ProviderId, string> = { claude: 'Claude', codex: 'GPT', agy: 'Gemini', deepseek: 'DeepSeek', opencode: 'OpenCode' }

/** A model's name as people know it: "Claude Opus 5.5", "GPT-6.2 Sol", "DeepSeek Chat". */
export function modelName(provider: ProviderId, label?: string): string {
  const l = (label ?? '').trim()
  if (!l || /^default$/i.test(l)) return DEFAULT_NAME[provider]
  if (provider === 'claude' && !/claude/i.test(l)) return `Claude ${l}`
  return l
}

export function ModelIcon({ provider, model, label, size = 16, className }: { provider: ProviderId; model?: string; label?: string; size?: number; className?: string }) {
  const family = modelFamily(provider, model, label)
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const svg = SVG[family]
  if (family === 'local') return <Cpu className={cn('shrink-0 text-muted-foreground', className)} style={{ width: size, height: size }} aria-label="On this computer" />
  if (!svg) return <ProviderIcon id={provider} size={size} className={className} />
  return (
    <span
      role="img"
      aria-label={family}
      className={cn('inline-flex shrink-0 items-center justify-center text-foreground [&>svg]:size-full', className)}
      style={{ width: size, height: size, color: TINT[family] }}
      dangerouslySetInnerHTML={{ __html: svg.replace(/lobe-icons-[\w-]+/g, (m) => `${m}-${uid}`) }}
    />
  )
}

import { ProviderIcon } from '@/components/brand'
import { modelLabel } from '@shared/models'

/** A model's name as people know it: "DeepSeek Flash", "DeepSeek V4 Pro". */
export function modelName(_provider?: string, label?: string, model?: string): string {
  const l = (label ?? '').trim()
  if (l && !/^default$/i.test(l)) return l
  return modelLabel(model)
}

/** The mark of the model that answered. Worky runs on DeepSeek; chats from older versions show it too. */
export function ModelIcon({ size = 16, className }: { provider?: string; model?: string; label?: string; size?: number; className?: string }) {
  return <ProviderIcon size={size} className={className} />
}

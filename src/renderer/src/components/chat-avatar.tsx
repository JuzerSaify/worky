import type { ProviderId } from '@shared/types'
import { ModelIcon } from '@/components/model-icon'
import { MessageSquare } from '@/components/icons'
import { cn } from '@/lib/utils'

/**
 * A chat's face: the mark of the model that last answered, on a quiet circle. Only Worky and bots
 * are the mascot, so a list of chats never reads as a list of bots.
 */
export function ChatAvatar({ agent, model, label, size = 38, className }: { agent?: ProviderId | null; model?: string; label?: string; size?: number; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn('inline-flex shrink-0 items-center justify-center rounded-full border border-border/70 bg-card text-muted-foreground', className)}
      style={{ width: size, height: size }}
    >
      {agent ? <ModelIcon provider={agent} model={model} label={label} size={Math.round(size * 0.46)} /> : <MessageSquare style={{ width: size * 0.44, height: size * 0.44 }} />}
    </span>
  )
}

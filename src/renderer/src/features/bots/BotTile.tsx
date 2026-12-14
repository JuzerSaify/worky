import type { Bot, BotDraft } from '@/store/bots'
import { cn } from '@/lib/utils'

/** A bot's face: its emoji on a soft tile in its own hue. */
export function BotTile({ bot, size = 40, className }: { bot: Pick<Bot | BotDraft, 'emoji' | 'hue'>; size?: number; className?: string }) {
  return (
    <span
      className={cn('bot-tile inline-flex shrink-0 items-center justify-center select-none', className)}
      style={{ '--bot-h': bot.hue, width: size, height: size, borderRadius: size * 0.3, fontSize: size * 0.5 } as React.CSSProperties}
      aria-hidden
    >
      {bot.emoji}
    </span>
  )
}

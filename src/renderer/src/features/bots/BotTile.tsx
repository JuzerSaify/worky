import type { Bot, BotDraft } from '@/store/bots'
import { Mascot, type MascotMood } from '@/features/mascot/Mascot'
import { cn } from '@/lib/utils'

/**
 * A bot's face: the Worky mascot in the bot's own shape and colour, on a soft tile of that colour.
 * Still by default (lists show many); `live` makes it move and react like the main mascot.
 */
export function BotTile({
  bot,
  size = 40,
  mood = 'idle',
  live = false,
  tile = true,
  className
}: {
  bot: Pick<Bot | BotDraft, 'look' | 'hue'>
  size?: number
  mood?: MascotMood
  live?: boolean
  tile?: boolean
  className?: string
}) {
  // Small tiles show the cropped avatar; big ones the whole character with room to move.
  const inner = !tile ? size : size >= 60 ? Math.round(size * 0.92) : Math.round(size * 0.66)
  return (
    <span
      className={cn('inline-flex shrink-0 items-center justify-center overflow-hidden', tile && 'bot-tile', className)}
      style={{ '--bot-h': bot.hue, width: size, height: size, borderRadius: tile ? size * 0.3 : undefined } as React.CSSProperties}
      aria-hidden={!live}
    >
      <Mascot size={inner} look={bot.look} hue={bot.hue} mood={mood} still={!live} track={live} interactive={live} className={tile && inner >= 40 ? 'translate-y-[6%]' : undefined} />
    </span>
  )
}

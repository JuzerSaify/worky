import { useId } from 'react'
import { PROVIDERS } from '@shared/providers'
import type { ProviderId } from '@shared/types'
import { cn } from '@/lib/utils'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import claudeSvg from '@/assets/providers/claude.svg?raw'
import codexSvg from '@/assets/providers/codex.svg?raw'
import agySvg from '@/assets/providers/agy.svg?raw'
import opencodeSvg from '@/assets/providers/opencode.svg?raw'

/** The Worky mark: a monochrome tile with a single continuous "W" stroke. Inverts with the theme. */
export function Logo({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={cn('shrink-0 text-foreground', className)} aria-label="Worky">
      <rect width="32" height="32" rx="9" fill="currentColor" />
      <path
        d="M8 11.5 11.9 21 16 13.6 20.1 21 24 11.5"
        fill="none"
        stroke="var(--background)"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

const ICONS: Record<ProviderId, string> = { claude: claudeSvg, codex: codexSvg, agy: agySvg, opencode: opencodeSvg }

/** The provider's real brand mark (from their favicon / brand kit). */
export function ProviderIcon({ id, size = 16, className }: { id: ProviderId; size?: number; className?: string }) {
  // Masks and gradients inside the SVGs need ids that are unique per instance.
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const svg = ICONS[id].replace(/lobe-icons-[\w-]+/g, (m) => `${m}-${uid}`)
  return (
    <span
      role="img"
      aria-label={PROVIDERS[id].name}
      className={cn('inline-flex shrink-0 items-center justify-center text-foreground [&>svg]:size-full', className)}
      style={{ width: size, height: size }}
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}

/** Provider mark on a soft neutral tile, for cards and lists. */
export function ProviderTile({ id, size = 36, className }: { id: ProviderId; size?: number; className?: string }) {
  return (
    <span
      className={cn('inline-flex shrink-0 items-center justify-center rounded-[10px] border bg-background', className)}
      style={{ width: size, height: size }}
    >
      <ProviderIcon id={id} size={Math.round(size * 0.5)} />
    </span>
  )
}

/** The user's avatar: initials on a neutral tile (shadcn Avatar). */
export function UserAvatar({ name, className }: { name: string; className?: string }) {
  const initials =
    name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0]?.toUpperCase() ?? '')
      .join('') || 'Y'
  return (
    <Avatar className={cn('size-8', className)}>
      <AvatarFallback className="bg-foreground text-[12px] font-semibold text-background">{initials}</AvatarFallback>
    </Avatar>
  )
}

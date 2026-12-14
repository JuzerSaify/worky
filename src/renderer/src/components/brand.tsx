import { useId } from 'react'
import { PROVIDERS } from '@shared/providers'
import type { ProviderId } from '@shared/types'
import { cn } from '@/lib/utils'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import claudeSvg from '@/assets/providers/claude.svg?raw'
import codexSvg from '@/assets/providers/codex.svg?raw'
import agySvg from '@/assets/providers/agy.svg?raw'
import opencodeSvg from '@/assets/providers/opencode.svg?raw'
import deepseekSvg from '@/assets/providers/deepseek.svg?raw'

/** The Worky mark: a monochrome tile with a single continuous "W" stroke. Inverts with the theme. */
/**
 * The Worky mark: a W whose last stroke rises past the first, like a tick — work, done.
 * Ink tile, paper stroke; it inverts with the theme.
 */
export function Logo({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={cn('shrink-0', className)} role="img" aria-label="Worky">
      <rect width="32" height="32" rx="8" fill="var(--foreground)" />
      <path d="M7.4 12 11.8 21.4 16 14.3 20.2 21.4 25.1 9" fill="none" stroke="var(--background)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

/** The mark with the Worky wordmark. */
export function Wordmark({ size = 22, className }: { size?: number; className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2', className)}>
      <Logo size={size} />
      <span className="font-semibold tracking-[-0.02em]" style={{ fontSize: Math.round(size * 0.74) }}>
        Worky
      </span>
    </span>
  )
}

const ICONS: Record<ProviderId, string> = { claude: claudeSvg, codex: codexSvg, agy: agySvg, opencode: opencodeSvg, deepseek: deepseekSvg }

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
      <AvatarFallback className="bg-brand-soft text-[12px] font-semibold text-brand">{initials}</AvatarFallback>
    </Avatar>
  )
}

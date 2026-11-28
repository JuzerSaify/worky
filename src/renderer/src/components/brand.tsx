import { PROVIDERS, PROVIDER_COLORS } from '@shared/providers'
import type { ProviderId } from '@shared/types'
import { cn } from '@/lib/utils'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'

/** The Worky mark: a soft tile with a continuous "W" stroke and a spark. */
export function Logo({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" className={cn('shrink-0', className)} aria-label="Worky">
      <defs>
        <linearGradient id="worky-g" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#7676f0" />
          <stop offset="1" stopColor="#4848c4" />
        </linearGradient>
      </defs>
      <rect width="32" height="32" rx="8.5" fill="url(#worky-g)" />
      <path d="M7.6 11.2 11.6 21.6 16 13.4 20.4 21.6 24.4 11.2" fill="none" stroke="#fff" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="24.6" cy="7.6" r="1.7" fill="#fff" opacity="0.92" />
    </svg>
  )
}

const MONO: Record<ProviderId, string> = { claude: 'C', codex: 'X', agy: 'A', opencode: 'O' }

export function providerMonogram(id: ProviderId): string {
  return MONO[id]
}

/** Neutral monogram tile per agent (no third-party logos). */
export function ProviderMark({ id, size = 28, className }: { id: ProviderId; size?: number; className?: string }) {
  const color = PROVIDER_COLORS[id]
  return (
    <span
      title={PROVIDERS[id].name}
      className={cn('inline-flex shrink-0 items-center justify-center rounded-[28%] font-semibold', className)}
      style={{
        width: size,
        height: size,
        fontSize: size * 0.44,
        color,
        background: `color-mix(in oklab, ${color} 13%, transparent)`
      }}
    >
      {MONO[id]}
    </span>
  )
}

/** Compact agent indicator: a coloured dot with a soft halo. */
export function ProviderDot({ id, className }: { id: ProviderId; className?: string }) {
  const color = PROVIDER_COLORS[id]
  return (
    <span
      className={cn('inline-block size-2 shrink-0 rounded-full', className)}
      style={{ background: color, boxShadow: `0 0 0 3px color-mix(in oklab, ${color} 20%, transparent)` }}
    />
  )
}

/** The user's avatar: initials on the brand gradient (shadcn Avatar). */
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
      <AvatarFallback className="bg-gradient-to-br from-[#8b8bf5] via-[#5b5bd6] to-[#4444b4] text-[12px] font-semibold text-white">
        {initials}
      </AvatarFallback>
    </Avatar>
  )
}

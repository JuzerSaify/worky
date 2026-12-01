import { useEffect, useMemo, useState } from 'react'
import type { ConnectorDef } from '@shared/connectors'
import { cn } from '@/lib/utils'

/**
 * The brand marks are 130 KB of SVG text, needed only once a connector shows up. They load the
 * first time a logo is drawn, and every logo after that is instant.
 */
let logos: Record<string, string> | null = null
let loading: Promise<Record<string, string>> | null = null
function loadLogos(): Promise<Record<string, string>> {
  loading ??= import('./logos').then((m) => (logos = m.LOGOS))
  return loading
}

function useLogo(key: string): string | undefined {
  const [, ready] = useState(logos !== null)
  useEffect(() => {
    if (!logos) void loadLogos().then(() => ready(true))
  }, [])
  return logos?.[key]
}

/** The service’s own mark on a white tile, the way app icons sit in both themes. */
export function ConnectorLogo({ def, size = 36, bare }: { def: ConnectorDef; size?: number; bare?: boolean }) {
  const key = def.id.startsWith('cloudflare_') ? 'cloudflare' : def.id.replace(/^app:/, '')
  const svg = useLogo(key)
  const src = useMemo(() => (svg ? 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg) : null), [svg])
  const known = logos !== null
  // Bare: just the mark, for small inline use (the "Connect apps" button).
  if (bare) {
    if (src) return <img src={src} alt="" draggable={false} className="object-contain" style={{ width: size, height: size }} />
    // A custom app with no mark: its initial, so the button still shows something for it.
    return (
      <span className="inline-flex items-center justify-center rounded-[4px] bg-foreground/10 font-semibold text-foreground/80" style={{ width: size, height: size, fontSize: Math.round(size * 0.6) }}>
        {known ? def.name.charAt(0).toUpperCase() : ''}
      </span>
    )
  }
  return (
    <div
      className="grid shrink-0 place-items-center bg-white shadow-[0_0_0_1px_rgb(0_0_0/0.08),0_1px_2px_rgb(0_0_0/0.04)] dark:shadow-[0_0_0_1px_rgb(255_255_255/0.08)]"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }}
    >
      {src ? (
        <img src={src} alt="" draggable={false} className={cn('object-contain', size < 24 ? 'size-[72%]' : 'size-[58%]')} />
      ) : known ? (
        <span className="font-semibold tracking-[-0.02em] text-[#101214]" style={{ fontSize: Math.round(size * 0.42) }}>
          {def.name.charAt(0).toUpperCase()}
        </span>
      ) : null}
    </div>
  )
}

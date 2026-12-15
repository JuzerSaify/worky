import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

/**
 * What a panel shows with nothing in it yet: an icon on a soft tile (or any art), a short title,
 * one or two lines on what will appear and how, and optionally the action that gets you there.
 * Every empty panel in Worky uses this, so they read as one family.
 */
export function EmptyState({ icon, art, title, children, actions, className }: { icon?: ReactNode; art?: ReactNode; title: string; children?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn('rise-in flex h-full flex-col items-center justify-center px-8 text-center', className)}>
      {art ?? (icon && <span className="flex size-12 items-center justify-center rounded-2xl bg-muted text-muted-foreground [&_svg]:size-5">{icon}</span>)}
      <h3 className={cn('text-[14.5px] font-medium', art || icon ? 'mt-4' : '')}>{title}</h3>
      {children && <p className="mt-1.5 max-w-[290px] text-[13px] leading-relaxed text-muted-foreground">{children}</p>}
      {actions && <div className="mt-5 flex flex-wrap justify-center gap-2">{actions}</div>}
    </div>
  )
}

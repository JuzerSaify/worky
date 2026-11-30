import type { ReactNode } from 'react'
import { LoaderCircle } from '@/components/icons'
import { cn } from '@/lib/utils'

export function Spinner({ className }: { className?: string }) {
  return <LoaderCircle className={cn('size-4 animate-spin text-muted-foreground', className)} />
}

/** A settings row: label + description on the left, control on the right. */
export function Field({ label, description, children }: { label: ReactNode; description?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 py-4">
      <div className="min-w-0">
        <div className="text-sm font-medium">{label}</div>
        {description && <div className="mt-0.5 text-[13px] leading-relaxed text-muted-foreground">{description}</div>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  className
}: {
  value: T
  onChange: (v: T) => void
  options: Array<{ value: T; label: ReactNode }>
  className?: string
}) {
  return (
    <div role="radiogroup" className={cn('inline-flex h-9 items-center rounded-lg bg-muted p-[3px]', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={value === o.value}
          onClick={() => onChange(o.value)}
          className={cn(
            'inline-flex h-full items-center justify-center rounded-md px-3 text-[13px] font-medium transition-all',
            value === o.value ? 'bg-background text-foreground shadow-sm dark:bg-accent' : 'text-muted-foreground hover:text-foreground'
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}

/** Large selectable card (radio semantics) used in onboarding and settings. */
export function OptionCard({
  selected,
  onClick,
  icon,
  title,
  description,
  badge,
  disabled,
  className
}: {
  selected: boolean
  onClick: () => void
  icon?: ReactNode
  title: ReactNode
  description?: ReactNode
  badge?: ReactNode
  disabled?: boolean
  className?: string
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-pressed={selected}
      className={cn(
        'flex w-full items-center gap-3.5 rounded-xl border bg-card p-3.5 text-left transition-all disabled:pointer-events-none disabled:opacity-45',
        selected ? 'border-foreground/80 ring-1 ring-foreground/80' : 'hover:border-foreground/20 hover:bg-accent/40',
        className
      )}
    >
      {icon && (
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-foreground [&_svg]:size-[18px]">{icon}</span>
      )}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2 text-sm font-medium">
          {title}
          {badge}
        </span>
        {description && <span className="mt-0.5 block text-[13px] leading-snug text-muted-foreground">{description}</span>}
      </span>
      <span
        className={cn(
          'flex size-[18px] shrink-0 items-center justify-center rounded-full border transition-colors',
          selected ? 'border-foreground bg-foreground' : 'border-input'
        )}
      >
        {selected && <span className="size-1.5 rounded-full bg-background" />}
      </span>
    </button>
  )
}

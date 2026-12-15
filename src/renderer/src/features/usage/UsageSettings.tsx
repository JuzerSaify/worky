import { useEffect, useState } from 'react'
import { ExternalLink, RotateCw } from '@/components/icons'
import { cacheRate, compactNumber, type UsageRange } from '@shared/usage'
import { formatCost, modelLabel } from '@shared/models'
import { useApp } from '@/store/app'
import { Input } from '@/components/ui/input'
import { useUsage } from '@/store/usage'
import { Button } from '@/components/ui/button'
import { Segmented } from '@/components/form'
import { ProviderIcon } from '@/components/brand'
import { cn } from '@/lib/utils'

/** "1h 12m", "48m", "35s" for time spent working. */
export function workTime(ms: number): string {
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.round(s / 60)
  if (m < 60) return `${m}m`
  return `${Math.floor(m / 60)}h ${m % 60 ? `${m % 60}m` : ''}`.trim()
}

/** Tokens per day as bars, today last and darkest. */
function Bars({ days }: { days: number[] }) {
  const max = Math.max(1, ...days)
  const label = (i: number) => {
    const d = new Date()
    d.setDate(d.getDate() - (days.length - 1 - i))
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
  }
  return (
    <div className="flex h-24 items-end gap-1" role="img" aria-label="Tokens per day">
      {days.map((v, i) => (
        <span
          key={i}
          title={`${label(i)}: ${compactNumber(v)} tokens`}
          className={cn('min-w-[4px] flex-1 rounded-[2px] transition-[height] duration-500', i === days.length - 1 ? 'bg-brand' : 'bg-foreground/20 hover:bg-foreground/35')}
          style={{ height: `${v ? Math.max(6, (v / max) * 100) : 3}%` }}
        />
      ))}
    </div>
  )
}

export function UsageSettings() {
  const snap = useUsage((s) => s.snap)
  const refreshing = useUsage((s) => s.refreshing)
  const refresh = useUsage((s) => s.refresh)
  const [range, setRange] = useState<UsageRange>('7d')
  useEffect(() => void refresh(), [refresh])

  const u = snap?.ranges[range]
  const daily = range === '1d' ? (snap?.ranges['7d'].daily ?? []) : (u?.daily ?? [])
  const models = Object.entries(u?.models ?? {}).sort((a, b) => b[1] - a[1])
  const stats: Array<[string, string]> = [
    ['Tasks', u ? `${u.runs}${u.failed ? ` · ${u.failed} stopped` : ''}` : '–'],
    ['Time working', u ? workTime(u.durationMs) : '–'],
    ['Tokens', u ? compactNumber(u.inputTokens + u.outputTokens) : '–'],
    ['Spent', u ? formatCost(u.costUsd) : '–']
  ]
  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[19px] font-medium tracking-[-0.015em]">Usage</h2>
          <p className="mt-1 text-sm text-muted-foreground">The work Worky ran on DeepSeek from this computer.</p>
        </div>
        <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={() => void refresh()} disabled={refreshing}>
          <RotateCw className={cn(refreshing && 'animate-spin')} /> Refresh
        </Button>
      </div>

      <div className="mt-6">
        <Segmented
          value={range}
          onChange={setRange}
          options={[
            { value: '1d', label: 'Today' },
            { value: '7d', label: '7 days' },
            { value: '30d', label: '30 days' }
          ]}
        />
      </div>

      <dl className="mt-5 grid grid-cols-4 gap-4">
        {stats.map(([k, v]) => (
          <div key={k}>
            <dt className="text-[12px] text-muted-foreground">{k}</dt>
            <dd className="mt-0.5 text-[22px] font-medium tracking-[-0.02em] tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-6 rounded-xl border bg-card p-5">
        <div className="mb-3 flex items-center justify-between text-[12.5px] text-muted-foreground">
          <span>Tokens per day{range === '1d' ? ', last 7 days' : ''}</span>
          {u && u.inputTokens > 0 && <span className="tabular-nums">{compactNumber(u.inputTokens)} in · {compactNumber(u.outputTokens)} out · {cacheRate(u)}% from cache</span>}
        </div>
        {daily.some(Boolean) ? <Bars days={daily} /> : <p className="py-8 text-center text-sm text-muted-foreground">No tasks in this period yet.</p>}
        {models.length > 0 && (
          <div className="mt-4 flex flex-wrap gap-x-5 gap-y-2 border-t pt-4">
            {models.map(([id, n]) => (
              <span key={id} className="flex items-center gap-2 text-[13px]">
                <ProviderIcon size={15} />
                {modelLabel(id)}
                <span className="text-muted-foreground tabular-nums">{n} task{n === 1 ? '' : 's'}</span>
              </span>
            ))}
          </div>
        )}
      </div>
      <Budget spent={snap?.monthCostUsd ?? 0} />

      <p className="mt-4 flex flex-wrap items-center gap-1 text-[12px] leading-relaxed text-muted-foreground">
        Costs are estimates from DeepSeek’s published prices, double during its peak hours. DeepSeek bills per token from your API balance.
        <button className="inline-flex items-center gap-1 font-medium text-foreground hover:underline" onClick={() => window.worky.shell.openExternal('https://platform.deepseek.com/usage')}>
          See your balance <ExternalLink className="size-3" />
        </button>
      </p>
    </div>
  )
}

/** This month's spend against an optional budget; at the budget, Worky stops before starting new tasks. */
function Budget({ spent }: { spent: number }) {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const budget = settings.deepseek?.monthlyBudget ?? 0
  const [draft, setDraft] = useState(budget ? String(budget) : '')
  useEffect(() => setDraft(budget ? String(budget) : ''), [budget])
  const save = () => {
    const n = Math.max(0, Math.round((Number(draft.replace(/[^0-9.]/g, '')) || 0) * 100) / 100)
    if (n !== budget) void update({ deepseek: { ...settings.deepseek, monthlyBudget: n } })
    setDraft(n ? String(n) : '')
  }
  const share = budget > 0 ? Math.min(1, spent / budget) : 0
  const month = new Date().toLocaleDateString(undefined, { month: 'long' })
  return (
    <div className="mt-4 rounded-xl border bg-card p-5">
      <div className="flex items-start justify-between gap-6">
        <div>
          <div className="text-[13.5px] font-medium">Spent in {month}</div>
          <div className="mt-0.5 text-[22px] font-medium tracking-[-0.02em] tabular-nums">
            {formatCost(spent)}
            {budget > 0 && <span className="text-[14px] font-normal text-muted-foreground"> of {formatCost(budget)}</span>}
          </div>
        </div>
        <label className="flex flex-col items-end gap-1.5">
          <span className="text-[12px] text-muted-foreground">Monthly budget</span>
          <span className="relative">
            <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[13px] text-muted-foreground">$</span>
            <Input
              value={draft}
              inputMode="decimal"
              placeholder="No limit"
              onChange={(e) => setDraft(e.target.value)}
              onBlur={save}
              onKeyDown={(e) => e.key === 'Enter' && (e.currentTarget as HTMLInputElement).blur()}
              className="h-8 w-28 pl-6 text-right tabular-nums"
              aria-label="Monthly budget in US dollars"
            />
          </span>
        </label>
      </div>
      {budget > 0 && (
        <>
          <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-muted" role="progressbar" aria-valuenow={Math.round(share * 100)} aria-valuemin={0} aria-valuemax={100}>
            <div className={cn('h-full rounded-full transition-[width] duration-500', share >= 1 ? 'bg-destructive' : share >= 0.8 ? 'bg-warning' : 'bg-foreground/70')} style={{ width: `${share * 100}%` }} />
          </div>
          <p className="mt-2 text-[12px] text-muted-foreground">
            {share >= 1 ? 'Budget reached: Worky won’t start new tasks until next month or until you raise it.' : `${formatCost(Math.max(0, budget - spent))} left this month. At the budget, Worky stops before starting new tasks.`}
          </p>
        </>
      )}
    </div>
  )
}

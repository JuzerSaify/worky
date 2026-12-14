import { useEffect, useState } from 'react'
import { RotateCw } from '@/components/icons'
import { PROVIDERS } from '@shared/providers'
import { PROVIDER_IDS, type ProviderId } from '@shared/types'
import { AGY_USAGE_MIN, compactNumber, pressure, totals, untilText, versionAtLeast, type LimitWindow, type ProviderUsage, type UsageRange } from '@shared/usage'
import { useApp } from '@/store/app'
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

/** Colour by how close a window is to its limit: ink until 80%, then warning, then danger. */
export const meterTone = (p: number) => (p >= 95 ? 'bg-destructive' : p >= 80 ? 'bg-warning' : 'bg-foreground')
const textTone = (p: number) => (p >= 95 ? 'text-destructive' : p >= 80 ? 'text-warning' : 'text-muted-foreground')

function WindowRow({ w }: { w: LimitWindow }) {
  const now = Date.now()
  const stale = w.resetsAt !== undefined && w.resetsAt <= now
  const used = stale ? 0 : (w.usedPercent ?? (w.status === 'limited' ? 100 : null))
  return (
    <div className="grid grid-cols-[156px_minmax(0,1fr)_184px] items-center gap-4 py-1.5">
      <span className="truncate text-[13px]">{w.label}</span>
      <div className="h-1.5 overflow-hidden rounded-full bg-accent" role="meter" aria-valuenow={used ?? undefined} aria-valuemin={0} aria-valuemax={100} aria-label={`${w.label} limit used`}>
        {used !== null && <div className={cn('h-full rounded-full transition-[width] duration-500', meterTone(used))} style={{ width: `${Math.max(used, 1.5)}%` }} />}
      </div>
      <span className="text-right text-[12.5px] whitespace-nowrap text-muted-foreground tabular-nums">
        {used === null ? (
          <span className={w.status === 'warning' ? 'text-warning' : ''}>{w.status === 'warning' ? 'Close to the limit' : 'In use'}</span>
        ) : (
          <span className={textTone(used)}>{Math.round(used)}% used</span>
        )}
        {w.resetsAt && !stale ? ` · resets in ${untilText(w.resetsAt, now)}` : stale ? ' · reset' : ''}
      </span>
    </div>
  )
}

function Spark({ days }: { days: number[] }) {
  const max = Math.max(1, ...days)
  return (
    <div className="flex h-7 items-end gap-[3px]" aria-hidden>
      {days.map((v, i) => (
        <span
          key={i}
          className={cn('w-[5px] rounded-[1.5px]', i === days.length - 1 ? 'bg-foreground' : 'bg-foreground/25')}
          style={{ height: `${v ? Math.max(12, (v / max) * 100) : 6}%`, opacity: v ? 1 : 0.5 }}
        />
      ))}
    </div>
  )
}

function emptyNote(id: ProviderId, version: string | undefined, probed: boolean): string {
  switch (id) {
    case 'claude':
      return 'Plan limits show here after Claude Code’s next run.'
    case 'codex':
      return probed ? 'Codex shares plan limits only when you sign in with ChatGPT.' : 'Checking Codex…'
    case 'agy':
      return versionAtLeast(version, AGY_USAGE_MIN)
        ? probed
          ? 'Antigravity didn’t report a quota. Check that you’re signed in.'
          : 'Checking Antigravity…'
        : `Update the Antigravity CLI to ${AGY_USAGE_MIN} or later to see your quota here.`
    case 'opencode':
      return 'OpenCode uses the plan of the provider you connect, so limits live there.'
    case 'deepseek':
      return 'DeepSeek bills per token from your API balance; see platform.deepseek.com for it.'
  }
}

function ProviderSection({ id, usage, longDaily }: { id: ProviderId; usage?: ProviderUsage; longDaily?: number[] }) {
  const snap = useUsage((s) => s.snap)
  const status = useApp((s) => s.providers[id])
  const limits = snap?.limits[id]
  const hot = pressure(limits)
  const cachedShare = usage && usage.inputTokens ? Math.round((usage.cachedTokens / usage.inputTokens) * 100) : 0
  const parts = usage
    ? [
        `${usage.runs} run${usage.runs === 1 ? '' : 's'}${usage.failed ? ` (${usage.failed} stopped)` : ''}`,
        `${workTime(usage.durationMs)} working`,
        `${compactNumber(usage.inputTokens + usage.outputTokens)} tokens`,
        ...(cachedShare >= 5 ? [`${cachedShare}% cached`] : []),
        ...(usage.costUsd >= 0.01 ? [`$${usage.costUsd.toFixed(2)}`] : [])
      ]
    : []
  return (
    <section className="py-4">
      <div className="flex items-center gap-3">
        <ProviderIcon id={id} size={20} />
        <span className="text-[14px] font-medium">{PROVIDERS[id].name}</span>
        {hot >= 90 && <span className="rounded-full bg-warning/12 px-2 py-0.5 text-[11.5px] font-medium text-warning">Near its limit</span>}
        {limits && <span className="ml-auto text-[12px] text-muted-foreground">Updated {ago(limits.updatedAt) === 'just now' ? 'just now' : `${ago(limits.updatedAt)} ago`}</span>}
      </div>
      <div className="mt-2.5 pl-8">
        {limits?.windows.length ? (
          limits.windows.map((w) => <WindowRow key={w.id} w={w} />)
        ) : (
          <p className="py-1 text-[12.5px] text-muted-foreground">{emptyNote(id, status?.version, Boolean(snap?.probedAt[id]))}</p>
        )}
        <div className="mt-2 flex items-end justify-between gap-6">
          <p className="text-[12.5px] text-muted-foreground tabular-nums">{parts.length ? parts.join(' · ') : 'No runs in this period.'}</p>
          {longDaily && longDaily.some(Boolean) && <Spark days={longDaily} />}
        </div>
      </div>
    </section>
  )
}

/** "3m", "2h", "4d" since a time. */
function ago(at: number): string {
  const m = Math.round((Date.now() - at) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m}m`
  const h = Math.round(m / 60)
  return h < 48 ? `${h}h` : `${Math.round(h / 24)}d`
}

export function UsageSettings() {
  const snap = useUsage((s) => s.snap)
  const refreshing = useUsage((s) => s.refreshing)
  const refresh = useUsage((s) => s.refresh)
  const providers = useApp((s) => s.providers)
  const [range, setRange] = useState<UsageRange>('7d')
  // Fresh plan limits whenever the page opens (Codex and Antigravity answer without spending quota).
  useEffect(() => void refresh(), [refresh])

  const byProvider = snap?.ranges[range] ?? {}
  const sum = totals(byProvider)
  const cached = sum.inputTokens ? Math.round((sum.cachedTokens / sum.inputTokens) * 100) : 0
  const installed = PROVIDER_IDS.filter((id) => providers[id]?.installed)
  const stats: Array<[string, string]> = [
    ['Runs', String(sum.runs)],
    ['Time working', workTime(sum.durationMs)],
    ['Tokens', compactNumber(sum.inputTokens + sum.outputTokens)],
    ['From cache', `${cached}%`]
  ]
  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[19px] font-medium tracking-[-0.015em]">Usage</h2>
          <p className="mt-1 text-sm text-muted-foreground">Plan limits each agent reports, and the work Worky ran on it.</p>
        </div>
        <Button variant="ghost" size="sm" className="h-8 text-muted-foreground" onClick={() => void refresh()} disabled={refreshing}>
          <RotateCw className={cn(refreshing && 'animate-spin')} /> Refresh
        </Button>
      </div>

      <div className="mt-6 flex items-center justify-between gap-4">
        <Segmented
          value={range}
          onChange={setRange}
          options={[
            { value: '1d', label: 'Today' },
            { value: '7d', label: '7 days' },
            { value: '30d', label: '30 days' }
          ]}
        />
        {sum.costUsd >= 0.01 && (
          <span className="text-[12.5px] text-muted-foreground tabular-nums" title="Only runs a CLI priced (API keys); plan runs have no per-run price.">
            ${sum.costUsd.toFixed(2)} priced runs
          </span>
        )}
      </div>

      <dl className="mt-5 grid grid-cols-4 gap-4">
        {stats.map(([k, v]) => (
          <div key={k}>
            <dt className="text-[12px] text-muted-foreground">{k}</dt>
            <dd className="mt-0.5 text-[22px] font-medium tracking-[-0.02em] tabular-nums">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-6 divide-y rounded-xl border bg-card px-5">
        {installed.length ? (
          installed.map((id) => <ProviderSection key={id} id={id} usage={byProvider[id]} longDaily={snap?.ranges['30d'][id]?.daily.slice(-14)} />)
        ) : (
          <p className="py-8 text-center text-sm text-muted-foreground">Install an agent to see its usage here.</p>
        )}
      </div>
      <p className="mt-4 text-[12px] leading-relaxed text-muted-foreground">
        When you leave the agent on Auto, Worky avoids one that’s at 90% of a plan limit so long tasks don’t stop halfway. Worky counts only the runs it made; use in the agents’ own apps isn’t included.
      </p>
    </div>
  )
}

/** A small meter for menus: the window closest to its limit. */
export function LimitMeter({ id }: { id: ProviderId }) {
  const limits = useUsage((s) => s.snap?.limits[id])
  const hot = pressure(limits)
  const top = limits?.windows
    .filter((w) => !(w.resetsAt && w.resetsAt <= Date.now()) && w.usedPercent !== null)
    .sort((a, b) => (b.usedPercent ?? 0) - (a.usedPercent ?? 0))[0]
  if (!top) return null
  return (
    <span className="flex shrink-0 items-center gap-1.5" title={`${top.label} limit ${Math.round(top.usedPercent!)}% used${top.resetsAt ? `, resets in ${untilText(top.resetsAt)}` : ''}`}>
      <span className="h-1 w-7 overflow-hidden rounded-full bg-accent">
        <span className={cn('block h-full rounded-full', meterTone(hot))} style={{ width: `${Math.max(top.usedPercent!, 4)}%` }} />
      </span>
      <span className={cn('text-[11px] tabular-nums', textTone(hot))}>{Math.round(top.usedPercent!)}%</span>
    </span>
  )
}

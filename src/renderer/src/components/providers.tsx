import { useState } from 'react'
import { Check, Circle, CircleCheck, CircleX, Copy, ExternalLink, TriangleAlert } from '@/components/icons'
import { PROVIDERS } from '@shared/providers'
import type { CheckStatus, ProviderId } from '@shared/types'
import { useApp } from '@/store/app'
import { ProviderTile } from './brand'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Switch } from './ui/switch'
import { Spinner } from './form'
import { copyText, osKey } from '@/lib/utils'

export function InstallCommand({ id }: { id: ProviderId }) {
  const [copied, setCopied] = useState(false)
  const cmd = PROVIDERS[id].installCommand[osKey()]
  return (
    <div className="flex items-center gap-2 rounded-lg border bg-muted/60 py-1 pr-1 pl-3">
      <code className="selectable min-w-0 flex-1 truncate font-mono text-xs">{cmd}</code>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label="Copy install command"
        onClick={async () => {
          if (await copyText(cmd)) {
            setCopied(true)
            setTimeout(() => setCopied(false), 1400)
          }
        }}
      >
        {copied ? <Check className="text-success" /> : <Copy />}
      </Button>
    </div>
  )
}

export function StatusBadge({ id }: { id: ProviderId }) {
  const status = useApp((s) => s.providers[id])
  if (!status) return <Badge variant="secondary">Checking…</Badge>
  if (status.installed && status.limitedUntil && status.limitedUntil > Date.now())
    return (
      <Badge variant="secondary" className="gap-1 text-warning" title={status.limitReason}>
        <span className="size-1.5 rounded-full bg-warning" />
        Paused until {resetTime(status.limitedUntil)}
      </Badge>
    )
  if (status.installed)
    return (
      <Badge variant="secondary" className="gap-1 text-success">
        <span className="size-1.5 rounded-full bg-success" />
        {status.version ? `v${status.version}` : 'Ready'}
      </Badge>
    )
  return (
    <Badge variant="outline" className="text-muted-foreground">
      Not installed
    </Badge>
  )
}

export function resetTime(until: number): string {
  const d = new Date(until)
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return new Date().toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`
}

const CHECK_ICON: Record<CheckStatus, React.ReactNode> = {
  pass: <CircleCheck className="size-4 text-success" />,
  warn: <TriangleAlert className="size-4 text-warning" />,
  fail: <CircleX className="size-4 text-destructive" />,
  skip: <Circle className="size-4 text-muted-foreground/50" />
}

/** The agent doctor's checks for one agent, each with its one-line fix. */
export function DoctorChecks({ id }: { id: ProviderId }) {
  const report = useApp((s) => s.doctor[id])
  const testing = useApp((s) => Boolean(s.signinTesting[id]))
  const testSignIn = useApp((s) => s.testSignIn)
  if (!report) return null
  const installed = report.checks.find((c) => c.id === 'installed')?.status === 'pass'
  return (
    <ul className="divide-y rounded-lg border">
      {report.checks.map((c) => (
        <li key={c.id} className="flex items-start gap-3 px-3 py-2.5">
          <span className="mt-px">{c.id === 'signin' && testing ? <Spinner className="size-4" /> : CHECK_ICON[c.status]}</span>
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className="text-[13px] font-medium">{c.label}</span>
              {c.detail && <span className="selectable min-w-0 truncate text-xs text-muted-foreground" title={c.detail}>{c.detail}</span>}
            </div>
            {c.fix && (c.status === 'fail' || c.status === 'warn') && <div className="selectable mt-1 text-xs leading-relaxed text-foreground/80">{c.fix}</div>}
          </div>
          {c.id === 'signin' && installed && (
            <Button size="xs" variant="outline" disabled={testing} onClick={() => void testSignIn(id)}>
              {testing ? 'Testing…' : c.status === 'skip' ? 'Test' : 'Test again'}
            </Button>
          )}
        </li>
      ))}
    </ul>
  )
}

export function ProviderCard({ id }: { id: ProviderId }) {
  const info = PROVIDERS[id]
  const status = useApp((s) => s.providers[id])
  const hasReport = useApp((s) => Boolean(s.doctor[id]))
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const enabled = settings.providers[id].enabled
  const installed = status?.installed

  return (
    <div className="rounded-xl border bg-card p-4">
      <div className="flex items-center gap-3">
        <ProviderTile id={id} size={40} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold">{info.name}</span>
            <StatusBadge id={id} />
          </div>
          <div className="mt-0.5 truncate text-xs text-muted-foreground">
            {info.vendor} · {info.strengths.join(' · ')}
          </div>
        </div>
        {installed && (
          <Switch
            checked={enabled}
            aria-label={`Enable ${info.name}`}
            onCheckedChange={(v) => void update({ providers: { ...settings.providers, [id]: { ...settings.providers[id], enabled: v } } })}
          />
        )}
      </div>
      <div className="mt-3 space-y-2.5 pl-[52px]">
        {!installed && status !== undefined && <InstallCommand id={id} />}
        {hasReport ? <DoctorChecks id={id} /> : <p className="text-xs leading-relaxed text-muted-foreground">{info.loginHint}</p>}
        <div className="flex min-w-0 items-center gap-3 text-xs">
          <button
            onClick={() => window.worky.shell.openExternal(info.docsUrl)}
            className="flex shrink-0 items-center gap-1 font-medium text-foreground hover:underline"
          >
            Setup guide <ExternalLink className="size-3" />
          </button>
        </div>
      </div>
    </div>
  )
}

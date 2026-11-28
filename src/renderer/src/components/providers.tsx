import { useState } from 'react'
import { Check, Copy, ExternalLink } from 'lucide-react'
import { PROVIDERS } from '@shared/providers'
import type { ProviderId } from '@shared/types'
import { useApp } from '@/store/app'
import { ProviderTile } from './brand'
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Switch } from './ui/switch'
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

export function ProviderCard({ id }: { id: ProviderId }) {
  const info = PROVIDERS[id]
  const status = useApp((s) => s.providers[id])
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
        <p className="text-xs leading-relaxed text-muted-foreground">{info.loginHint}</p>
        <div className="flex min-w-0 items-center gap-3 text-xs">
          <button
            onClick={() => window.worky.shell.openExternal(info.docsUrl)}
            className="flex shrink-0 items-center gap-1 font-medium text-foreground hover:underline"
          >
            Setup guide <ExternalLink className="size-3" />
          </button>
          {status?.path && (
            <span className="selectable min-w-0 truncate font-mono text-[11px] text-muted-foreground" title={status.path}>
              {status.path}
            </span>
          )}
        </div>
      </div>
    </div>
  )
}

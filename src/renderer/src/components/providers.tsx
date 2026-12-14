import { useEffect, useState } from 'react'
import { create } from 'zustand'
import { isNewerVersionText } from '@shared/update'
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
        {id === 'deepseek' ? 'Key saved' : status.version ? `v${status.version}` : 'Ready'}
      </Badge>
    )
  return (
    <Badge variant="outline" className="text-muted-foreground">
      {id === 'deepseek' ? 'No API key' : 'Not installed'}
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

/** The newest published version of each agent CLI, fetched once per session (Settings → Agents). */
const useLatest = create<{ versions: Partial<Record<string, string>>; loaded: boolean; load(force?: boolean): Promise<void> }>((set, get) => ({
  versions: {},
  loaded: false,
  async load(force) {
    if (get().loaded && !force) return
    set({ loaded: true })
    try {
      set({ versions: await window.worky.providers.latest(force) })
    } catch {
      /* offline: no update hints */
    }
  }
}))

/** "Update to 2.1.320" when the CLI is behind, with the CLI's own updater doing the work. */
function CliUpdate({ id }: { id: ProviderId }) {
  const status = useApp((s) => s.providers[id])
  const latest = useLatest((s) => s.versions[id])
  const load = useLatest((s) => s.load)
  const scan = useApp((s) => s.scan)
  const toast = useApp((s) => s.toast)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ output: string; manual?: string } | null>(null)
  const seenKey = `worky.cliUpToDate.${id}`
  const [settled, setSettled] = useState(() => {
    try {
      return localStorage.getItem(seenKey) ?? ''
    } catch {
      return ''
    }
  })
  useEffect(() => void load(), [load])
  if (!status?.installed) return null
  // A CLI on a slower channel (Claude Code's "stable") can stay behind the newest version on
  // purpose; once its own updater says there's nothing newer, don't keep offering it.
  const behind = isNewerVersionText(latest, status.version) && settled !== `${status.version}>${latest}`
  if (!behind && !failed) return null
  const run = async () => {
    setBusy(true)
    setFailed(null)
    try {
      const res = await window.worky.providers.updateCli(id)
      if (res.ok && res.version === status.version) {
        const mark = `${status.version}>${latest}`
        try {
          localStorage.setItem(seenKey, mark)
        } catch {
          /* fine: the hint just comes back next time */
        }
        setSettled(mark)
        toast({ title: `${PROVIDERS[id].name} is up to date for its update channel` })
      } else if (res.ok) {
        toast({ title: `${PROVIDERS[id].name} updated${res.version ? ` to ${res.version}` : ''}`, tone: 'success' })
        await scan()
      } else setFailed({ output: res.output, manual: res.manual })
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="rounded-lg border bg-muted/30 px-3 py-2.5 text-xs">
      <div className="flex items-center gap-3">
        <span className="min-w-0 flex-1 text-muted-foreground">
          {failed ? (
            <span className="text-foreground">The update didn’t finish.</span>
          ) : (
            <>
              <span className="text-foreground">Version {latest} is available.</span> You have {status.version}. Newer versions fix bugs and add what Worky uses.
            </>
          )}
        </span>
        <Button size="sm" variant="outline" className="h-7 shrink-0" disabled={busy} onClick={() => void run()}>
          {busy ? (
            <>
              <Spinner className="size-3.5" /> Updating…
            </>
          ) : failed ? (
            'Try again'
          ) : (
            'Update'
          )}
        </Button>
      </div>
      {failed && (
        <div className="mt-2 space-y-1.5 text-muted-foreground">
          {failed.output && <pre className="max-h-24 overflow-auto font-mono text-[11px] whitespace-pre-wrap">{failed.output}</pre>}
          {failed.manual && (
            <div>
              Or run <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px] text-foreground">{failed.manual}</code> in a terminal.
            </div>
          )}
        </div>
      )}
    </div>
  )
}

/**
 * The DeepSeek API key: checked with DeepSeek before it's saved, then sealed in the system
 * keychain by the main process. Only its last four characters ever come back to this screen.
 */
export function DeepSeekKey({ compact = false }: { compact?: boolean }) {
  const scan = useApp((s) => s.scan)
  const runDoctor = useApp((s) => s.runDoctor)
  const loadModels = useApp((s) => s.loadModels)
  const toast = useApp((s) => s.toast)
  const [state, setState] = useState<{ hasKey: boolean; hint: string | null } | null>(null)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    void window.worky.deepseek.status().then(setState)
  }, [])
  const refresh = async () => {
    setState(await window.worky.deepseek.status())
    await scan()
    void runDoctor()
    void loadModels(true)
  }
  const save = async () => {
    setBusy(true)
    setError('')
    try {
      const res = await window.worky.deepseek.setKey(value)
      if (!res.ok) return setError(res.error ?? 'DeepSeek didn’t accept that key.')
      setValue('')
      toast({ title: 'DeepSeek is ready', description: res.models ? `Your key works with ${res.models} models.` : undefined, tone: 'success' })
      await refresh()
    } finally {
      setBusy(false)
    }
  }
  if (!state) return null
  if (state.hasKey)
    return (
      <div className="flex items-center gap-3 rounded-lg border bg-muted/40 py-1.5 pr-1.5 pl-3 text-xs">
        <span className="size-1.5 shrink-0 rounded-full bg-success" />
        <span className="min-w-0 flex-1 truncate text-muted-foreground">
          API key <span className="font-mono text-foreground">{state.hint}</span> saved in your system keychain
        </span>
        <Button
          size="xs"
          variant="ghost"
          onClick={async () => {
            await window.worky.deepseek.clearKey()
            await refresh()
          }}
        >
          Remove
        </Button>
      </div>
    )
  return (
    <div className="space-y-1.5">
      <form
        className="flex items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          if (value.trim()) void save()
        }}
      >
        <input
          type="password"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder="sk-…  DeepSeek API key"
          autoComplete="off"
          spellCheck={false}
          className="h-8 min-w-0 flex-1 rounded-lg border bg-background px-3 font-mono text-xs outline-none placeholder:font-sans placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring/40"
        />
        <Button size="sm" className="h-8" disabled={busy || !value.trim()} type="submit">
          {busy ? <Spinner className="size-3.5" /> : 'Connect'}
        </Button>
      </form>
      {error ? (
        <p className="text-xs text-destructive">{error}</p>
      ) : (
        !compact && (
          <p className="text-xs text-muted-foreground">
            Create one at{' '}
            <button className="font-medium text-foreground hover:underline" onClick={() => window.worky.shell.openExternal('https://platform.deepseek.com/api_keys')}>
              platform.deepseek.com
            </button>
            . Worky checks it, then keeps it encrypted on this computer.
          </p>
        )
      )}
    </div>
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
        {id === 'deepseek' ? <DeepSeekKey /> : !installed && status !== undefined && <InstallCommand id={id} />}
        {id !== 'deepseek' && <CliUpdate id={id} />}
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

import { useMemo, useState } from 'react'
import { Check, ChevronLeft, ExternalLink, Plus, RefreshCw, Search } from '@/components/icons'
import { CONNECTOR_CATEGORIES, type ConnectorCategory, type ConnectorDef, type ConnectorState } from '@shared/connectors'
import { allConnectors, connectedCount, useConnectors } from '@/store/connectors'
import { useApp } from '@/store/app'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Spinner } from '@/components/form'
import { cn } from '@/lib/utils'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { ConnectorLogo } from './ConnectorLogo'

type Filter = 'all' | 'connected' | ConnectorCategory

const isOn = (s?: ConnectorState) => s?.status === 'connected' || s?.status === 'expired'

/** Connect, check and remove a connector, with the toasts that confirm each. */
function useConnectorActions(def: ConnectorDef) {
  const toast = useApp((s) => s.toast)
  const [checking, setChecking] = useState(false)
  const connect = async () => {
    const r = await window.worky.connectors.connect(def.id)
    if (r.ok) toast({ title: `${def.name} is connected`, description: `${r.ok.tools?.length ?? 0} tools are ready for your agents.`, tone: 'success' })
  }
  const check = async () => {
    setChecking(true)
    const r = await window.worky.connectors.test(def.id)
    setChecking(false)
    if (r.ok && !r.ok.error) toast({ title: `${def.name} is working`, description: `${r.ok.tools?.length ?? 0} tools available.`, tone: 'success' })
  }
  const remove = async () => {
    if (def.custom) await window.worky.connectors.removeCustom(def.id)
    else await window.worky.connectors.disconnect(def.id)
    toast({ title: `${def.name} ${def.custom ? 'removed' : 'disconnected'}` })
  }
  return { connect, check, remove, checking }
}

/** One app in the grid: its mark, name and what it does. Click for details. */
function ConnectorTile({ def, state, onOpen }: { def: ConnectorDef; state?: ConnectorState; onOpen: () => void }) {
  const status = state?.status ?? 'disconnected'
  return (
    <button
      onClick={onOpen}
      className="group flex min-h-[112px] flex-col items-start gap-2.5 rounded-xl border bg-card p-3.5 text-left transition-[border-color,box-shadow] hover:border-foreground/20 hover:shadow-[0_2px_8px_rgb(0_0_0/0.05)] focus-visible:ring-2 focus-visible:ring-ring/40 focus-visible:outline-none"
    >
      <div className="flex w-full items-start justify-between gap-2">
        <ConnectorLogo def={def} size={34} />
        {status === 'connected' && state?.enabled ? (
          <span className="flex items-center gap-1 text-[11.5px] text-success">
            <Check className="size-3.5" /> Connected
          </span>
        ) : status === 'connected' ? (
          <span className="text-[11.5px] text-muted-foreground">Off for agents</span>
        ) : status === 'expired' ? (
          <span className="text-[11.5px] text-warning">Sign in again</span>
        ) : status === 'connecting' ? (
          <Spinner className="size-3.5" />
        ) : def.auth === 'none' ? (
          <span className="text-[11.5px] text-muted-foreground">No sign-in</span>
        ) : null}
      </div>
      <div className="min-w-0">
        <div className="truncate text-[13.5px] font-medium">{def.name}</div>
        <p className="mt-0.5 line-clamp-2 text-[12.5px] leading-snug text-muted-foreground">{def.description}</p>
      </div>
    </button>
  )
}

const hostOf = (url: string) => {
  try {
    return new URL(url).host
  } catch {
    return url
  }
}

/** Everything about one connector: what it does, how it signs in, its tools, and its controls. */
function ConnectorDetail({ def, state, onBack }: { def: ConnectorDef; state?: ConnectorState; onBack: () => void }) {
  const { connect, check, remove, checking } = useConnectorActions(def)
  const status = state?.status ?? 'disconnected'
  const on = isOn(state)
  const category = CONNECTOR_CATEGORIES.find((c) => c.id === def.category)?.label
  return (
    <div className="rise-in">
      <button onClick={onBack} className="-ml-1 mb-4 flex items-center gap-1 rounded-md px-1 py-0.5 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" /> All connectors
      </button>
      <div className="flex items-start gap-4">
        <ConnectorLogo def={def} size={56} />
        <div className="min-w-0 flex-1">
          <h3 className="text-[18px] font-medium tracking-[-0.01em]">{def.name}</h3>
          <div className="mt-0.5 text-[13px] text-muted-foreground">
            {[def.custom ? 'Custom connector' : category, def.auth === 'oauth' ? `Sign in on ${hostOf(def.url)}` : 'Public, no sign-in'].filter(Boolean).join(' · ')}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {status === 'connecting' ? (
            <>
              <span className="flex items-center gap-2 text-[13px] text-muted-foreground">
                <Spinner className="size-3.5" />
                {def.auth === 'oauth' ? 'Finish in your browser' : 'Checking'}
              </span>
              <Button size="sm" variant="ghost" onClick={() => window.worky.connectors.cancel(def.id)}>
                Cancel
              </Button>
            </>
          ) : on ? (
            status === 'expired' ? (
              <Button size="sm" onClick={() => void connect()}>
                Reconnect
              </Button>
            ) : (
              <Button size="sm" variant="outline" className="text-destructive hover:text-destructive" onClick={() => void remove()}>
                {def.custom ? 'Remove' : 'Disconnect'}
              </Button>
            )
          ) : (
            <Button size="sm" className="min-w-24" onClick={() => void connect()}>
              {state?.error ? 'Try again' : 'Connect'}
            </Button>
          )}
        </div>
      </div>

      <p className="mt-5 text-[14px] leading-relaxed text-foreground/90">
        {def.custom ? `A remote MCP server you added, at ${hostOf(def.url)}.` : /[.!?]$/.test(def.description) ? def.description : `${def.description}.`}
      </p>
      {state?.error && status !== 'connecting' && <p className="mt-2 text-[13px] text-destructive">{state.error}</p>}
      {status === 'expired' && <p className="mt-2 text-[13px] text-warning">The sign-in expired. Reconnect to keep using it.</p>}

      {on && status !== 'expired' && (
        <div className="mt-5 divide-y rounded-xl border px-4">
          <div className="flex items-center justify-between gap-4 py-3">
            <div>
              <div className="text-[13.5px] font-medium">Let agents use {def.name}</div>
              <div className="text-[12.5px] text-muted-foreground">Turn off to keep it connected without offering it to agents.</div>
            </div>
            <Switch checked={state!.enabled} onCheckedChange={(v) => window.worky.connectors.enable(def.id, v)} aria-label={`Let agents use ${def.name}`} />
          </div>
          <div className="flex items-center justify-between gap-4 py-3">
            <div className="text-[13.5px]">
              <span className="font-medium">{state?.tools?.length ?? 0} tools</span>
              <span className="text-muted-foreground">{state?.connectedAt ? ` · connected ${new Date(state.connectedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : ''}</span>
            </div>
            <div className="flex gap-1.5">
              <Button size="sm" variant="ghost" disabled={checking} onClick={() => void check()}>
                {checking ? <Spinner className="size-3.5" /> : <RefreshCw />} Check
              </Button>
              {def.auth === 'oauth' && (
                <Button size="sm" variant="ghost" onClick={() => void connect()}>
                  Sign in again
                </Button>
              )}
            </div>
          </div>
        </div>
      )}

      {on && (state?.tools?.length ?? 0) > 0 && (
        <div className="mt-5">
          <h4 className="mb-2 text-[12.5px] font-medium text-muted-foreground">What agents can do</h4>
          <div className="flex flex-wrap gap-1.5">
            {state!.tools!.slice(0, 60).map((t) => (
              <span key={t} className="rounded-md bg-muted px-2 py-0.5 font-mono text-[11.5px] text-muted-foreground">
                {t}
              </span>
            ))}
          </div>
        </div>
      )}

      <div className="mt-6 space-y-1.5 text-[12.5px] text-muted-foreground">
        <div>
          {def.auth === 'oauth'
            ? 'You sign in on the service’s own page. Worky keeps the sign-in encrypted on this computer, and agents never see it.'
            : 'A public source: nothing to sign in to, and nothing about you is sent.'}
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <button className="flex items-center gap-1 font-medium text-foreground hover:underline" onClick={() => window.worky.shell.openExternal(def.docs || def.url)}>
            {def.custom ? 'Open server' : 'Setup guide'} <ExternalLink className="size-3" />
          </button>
          <span className="truncate font-mono text-[11.5px]">{def.url}</span>
        </div>
      </div>
    </div>
  )
}

function AddCustom() {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toast = useApp((s) => s.toast)

  if (!open) {
    return (
      <button
        onClick={() => setOpen(true)}
        className="flex w-full items-center gap-3.5 rounded-xl border border-dashed px-4 py-3 text-left transition-colors hover:bg-accent/50"
      >
        <span className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-dashed text-muted-foreground">
          <Plus className="size-4" />
        </span>
        <span className="min-w-0">
          <span className="block text-[14px] font-medium">Add a custom connector</span>
          <span className="block truncate text-[12.5px] text-muted-foreground">Any remote MCP server, by its URL. Sign-in works the same way.</span>
        </span>
      </button>
    )
  }

  const submit = async () => {
    setBusy(true)
    setError('')
    const r = await window.worky.connectors.addCustom(name, url)
    setBusy(false)
    if (r.error) return setError(r.error)
    toast({ title: `${r.ok?.server ?? (name || 'Connector')} is connected`, description: `${r.ok?.tools?.length ?? 0} tools are ready for your agents.`, tone: 'success' })
    setOpen(false)
    setName('')
    setUrl('')
  }

  return (
    <form
      className="space-y-3 rounded-xl border bg-card p-4"
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
    >
      <div className="text-[14px] font-medium">Add a custom connector</div>
      <div className="grid grid-cols-[1fr_1.6fr] gap-2">
        <Input placeholder="Name" value={name} onChange={(e) => setName(e.target.value)} className="h-9" />
        <Input placeholder="https://example.com/mcp" value={url} onChange={(e) => setUrl(e.target.value)} className="h-9 font-mono text-[12.5px]" autoFocus />
      </div>
      {error && <p className="text-[12.5px] text-destructive">{error}</p>}
      <div className="flex items-center justify-end gap-2">
        <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={busy || !url.trim()}>
          {busy ? <Spinner className="size-3.5 text-current" /> : null}
          {busy ? 'Connecting' : 'Connect'}
        </Button>
      </div>
    </form>
  )
}

/**
 * Connectors, in a dialog of their own (opened beside the profile button, or from the composer's
 * + menu): search, categories on the left, the apps on the right.
 */
export function ConnectorsDialog() {
  const open = useApp((s) => s.connectorsOpen)
  const setOpen = useApp((s) => s.setConnectorsOpen)
  const { states, custom } = useConnectors()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [detail, setDetail] = useState<string | null>(null)
  const defs = allConnectors(custom)
  const shown = detail ? defs.find((d) => d.id === detail) : undefined
  const connected = connectedCount(states)
  const q = query.trim().toLowerCase()
  const catLabel = (c: ConnectorCategory) => CONNECTOR_CATEGORIES.find((x) => x.id === c)?.label ?? ''
  const matches = (d: ConnectorDef) =>
    !q || [d.name, d.description, catLabel(d.category), ...(d.keywords ?? [])].some((s) => s.toLowerCase().includes(q))

  const groups: Array<{ title: string; items: ConnectorDef[] }> = useMemo(() => {
    const found = defs.filter(matches)
    if (filter === 'connected') return [{ title: '', items: found.filter((d) => isOn(states[d.id])) }]
    if (filter !== 'all') return [{ title: '', items: found.filter((d) => d.category === filter && !d.custom) }]
    const rest = found.filter((d) => !isOn(states[d.id]))
    return [
      { title: 'Connected', items: found.filter((d) => isOn(states[d.id])) },
      ...(custom.length ? [{ title: 'Custom', items: rest.filter((d) => d.custom) }] : []),
      ...CONNECTOR_CATEGORIES.map((c) => ({ title: c.label, items: rest.filter((d) => d.category === c.id && !d.custom) }))
    ]
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defs.length, states, filter, q, custom])

  const nav: Array<{ id: Filter; label: string; count?: number }> = [
    { id: 'all', label: 'All', count: defs.length },
    { id: 'connected', label: 'Connected', count: connected },
    ...CONNECTOR_CATEGORIES.map((c) => ({ id: c.id as Filter, label: c.label, count: defs.filter((d) => d.category === c.id && !d.custom).length }))
  ]
  const empty = groups.every((g) => g.items.length === 0)

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} className="flex h-[min(680px,88vh)] max-w-[min(940px,94vw)] flex-col gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[min(940px,94vw)]">
        <div className="flex items-start justify-between gap-6 border-b px-6 pt-5 pb-4">
          <div className="min-w-0">
            <DialogTitle className="text-[18px] font-medium tracking-[-0.01em]">Connectors</DialogTitle>
            <DialogDescription className="mt-0.5 text-[13px]">
              Let agents work in the apps you use. You sign in on each service’s own page; agents never see your sign-in.
            </DialogDescription>
          </div>
          <div className="relative mr-8 w-64 shrink-0">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input value={query} onChange={(e) => (setQuery(e.target.value), setDetail(null))} placeholder="Search connectors" className="h-9 pl-9" aria-label="Search connectors" />
          </div>
        </div>
        <div className="flex min-h-0 flex-1">
          <nav className="scroll-thin w-52 shrink-0 overflow-y-auto border-r bg-sidebar p-2.5" aria-label="Categories">
            {nav.map((c) => (
              <button
                key={c.id}
                onClick={() => (setFilter(c.id), setDetail(null))}
                aria-current={filter === c.id ? 'page' : undefined}
                className={cn(
                  'mb-px flex h-8 w-full items-center justify-between rounded-lg px-2.5 text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40',
                  filter === c.id ? 'bg-sidebar-accent text-foreground' : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'
                )}
              >
                <span className="truncate">{c.label}</span>
                {c.count ? <span className="text-[11.5px] text-muted-foreground tabular-nums">{c.count}</span> : null}
              </button>
            ))}
          </nav>
          <div className="scroll-thin min-w-0 flex-1 overflow-y-auto px-6 py-5">
            {shown ? (
              <ConnectorDetail def={shown} state={states[shown.id]} onBack={() => setDetail(null)} />
            ) : (
            <div className="space-y-6">
              {empty ? (
                <p className="py-16 text-center text-sm text-muted-foreground">
                  {filter === 'connected' ? 'Nothing connected yet. Pick an app from the list to sign in.' : `No connectors match “${query}”.`}
                </p>
              ) : (
                groups
                  .filter((g) => g.items.length)
                  .map((g, i) => (
                    <section key={g.title || i}>
                      {g.title && <h3 className="mb-2 text-[12px] font-medium text-muted-foreground">{g.title}</h3>}
                      <div className="grid grid-cols-2 gap-2.5 xl:grid-cols-3">
                        {g.items.map((d) => (
                          <ConnectorTile key={d.id} def={d} state={states[d.id]} onOpen={() => setDetail(d.id)} />
                        ))}
                      </div>
                    </section>
                  ))
              )}
              {filter === 'all' && !q && <AddCustom />}
              <p className="pb-2 text-[12px] leading-relaxed text-muted-foreground">
                Claude Code, Codex and OpenCode can use connectors. When a request names a connected app, Worky gives it to one of them, and agents confirm before they change anything in it.
              </p>
            </div>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  )
}

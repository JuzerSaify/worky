import { useCallback, useEffect, useState } from 'react'
import { Check, ChevronDown, ExternalLink, RotateCw } from '@/components/icons'
import { PROVIDERS } from '@shared/providers'
import { LOCAL_LABEL, agentsForServer, contextLabel, sizeLabel, type LocalModel, type LocalServer, type LocalServerId } from '@shared/local'
import type { LocalSettings as LocalCfg } from '@shared/types'
import { useApp } from '@/store/app'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Field } from '@/components/form'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn } from '@/lib/utils'

const SITE: Record<LocalServerId, string> = { ollama: 'https://ollama.com/download', lmstudio: 'https://lmstudio.ai/download' }
const START: Record<LocalServerId, string> = {
  ollama: 'Open Ollama, or run “ollama serve”.',
  lmstudio: 'Open LM Studio and start its server (Developer → Start server), or run “lms server start”.'
}
const URL_KEY: Record<LocalServerId, 'ollamaUrl' | 'lmstudioUrl'> = { ollama: 'ollamaUrl', lmstudio: 'lmstudioUrl' }

/** "OpenCode, Codex and Claude Code". */
function names(list: string[]): string {
  return list.length <= 1 ? (list[0] ?? '') : `${list.slice(0, -1).join(', ')} and ${list.at(-1)}`
}

function ModelRow({ m }: { m: LocalModel }) {
  const meta = [m.params, m.quant, sizeLabel(m.size), m.context ? `${contextLabel(m.context)} context` : undefined].filter(Boolean).join(' · ')
  return (
    <div className={cn('flex items-center gap-3 py-2.5', m.tools === false && 'opacity-60')}>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[13.5px] font-medium">{m.name}</div>
        <div className="truncate text-xs text-muted-foreground">{m.tools === false ? 'No tool calls, so agents can’t run it' : meta || 'Ready'}</div>
      </div>
      <div className="flex shrink-0 gap-1">
        {m.tools && <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">Tools</span>}
        {m.vision && <span className="rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">Vision</span>}
      </div>
    </div>
  )
}

function ServerCard({ id, server, cfg, onUrl }: { id: LocalServerId; server?: LocalServer; cfg: LocalCfg; onUrl: (url: string) => void }) {
  const [url, setUrl] = useState(cfg[URL_KEY[id]])
  useEffect(() => setUrl(cfg[URL_KEY[id]]), [cfg, id])
  const agents = server ? agentsForServer(server) : []
  const running = Boolean(server?.running)
  return (
    <div className="rounded-xl border bg-card">
      <div className="flex items-center gap-3 px-4 pt-3.5 pb-3">
        <span className={cn('size-2 shrink-0 rounded-full', running ? 'bg-success' : 'bg-muted-foreground/40')} aria-hidden />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{LOCAL_LABEL[id]}</div>
          <div className="text-xs text-muted-foreground">
            {server === undefined
              ? 'Checking…'
              : running
                ? `Running${server.version ? ` · ${server.version}` : ''} · ${server.models.length} model${server.models.length === 1 ? '' : 's'}`
                : 'Not running'}
          </div>
        </div>
        <Input
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={() => url.trim() && url.trim() !== cfg[URL_KEY[id]] && onUrl(url.trim())}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          className="h-8 w-56 font-mono text-[12px]"
          aria-label={`${LOCAL_LABEL[id]} address`}
          spellCheck={false}
        />
      </div>
      <div className="border-t px-4">
        {!running ? (
          <div className="flex items-center justify-between gap-4 py-3 text-[13px] text-muted-foreground">
            <span>{START[id]}</span>
            <Button size="sm" variant="outline" className="shrink-0" onClick={() => void window.worky.shell.openExternal(SITE[id])}>
              Get {LOCAL_LABEL[id]} <ExternalLink />
            </Button>
          </div>
        ) : server!.models.length === 0 ? (
          <div className="py-3 text-[13px] text-muted-foreground">
            No models yet. {id === 'ollama' ? 'Pull one, for example “ollama pull qwen3-coder”.' : 'Download one in LM Studio.'}
          </div>
        ) : (
          <>
            <div className="divide-y">
              {server!.models.map((m) => (
                <ModelRow key={m.id} m={m} />
              ))}
            </div>
            <div className="border-t py-2.5 text-xs text-muted-foreground">
              {agents.length ? `Runs in ${names(agents.map((p) => PROVIDERS[p].name))}. Pick a model from an agent’s menu in the composer.` : null}
              {id === 'ollama' && !agents.includes('claude') && ' Claude Code needs Ollama 0.14 or newer.'}
            </div>
          </>
        )}
      </div>
    </div>
  )
}

/** Ollama and LM Studio on this computer: status, models, and quick questions on Auto. */
export function LocalSettings() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const loadModels = useApp((s) => s.loadModels)
  const [servers, setServers] = useState<LocalServer[] | null>(null)
  const [loading, setLoading] = useState(false)
  const cfg = settings.local

  const scan = useCallback(async (force = true) => {
    setLoading(true)
    try {
      setServers(await window.worky.local.servers(force))
    } finally {
      setLoading(false)
    }
  }, [])
  useEffect(() => void scan(false), [scan])

  const set = async (patch: Partial<LocalCfg>) => {
    await update({ local: { ...cfg, ...patch } })
    await scan(true)
    void loadModels(true)
  }
  const usable = (servers ?? []).filter((s) => s.running).flatMap((s) => s.models.filter((m) => m.tools !== false))
  const quick = usable.find((m) => m.id === cfg.quickModel)

  return (
    <div>
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-[19px] font-medium tracking-[-0.015em]">Local models</h2>
          <p className="mt-1 text-sm text-muted-foreground">Run your agents on models from Ollama or LM Studio. Free, private, and no plan usage.</p>
        </div>
        <Button size="sm" variant="ghost" className="shrink-0 text-muted-foreground" onClick={() => void scan(true)} disabled={loading}>
          <RotateCw className={cn(loading && 'animate-spin')} /> Rescan
        </Button>
      </div>
      <div className="mt-6 space-y-6">
        <div className="divide-y rounded-xl border bg-card px-5">
          <Field label="Use local models" description="Show models from this computer in each agent’s menu.">
            <Switch checked={cfg.enabled} onCheckedChange={(v) => void set({ enabled: v })} aria-label="Use local models" />
          </Field>
          <Field
            label="Quick questions on this computer"
            description="On Auto, short questions without web, apps or images go to this model instead of your plans."
          >
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="sm" variant="outline" className="w-52 justify-between font-normal" disabled={!cfg.enabled}>
                  <span className="truncate">{quick ? quick.name : cfg.quickModel ? cfg.quickModel.split(':').slice(2).join(':') : 'Off'}</span>
                  <ChevronDown className="opacity-50" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64 rounded-xl p-1.5">
                <DropdownMenuItem className="rounded-lg" onSelect={() => void set({ quickModel: '' })}>
                  <span className="flex-1">Off</span>
                  {!cfg.quickModel && <Check />}
                </DropdownMenuItem>
                {usable.length > 0 && <DropdownMenuSeparator />}
                {usable.length > 0 && <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">On this computer</DropdownMenuLabel>}
                {usable.map((m) => (
                  <DropdownMenuItem key={m.id} className="rounded-lg" onSelect={() => void set({ quickModel: m.id })}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate">{m.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">{[LOCAL_LABEL[m.server], m.params].filter(Boolean).join(' · ')}</span>
                    </span>
                    {cfg.quickModel === m.id && <Check />}
                  </DropdownMenuItem>
                ))}
                {usable.length === 0 && <div className="px-2 py-2 text-xs text-muted-foreground">Start Ollama or LM Studio to choose a model.</div>}
              </DropdownMenuContent>
            </DropdownMenu>
          </Field>
        </div>

        <div className={cn('space-y-3', !cfg.enabled && 'pointer-events-none opacity-50')}>
          {(['ollama', 'lmstudio'] as const).map((id) => (
            <ServerCard key={id} id={id} server={servers?.find((s) => s.server === id)} cfg={cfg} onUrl={(url) => void set({ [URL_KEY[id]]: url })} />
          ))}
        </div>

        <p className="text-[13px] leading-relaxed text-muted-foreground">
          Agents send long instructions and tool lists, so give local models room: set the context length to 64K or more (Ollama: Settings → Context length, or
          OLLAMA_CONTEXT_LENGTH=64000; LM Studio: the model’s load settings). Models that support tool calls work best, such as Qwen3-Coder, GPT-OSS, Devstral or GLM.
        </p>
      </div>
    </div>
  )
}

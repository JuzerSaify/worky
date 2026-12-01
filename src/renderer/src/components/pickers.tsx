import type { ReactNode } from 'react'
import { Check, ChevronDown, ExternalLink, Folder, FolderOpen, Gauge, Laptop, MessageSquare, Pencil, Plus, RefreshCw, Settings2, Shield, ShieldAlert, ShieldCheck } from '@/components/icons'
import { useThreads } from '@/store/threads'
import { EFFORT_META, PROVIDERS } from '@shared/providers'
import { EFFORT_LEVELS, PROVIDER_IDS, type Autonomy, type EffortLevel, type EffortMode, type ModelOption, type ProviderId } from '@shared/types'
import { selectedModel, useApp } from '@/store/app'
import { cn, folderName, shortPath } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from './ui/dropdown-menu'
import { Button } from './ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from './ui/tooltip'
import { Logo, ProviderIcon } from './brand'
import { LimitMeter } from '@/features/usage/UsageSettings'
import { resetTime } from './providers'

function Row({ icon, title, detail, selected }: { icon: ReactNode; title: ReactNode; detail?: ReactNode; selected?: boolean }) {
  return (
    <>
      <span className="flex size-5 shrink-0 items-center justify-center">{icon}</span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] font-medium">{title}</span>
        {detail && <span className="block truncate text-xs text-muted-foreground">{detail}</span>}
      </span>
      {selected !== undefined && <Check className={cn('size-4', selected ? 'opacity-100' : 'opacity-0')} />}
    </>
  )
}

const pill =
  'h-8 gap-1.5 rounded-full px-3 text-[13px] font-medium text-muted-foreground hover:text-foreground data-[state=open]:bg-accent data-[state=open]:text-foreground'

/** Model picker: Auto (the Worky super-agent) or any subscribed agent. */
/** "Low–Max", "Low–XHigh", "Medium" or "Fixed" for a model's effort range. */
export function effortRange(efforts: EffortLevel[]): string {
  if (!efforts.length) return 'Fixed effort'
  const first = EFFORT_META[efforts[0]].short
  const last = EFFORT_META[efforts[efforts.length - 1]].short
  return first === last ? first : `${first}–${last}`
}

/**
 * Model picker: Auto (the Worky super-agent), or a specific model of any connected agent.
 * Each agent opens a submenu of the models its CLI reports, with the efforts each accepts.
 */
export function ModelPicker() {
  const settings = useApp((s) => s.settings)!
  const providers = useApp((s) => s.providers)
  const models = useApp((s) => s.models)
  const loading = useApp((s) => s.loadingModels)
  const loadModels = useApp((s) => s.loadModels)
  const update = useApp((s) => s.update)
  const openSettings = useApp((s) => s.openSettings)
  const current = settings.defaultProvider
  // Agents that aren't installed share one "Add more agents" row instead of a disabled row each.
  const missing = Object.keys(providers).length ? PROVIDER_IDS.filter((id) => !providers[id]?.installed) : []
  const currentModel = current === 'auto' ? undefined : selectedModel({ models, settings }, current)

  const pick = (id: ProviderId, m: ModelOption) => {
    // Keep the effort if the model accepts it; otherwise fall back to the model's default.
    const effort: EffortMode =
      settings.effort === 'auto' || !m.efforts.length || m.efforts.includes(settings.effort)
        ? settings.effort
        : (m.defaultEffort ?? m.efforts.at(-1) ?? 'auto')
    void update({ defaultProvider: id, effort, providers: { ...settings.providers, [id]: { ...settings.providers[id], model: m.id } } })
  }

  return (
    <DropdownMenu onOpenChange={(open) => open && !Object.keys(models).length && void loadModels()}>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className={pill}>
          {current === 'auto' ? <Logo size={15} className="rounded-[4px]" /> : <ProviderIcon id={current} size={15} />}
          <span className="max-w-44 truncate">
            {current === 'auto' ? 'Auto' : currentModel && currentModel.id ? currentModel.label : PROVIDERS[current].name}
          </span>
          <ChevronDown className="size-3 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-72 rounded-xl p-1.5">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Model</DropdownMenuLabel>
        <DropdownMenuItem className="gap-3 rounded-lg py-2" onSelect={() => void update({ defaultProvider: 'auto' })}>
          <Row icon={<Logo size={18} />} title="Auto" detail="Best model for each task" selected={current === 'auto'} />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {PROVIDER_IDS.filter((id) => providers[id]?.installed || !Object.keys(providers).length).map((id) => {
          const st = providers[id]
          const ready = Boolean(st?.installed && settings.providers[id].enabled)
          const paused = ready && st?.limitedUntil && st.limitedUntil > Date.now()
          const list = models[id]?.models ?? []
          const cloud = list.filter((m) => !m.local)
          const local = list.filter((m) => m.local)
          const chosen = selectedModel({ models, settings }, id)
          const count = Math.max(cloud.length - 1, 1)
          if (!ready || !list.length) {
            return (
              <DropdownMenuItem key={id} disabled className="gap-3 rounded-lg py-2">
                <Row
                  icon={<ProviderIcon id={id} size={18} />}
                  title={PROVIDERS[id].name}
                  detail={!st?.installed ? 'Not installed' : !settings.providers[id].enabled ? 'Turned off' : loading ? 'Loading models…' : 'No models found'}
                />
              </DropdownMenuItem>
            )
          }
          return (
            <DropdownMenuSub key={id}>
              <DropdownMenuSubTrigger className={cn('gap-3 rounded-lg py-2', current === id && 'bg-accent/50')}>
                <span className="flex size-5 shrink-0 items-center justify-center">
                  <ProviderIcon id={id} size={18} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-[13.5px] font-medium">{PROVIDERS[id].name}</span>
                  <span className={cn('block truncate text-xs', paused ? 'text-warning' : 'text-muted-foreground')}>
                    {paused
                      ? `Usage limit · back about ${resetTime(st!.limitedUntil!)}`
                      : current === id && chosen
                        ? `${chosen.label}${chosen.local ? ' · on this computer' : ''}`
                        : `${count} model${count === 1 ? '' : 's'}${local.length ? ` · ${local.length} local` : ''}`}
                  </span>
                </span>
                {!paused && <LimitMeter id={id} />}
              </DropdownMenuSubTrigger>
              <DropdownMenuSubContent className="scroll-thin max-h-[420px] w-80 overflow-y-auto rounded-xl p-1.5">
                <DropdownMenuLabel className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                  {PROVIDERS[id].name}
                  <span className="font-normal">{models[id]?.source === 'cli' ? 'From your CLI' : 'From the docs'}</span>
                </DropdownMenuLabel>
                {cloud.map((m) => (
                  <DropdownMenuItem key={m.id || 'default'} className="gap-3 rounded-lg py-2" onSelect={() => pick(id, m)}>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium">{m.label}</span>
                      {m.description && <span className="block truncate text-xs text-muted-foreground">{m.description}</span>}
                    </span>
                    <span className="shrink-0 rounded-md bg-muted px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">{effortRange(m.efforts)}</span>
                    <Check className={cn('size-4 shrink-0', current === id && chosen?.id === m.id ? 'opacity-100' : 'opacity-0')} />
                  </DropdownMenuItem>
                ))}
                {local.length > 0 && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuLabel className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                      <Laptop className="size-3.5" /> On this computer
                    </DropdownMenuLabel>
                    {local.map((m) => (
                      <DropdownMenuItem key={m.id} className="gap-3 rounded-lg py-2" onSelect={() => pick(id, m)}>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[13.5px] font-medium">{m.label}</span>
                          {m.description && <span className="block truncate text-xs text-muted-foreground">{m.description}</span>}
                        </span>
                        <span className="shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground">Local</span>
                        <Check className={cn('size-4 shrink-0', current === id && chosen?.id === m.id ? 'opacity-100' : 'opacity-0')} />
                      </DropdownMenuItem>
                    ))}
                  </>
                )}
              </DropdownMenuSubContent>
            </DropdownMenuSub>
          )
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="gap-3 rounded-lg py-2 text-muted-foreground" onSelect={(e) => {
          e.preventDefault()
          void loadModels(true)
        }}>
          <RefreshCw className={cn('mx-0.5', loading && 'animate-spin')} /> {loading ? 'Refreshing models…' : 'Refresh models'}
        </DropdownMenuItem>
        {missing.length > 0 ? (
          <DropdownMenuItem className="gap-3 rounded-lg py-2" onSelect={() => openSettings('agents')}>
            <span className="flex size-5 shrink-0 items-center justify-center rounded-full border border-dashed border-muted-foreground/50 text-muted-foreground">
              <Plus className="size-3" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13px]">Add more agents</span>
              <span className="block truncate text-xs text-muted-foreground">{missing.map((id) => PROVIDERS[id].name).join(', ')}</span>
            </span>
          </DropdownMenuItem>
        ) : (
          <DropdownMenuItem className="gap-3 rounded-lg py-2 text-muted-foreground" onSelect={() => openSettings('agents')}>
            <Settings2 className="mx-0.5" /> Manage agents
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export function EffortBars({ level, className }: { level: EffortMode; className?: string }) {
  const n = level === 'auto' ? 0 : EFFORT_LEVELS.indexOf(level) + 1
  return (
    <span className={cn('flex h-3.5 items-end gap-[2px]', className)}>
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={cn('w-[3px] rounded-full bg-current', i > n && 'opacity-25')} style={{ height: 3 + i * 2 }} />
      ))}
    </span>
  )
}

/** Effort picker: only the levels the selected model accepts (all levels while on Auto). */
export function EffortPicker({ plain }: { plain?: boolean } = {}) {
  const settings = useApp((s) => s.settings)!
  const models = useApp((s) => s.models)
  const update = useApp((s) => s.update)
  const current = settings.effort
  const provider = settings.defaultProvider
  const model = provider === 'auto' ? undefined : selectedModel({ models, settings }, provider)
  const levels: EffortLevel[] = provider === 'auto' ? EFFORT_LEVELS : (model?.efforts ?? PROVIDERS[provider].efforts)

  if (provider !== 'auto' && levels.length === 0) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span className={cn(pill, 'inline-flex cursor-default items-center opacity-70')}>
            {!plain && <EffortBars level="medium" />} {plain ? 'Default' : 'Default effort'}
          </span>
        </TooltipTrigger>
        <TooltipContent className="max-w-64">{model?.effortNote ?? `${model?.label ?? PROVIDERS[provider].name} sets its own reasoning effort.`}</TooltipContent>
      </Tooltip>
    )
  }

  // A saved level the new model doesn't accept is shown as the level that will actually run.
  const effective: EffortMode = current === 'auto' || levels.includes(current) ? current : (levels.filter((l) => EFFORT_LEVELS.indexOf(l) <= EFFORT_LEVELS.indexOf(current)).at(-1) ?? levels[0])

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className={pill}>
          {!plain && <EffortBars level={effective === 'auto' ? 'high' : effective} />}
          {effective === 'auto' ? (plain ? 'Auto' : 'Auto effort') : EFFORT_META[effective].label}
          <ChevronDown className="size-3 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-72 rounded-xl p-1.5">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">
          {model && provider !== 'auto' ? `Effort · ${model.id ? model.label : PROVIDERS[provider as ProviderId].name}` : 'Effort'}
        </DropdownMenuLabel>
        <DropdownMenuItem className="gap-3 rounded-lg py-2" onSelect={() => void update({ effort: 'auto' })}>
          <Row icon={<Gauge className="text-muted-foreground" />} title="Auto" detail="Matched to how hard each task is" selected={effective === 'auto'} />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {levels.map((e) => (
          <DropdownMenuItem key={e} className="gap-3 rounded-lg py-2" onSelect={() => void update({ effort: e })}>
            <Row
              icon={<EffortBars level={e} className="text-muted-foreground" />}
              title={
                <span className="flex items-center gap-2">
                  {EFFORT_META[e].label}
                  {model?.defaultEffort === e && <span className="rounded bg-muted px-1 text-[10px] font-medium text-muted-foreground">Default</span>}
                </span>
              }
              detail={EFFORT_META[e].description}
              selected={effective === e}
            />
          </DropdownMenuItem>
        ))}
        {provider !== 'auto' && levels.length < EFFORT_LEVELS.length && (
          <div className="px-2.5 pt-1.5 pb-1 text-[11px] leading-snug text-muted-foreground">
            {model?.id ? model.label : PROVIDERS[provider as ProviderId].name} doesn’t offer {EFFORT_LEVELS.filter((l) => !levels.includes(l)).map((l) => EFFORT_META[l].label).join(', ')}.
          </div>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Workspace folder menu for the chat header. */
/**
 * The open chat's project (its folder). In a chat that has started, picking another project moves
 * the chat there; on a new chat it sets where the chat will run. "No project" chats run in the home
 * folder and appear under Chats in the sidebar.
 */
export function WorkspaceMenu({ compact }: { compact?: boolean } = {}) {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const toast = useApp((s) => s.toast)
  const setProjectDialog = useApp((s) => s.setProjectDialog)
  const thread = useThreads((s) => (s.activeId ? s.threads[s.activeId] : undefined))
  const move = useThreads((s) => s.move)
  const started = Boolean(thread?.messages.length)
  const current = started ? thread!.workspace : settings.workspace
  const pick = async (w: string | null) => {
    if (started && thread) {
      if (w === thread.workspace) return
      move(thread.id, w)
      if (w) await update({ workspace: w })
      toast({ title: w ? `Moved to ${folderName(w)}` : 'Moved out of its project', description: 'The next reply starts a fresh agent session with this chat handed over.' })
    } else await update({ workspace: w })
  }
  const choose = async () => {
    const dir = await window.worky.dialog.pickFolder()
    if (dir) await pick(dir)
  }
  const projects = [...new Set([...(current ? [current] : []), ...settings.recentWorkspaces])]
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className={cn(
            'max-w-56 gap-1.5 text-muted-foreground hover:text-foreground data-[state=open]:bg-accent',
            compact && 'h-7 rounded-full px-2.5 text-[12.5px] [&_svg:not([class*=size-])]:size-3.5'
          )}
        >
          {current ? <Folder /> : <MessageSquare />}
          <span className="truncate">{current ? folderName(current) : 'No project'}</span>
          <ChevronDown className="size-3 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align={compact ? 'start' : 'end'} side={compact ? 'top' : 'bottom'} className="w-72 rounded-xl p-1.5">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">{started ? 'Move this chat to' : 'Start this chat in'}</DropdownMenuLabel>
        {projects.map((w) => (
          <DropdownMenuItem key={w} className="gap-3 rounded-lg py-2" onSelect={() => void pick(w)}>
            <Row icon={<Folder className="text-muted-foreground" />} title={folderName(w)} detail={shortPath(w, 40)} selected={current === w} />
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem className="gap-3 rounded-lg py-2" onSelect={() => void pick(null)}>
          <Row icon={<MessageSquare className="text-muted-foreground" />} title="No project" detail="A plain chat, in your home folder" selected={!current} />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="gap-3 rounded-lg py-2" onSelect={() => void choose()}>
          <FolderOpen className="mx-0.5 text-muted-foreground" /> Open folder…
        </DropdownMenuItem>
        {current && (
          <>
            <DropdownMenuItem className="gap-3 rounded-lg py-2" onSelect={() => setProjectDialog(current)}>
              <Pencil className="mx-0.5 text-muted-foreground" /> Project instructions…
            </DropdownMenuItem>
            <DropdownMenuItem className="gap-3 rounded-lg py-2" onSelect={() => void window.worky.shell.openPath(current)}>
              <ExternalLink className="mx-0.5 text-muted-foreground" /> Show in file manager
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export const AUTONOMY_META: Record<Autonomy, { label: string; description: string; icon: ReactNode }> = {
  readonly: { label: 'Read-only', description: 'Plans and answers. Never edits files or runs commands.', icon: <Shield /> },
  balanced: { label: 'Balanced', description: 'Edits files and runs common dev commands. Asks for the rest.', icon: <ShieldCheck /> },
  full: { label: 'Full access', description: 'No permission checks. Use only in folders you trust.', icon: <ShieldAlert /> }
}

/** How freely agents act, as the composer shows it. */
const AUTONOMY_CHIP: Record<Autonomy, string> = { readonly: 'Read only', balanced: 'Ask me first', full: 'Approve for me' }

/** Approval mode, beside + in the composer: ask before risky steps, approve everything, or read only. */
export function AutonomyChip() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const current = settings.autonomy
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className={cn(pill, 'gap-1.5 px-2.5 [&_svg]:size-[15px]', current === 'full' && 'text-foreground')} aria-label={`Approval mode: ${AUTONOMY_CHIP[current]}`}>
          {AUTONOMY_META[current].icon}
          <span className="hidden sm:inline">{AUTONOMY_CHIP[current]}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-80 rounded-xl p-1.5">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">What agents may do without asking</DropdownMenuLabel>
        {(['balanced', 'full', 'readonly'] as Autonomy[]).map((a) => (
          <DropdownMenuItem key={a} className="gap-3 rounded-lg py-2" onSelect={() => void update({ autonomy: a })}>
            <Row icon={<span className="text-muted-foreground [&_svg]:size-4">{AUTONOMY_META[a].icon}</span>} title={AUTONOMY_CHIP[a]} detail={AUTONOMY_META[a].description} selected={current === a} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

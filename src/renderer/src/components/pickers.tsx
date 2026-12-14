import type { ReactNode } from 'react'
import { Brain, Check, ChevronDown, ExternalLink, Folder, FolderOpen, MessageSquare, Pencil, Rocket, Settings2, Shield, ShieldAlert, ShieldCheck, Sparkles, Zap } from '@/components/icons'
import { useThreads } from '@/store/threads'
import { PROVIDERS } from '@shared/providers'
import { PROVIDER_IDS, type Autonomy, type EffortMode, type ProviderId } from '@shared/types'
import { useApp } from '@/store/app'
import { cn, folderName, shortPath } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from './ui/dropdown-menu'
import { Button } from './ui/button'
import { ModelIcon, modelName } from './model-icon'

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
export const AUTONOMY_CHIP: Record<Autonomy, string> = { readonly: 'Read only', balanced: 'Ask me first', full: 'Approve for me' }

/** Approval mode, beside + in the composer: ask before risky steps, approve everything, or read only. */
export function AutonomyChip() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const current = settings.autonomy
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className={cn(pill, 'h-7 gap-1.5 px-2.5 text-[12.5px] font-normal [&_svg]:size-3.5', current === 'full' && 'text-foreground')} aria-label={`Approval mode: ${AUTONOMY_CHIP[current]}`}>
          {AUTONOMY_META[current].icon}
          <span>{AUTONOMY_CHIP[current]}</span>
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

/** The Grok-style modes: one choice for how hard to think, mapped onto effort. */
export const MODES: { id: EffortMode; label: string; detail: string; icon: ReactNode }[] = [
  { id: 'auto', label: 'Auto', detail: 'Thinks as hard as each task needs', icon: <Sparkles /> },
  { id: 'low', label: 'Fast', detail: 'Quick answers at the lowest cost', icon: <Zap /> },
  { id: 'high', label: 'Expert', detail: 'Thinks harder on tough problems', icon: <Brain /> },
  { id: 'max', label: 'Heavy', detail: 'Maximum reasoning for the hardest work', icon: <Rocket /> }
]
const MODE_LABEL: Record<EffortMode, string> = { auto: 'Auto', low: 'Fast', medium: 'Balanced', high: 'Expert', xhigh: 'Expert+', max: 'Heavy' }

/** Models from each agent you can use, by name: the agent's default first, then up to four more. */
function useModelChoices() {
  const settings = useApp((s) => s.settings)!
  const providers = useApp((s) => s.providers)
  const catalogs = useApp((s) => s.models)
  const agents = PROVIDER_IDS.filter((id) => providers[id]?.installed && settings.providers[id]?.enabled)
  return agents.flatMap((id) => {
    const list = (catalogs[id]?.models ?? []).filter((m) => !m.isDefault && !m.id.startsWith('local:'))
    const seen = new Set<string>()
    const unique = list.filter((m) => (seen.has(m.label) ? false : (seen.add(m.label), true))).slice(0, 4)
    return unique.length ? unique.map((m) => ({ provider: id, id: m.id, label: m.label, detail: m.description })) : [{ provider: id, id: '', label: '', detail: undefined }]
  })
}

/**
 * One control for how hard to think and which model, like the mode switch in the Grok app.
 * Models are listed by name with their maker's mark; the agent that runs one is a quiet note.
 */
export function ModePicker() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const openSettings = useApp((s) => s.openSettings)
  const catalogs = useApp((s) => s.models)
  const choices = useModelChoices()
  const agent = settings.defaultProvider
  const modelId = agent !== 'auto' ? (settings.providers[agent]?.model ?? '') : ''
  const modelLabel = agent !== 'auto' ? catalogs[agent]?.models.find((m) => m.id === modelId && !m.isDefault)?.label : undefined
  const mode = MODE_LABEL[settings.effort] ?? 'Auto'
  const name = agent !== 'auto' ? modelName(agent, modelLabel) : ''
  const label = agent === 'auto' ? mode : settings.effort === 'auto' ? name : `${mode} · ${name}`
  const pick = (provider: ProviderId, id: string) =>
    void update({ defaultProvider: provider, providers: { ...settings.providers, [provider]: { ...settings.providers[provider], model: id } } })

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className={cn(pill, 'max-w-[240px] gap-1.5 pr-2 pl-3 text-foreground/85')} aria-label={`Mode: ${label}`}>
          {agent !== 'auto' && <ModelIcon provider={agent} model={modelId} label={modelLabel} size={14} />}
          <span className="truncate">{label}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" sideOffset={8} className="max-h-[min(560px,var(--radix-dropdown-menu-content-available-height))] w-76 overflow-y-auto rounded-2xl p-1.5">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Thinking</DropdownMenuLabel>
        {MODES.map((m) => (
          <DropdownMenuItem key={m.id} className="gap-3 rounded-xl py-2" onSelect={() => void update({ effort: m.id })}>
            <Row icon={<span className="text-muted-foreground [&_svg]:size-4">{m.icon}</span>} title={m.label} detail={m.detail} selected={settings.effort === m.id} />
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Model</DropdownMenuLabel>
        <DropdownMenuItem
          className="gap-3 rounded-xl py-2"
          onSelect={() =>
            // Back to Auto: the model this menu pinned goes back to the agent's default, so Auto can match models to tasks.
            void update(agent === 'auto' ? { defaultProvider: 'auto' } : { defaultProvider: 'auto', providers: { ...settings.providers, [agent]: { ...settings.providers[agent], model: '' } } })
          }
        >
          <Row icon={<Sparkles className="size-4 text-muted-foreground" />} title="Auto" detail="The best model for each task" selected={agent === 'auto'} />
        </DropdownMenuItem>
        {choices.map((c) => (
          <DropdownMenuItem key={`${c.provider}:${c.id}`} className="gap-3 rounded-xl py-1.5" onSelect={() => pick(c.provider, c.id)}>
            <Row
              icon={<ModelIcon provider={c.provider} model={c.id} label={c.label} size={16} />}
              title={
                <span className="flex items-baseline gap-1.5">
                  <span className="truncate">{modelName(c.provider, c.label)}</span>
                  <span className="shrink-0 text-[11.5px] font-normal text-muted-foreground">{PROVIDERS[c.provider].name}</span>
                </span>
              }
              selected={agent === c.provider && modelId === c.id}
            />
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="rounded-xl text-[13px] text-muted-foreground" onSelect={() => openSettings('agents')}>
          <Settings2 /> More models, keys and plans…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

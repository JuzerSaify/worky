import type { ReactNode } from 'react'
import { Brain, Check, ChevronDown, ExternalLink, Folder, FolderOpen, MessageSquare, Pencil, Rocket, Settings2, Shield, ShieldAlert, ShieldCheck, Sparkles, Zap } from '@/components/icons'
import { useThreads } from '@/store/threads'
import { PROVIDERS } from '@shared/providers'
import { PROVIDER_IDS, type Autonomy, type EffortMode } from '@shared/types'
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
import { ProviderIcon } from './brand'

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

/** The Grok-style modes: one choice for how hard to think, mapped onto effort. */
export const MODES: { id: EffortMode; label: string; detail: string; icon: ReactNode }[] = [
  { id: 'auto', label: 'Auto', detail: 'Picks the agent and effort for each task', icon: <Sparkles /> },
  { id: 'low', label: 'Fast', detail: 'Quick answers at the lowest cost', icon: <Zap /> },
  { id: 'high', label: 'Expert', detail: 'Thinks harder on tough problems', icon: <Brain /> },
  { id: 'max', label: 'Heavy', detail: 'Maximum reasoning for the hardest work', icon: <Rocket /> }
]
const MODE_LABEL: Record<EffortMode, string> = { auto: 'Auto', low: 'Fast', medium: 'Balanced', high: 'Expert', xhigh: 'Expert+', max: 'Heavy' }

/** One control for mode and agent, like the mode switch in the Grok app. */
export function ModePicker() {
  const settings = useApp((s) => s.settings)!
  const providers = useApp((s) => s.providers)
  const update = useApp((s) => s.update)
  const openSettings = useApp((s) => s.openSettings)
  const agents = PROVIDER_IDS.filter((id) => providers[id]?.installed && settings.providers[id]?.enabled)
  const agent = settings.defaultProvider
  const label = MODE_LABEL[settings.effort] ?? 'Auto'
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className={cn(pill, 'gap-1.5 pr-2 pl-3 text-foreground/85')} aria-label={`Mode: ${label}${agent !== 'auto' ? `, ${PROVIDERS[agent].name}` : ''}`}>
          {agent !== 'auto' && <ProviderIcon id={agent} size={14} />}
          <span>{agent !== 'auto' ? `${label} · ${PROVIDERS[agent].name}` : label}</span>
          <ChevronDown className="size-3.5 opacity-60" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" sideOffset={8} className="w-72 rounded-2xl p-1.5">
        {MODES.map((m) => (
          <DropdownMenuItem key={m.id} className="gap-3 rounded-xl py-2" onSelect={() => void update({ effort: m.id })}>
            <Row icon={<span className="text-muted-foreground [&_svg]:size-4">{m.icon}</span>} title={m.label} detail={m.detail} selected={settings.effort === m.id} />
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Agent</DropdownMenuLabel>
        <DropdownMenuItem className="gap-3 rounded-xl py-1.5" onSelect={() => void update({ defaultProvider: 'auto' })}>
          <Row icon={<Sparkles className="size-4 text-muted-foreground" />} title="Best for each task" selected={agent === 'auto'} />
        </DropdownMenuItem>
        {agents.map((id) => (
          <DropdownMenuItem key={id} className="gap-3 rounded-xl py-1.5" onSelect={() => void update({ defaultProvider: id })}>
            <Row icon={<ProviderIcon id={id} size={16} />} title={PROVIDERS[id].name} selected={agent === id} />
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="rounded-xl text-[13px] text-muted-foreground" onSelect={() => openSettings('agents')}>
          <Settings2 /> Models, keys and subscriptions…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

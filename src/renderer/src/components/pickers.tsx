import type { ReactNode } from 'react'
import { Atom, Brain, Check, ChevronDown, ExternalLink, Folder, FolderOpen, Gauge, MessageSquare, Pencil, Rocket, Settings2, Shield, ShieldAlert, ShieldCheck, Zap } from '@/components/icons'
import { activeRunFor, useThreads } from '@/store/threads'
import { EFFORT_LEVELS, type Autonomy, type EffortLevel } from '@shared/types'
import { EFFORT_META, EFFORT_NOTE, modelFor } from '@shared/models'
import { useApp } from '@/store/app'
import { cn, folderName, shortPath } from '@/lib/utils'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from './ui/dropdown-menu'
import { Button } from './ui/button'
import { ModelIcon } from './model-icon'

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
      toast({ title: w ? `Moved to ${folderName(w)}` : 'Moved out of its project', description: 'The next reply works in the new folder.' })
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
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">What Worky may do without asking</DropdownMenuLabel>
        {(['balanced', 'full', 'readonly'] as Autonomy[]).map((a) => (
          <DropdownMenuItem key={a} className="gap-3 rounded-lg py-2" onSelect={() => void update({ autonomy: a })}>
            <Row icon={<span className="text-muted-foreground [&_svg]:size-4">{AUTONOMY_META[a].icon}</span>} title={AUTONOMY_CHIP[a]} detail={AUTONOMY_META[a].description} selected={current === a} />
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator className="my-1.5" />
        <DropdownMenuCheckboxItem
          className="rounded-lg py-2 text-[13px]"
          checked={settings.deepseek?.reviewEdits === true}
          disabled={current === 'readonly'}
          onSelect={(e) => e.preventDefault()}
          onCheckedChange={(v) => void update({ deepseek: { ...settings.deepseek, reviewEdits: v === true } })}
        >
          <div className="min-w-0">
            <div>Review file changes first</div>
            <div className="text-[12px] text-muted-foreground">See each change as a diff, then Apply or Skip</div>
          </div>
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

export const EFFORT_ICON: Record<EffortLevel, ReactNode> = { low: <Zap />, medium: <Gauge />, high: <Brain />, xhigh: <Atom />, max: <Rocket /> }

/**
 * Set the effort, and move the task running in this chat to it: the engine picks it up at its
 * next step, so nothing restarts and nothing is lost.
 */
export function useSetEffort() {
  const update = useApp((s) => s.update)
  return (effort: EffortLevel) => {
    void update({ effort })
    const { activeId, threads } = useThreads.getState()
    if (activeId && activeRunFor(threads[activeId])) void window.worky.agent.setEffort(activeId, effort)
  }
}

/** The one effort control: five levels, each named with exactly what it sends to DeepSeek. */
export function ModePicker({ variant = 'composer' }: { variant?: 'composer' | 'header' | 'footer' } = {}) {
  const settings = useApp((s) => s.settings)!
  const openSettings = useApp((s) => s.openSettings)
  const setEffort = useSetEffort()
  const effort = settings.effort
  const meta = EFFORT_META[effort] ?? EFFORT_META.medium
  const model = modelFor(effort).label.replace(/^DeepSeek /, '')
  const label = meta.label
  const footerLabel = `${model} · ${label}`
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {variant === 'footer' ? (
          <Button variant="ghost" className={cn(pill, 'h-9 max-w-[240px] gap-1.5 rounded-full px-3 text-[13px] font-normal text-foreground/75 [&_svg]:size-3.5')} aria-label={`Effort: ${label}, ${meta.sends}`}>
            <ModelIcon size={14} />
            <span className="truncate">{footerLabel}</span>
            <ChevronDown className="shrink-0 opacity-60" />
          </Button>
        ) : variant === 'header' ? (
          <Button variant="ghost" className="no-drag h-9 gap-1.5 rounded-xl px-2.5 text-[17px] font-medium tracking-[-0.01em]" aria-label={`Worky, ${label} effort`}>
            Worky
            <span className="text-[15px] font-normal text-muted-foreground">{label}</span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
          </Button>
        ) : (
        <Button variant="ghost" className={cn(pill, 'max-w-[240px] gap-1.5 pr-2 pl-3 text-foreground/85')} aria-label={`Effort: ${label}, ${meta.sends}`}>
          <span className="text-muted-foreground [&_svg]:size-3.5">{EFFORT_ICON[effort]}</span>
          <span className="truncate">{label}</span>
          <ChevronDown className="size-3.5 shrink-0 opacity-60" />
        </Button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent align={variant === 'composer' ? 'end' : 'start'} side={variant === 'header' ? 'bottom' : 'top'} sideOffset={8} className="max-h-[min(560px,var(--radix-dropdown-menu-content-available-height))] w-76 overflow-y-auto rounded-2xl p-1.5">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Effort</DropdownMenuLabel>
        {EFFORT_LEVELS.map((e) => (
          <DropdownMenuItem key={e} className="gap-3 rounded-xl py-2" onSelect={() => setEffort(e)}>
            <Row
              icon={<span className="text-muted-foreground [&_svg]:size-4">{EFFORT_ICON[e]}</span>}
              title={
                <span className="flex items-baseline gap-2">
                  {EFFORT_META[e].label}
                  <span className="text-[11.5px] font-normal text-muted-foreground">{EFFORT_META[e].sends}</span>
                </span>
              }
              detail={EFFORT_META[e].description}
              selected={effort === e}
            />
          </DropdownMenuItem>
        ))}
        <p className="px-2.5 pt-1.5 pb-1 text-[11.5px] leading-snug text-muted-foreground">{EFFORT_NOTE}</p>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="rounded-xl text-[13px] text-muted-foreground" onSelect={() => openSettings('agent')}>
          <Settings2 /> Agent settings…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

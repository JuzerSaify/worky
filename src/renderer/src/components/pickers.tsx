import type { ReactNode } from 'react'
import { Check, ChevronDown, ExternalLink, Folder, FolderOpen, House, Settings2, Shield, ShieldAlert, ShieldCheck, Gauge } from 'lucide-react'
import { EFFORT_META, PROVIDERS } from '@shared/providers'
import { EFFORT_LEVELS, PROVIDER_IDS, type Autonomy, type EffortMode } from '@shared/types'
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
import { Logo, ProviderIcon } from './brand'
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
export function ModelPicker() {
  const settings = useApp((s) => s.settings)!
  const providers = useApp((s) => s.providers)
  const update = useApp((s) => s.update)
  const openSettings = useApp((s) => s.openSettings)
  const current = settings.defaultProvider

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className={pill}>
          {current === 'auto' ? <Logo size={15} className="rounded-[4px]" /> : <ProviderIcon id={current} size={15} />}
          {current === 'auto' ? 'Auto' : PROVIDERS[current].name}
          <ChevronDown className="size-3 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-72 rounded-xl p-1.5">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Model</DropdownMenuLabel>
        <DropdownMenuItem className="gap-3 rounded-lg py-2" onSelect={() => void update({ defaultProvider: 'auto' })}>
          <Row icon={<Logo size={18} />} title="Auto" detail="Best agent for each task" selected={current === 'auto'} />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {PROVIDER_IDS.map((id) => {
          const st = providers[id]
          const ready = Boolean(st?.installed && settings.providers[id].enabled)
          return (
            <DropdownMenuItem key={id} disabled={!ready} className="gap-3 rounded-lg py-2" onSelect={() => void update({ defaultProvider: id })}>
              <Row
                icon={<ProviderIcon id={id} size={18} />}
                title={PROVIDERS[id].name}
                detail={
                  ready && st?.limitedUntil && st.limitedUntil > Date.now()
                    ? `Usage limit · back about ${resetTime(st.limitedUntil)}`
                    : ready
                      ? `${PROVIDERS[id].vendor}${st?.version ? ' · v' + st.version : ''}`
                      : st?.installed
                        ? 'Turned off'
                        : 'Not installed'
                }
                selected={current === id}
              />
            </DropdownMenuItem>
          )
        })}
        <DropdownMenuSeparator />
        <DropdownMenuItem className="gap-3 rounded-lg py-2 text-muted-foreground" onSelect={() => openSettings('agents')}>
          <Settings2 className="mx-0.5" /> Manage agents
        </DropdownMenuItem>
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

export function EffortPicker() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const current = settings.effort
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className={pill}>
          <EffortBars level={current === 'auto' ? 'high' : current} />
          {current === 'auto' ? 'Auto effort' : EFFORT_META[current].label}
          <ChevronDown className="size-3 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="w-72 rounded-xl p-1.5">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Effort</DropdownMenuLabel>
        <DropdownMenuItem className="gap-3 rounded-lg py-2" onSelect={() => void update({ effort: 'auto' })}>
          <Row icon={<Gauge className="text-muted-foreground" />} title="Auto" detail="Matched to how hard each task is" selected={current === 'auto'} />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        {EFFORT_LEVELS.map((e) => (
          <DropdownMenuItem key={e} className="gap-3 rounded-lg py-2" onSelect={() => void update({ effort: e })}>
            <Row icon={<EffortBars level={e} className="text-muted-foreground" />} title={EFFORT_META[e].label} detail={EFFORT_META[e].description} selected={current === e} />
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Workspace folder menu for the chat header. */
export function WorkspaceMenu() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const choose = async () => {
    const dir = await window.worky.dialog.pickFolder()
    if (dir) await update({ workspace: dir })
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="sm" className="max-w-56 gap-1.5 text-muted-foreground hover:text-foreground data-[state=open]:bg-accent">
          <Folder />
          <span className="truncate">{settings.workspace ? folderName(settings.workspace) : 'Home folder'}</span>
          <ChevronDown className="size-3 opacity-50" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72 rounded-xl p-1.5">
        <DropdownMenuLabel className="text-xs font-medium text-muted-foreground">Workspace</DropdownMenuLabel>
        {settings.recentWorkspaces.map((w) => (
          <DropdownMenuItem key={w} className="gap-3 rounded-lg py-2" onSelect={() => void update({ workspace: w })}>
            <Row icon={<Folder className="text-muted-foreground" />} title={folderName(w)} detail={shortPath(w, 40)} selected={settings.workspace === w} />
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem className="gap-3 rounded-lg py-2" onSelect={() => void update({ workspace: null })}>
          <Row icon={<House className="text-muted-foreground" />} title="Home folder" selected={!settings.workspace} />
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem className="gap-3 rounded-lg py-2" onSelect={() => void choose()}>
          <FolderOpen className="mx-0.5 text-muted-foreground" /> Open folder…
        </DropdownMenuItem>
        {settings.workspace && (
          <DropdownMenuItem className="gap-3 rounded-lg py-2" onSelect={() => void window.worky.shell.openPath(settings.workspace!)}>
            <ExternalLink className="mx-0.5 text-muted-foreground" /> Show in file manager
          </DropdownMenuItem>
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

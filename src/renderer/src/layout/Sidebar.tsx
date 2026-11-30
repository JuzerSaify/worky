import { memo, useMemo, useState } from 'react'
import {
  ArrowDownToLine,
  ChevronsUpDown,
  Ellipsis,
  ExternalLink,
  Keyboard,
  Monitor,
  Moon,
  PanelLeftClose,
  Pencil,
  Search,
  Settings,
  Sun,
  SquarePen,
  Trash2,
  Cpu,
  Layers,
  Palette
} from 'lucide-react'
import { PROVIDER_IDS, type ThemePref } from '@shared/types'
import { useApp } from '@/store/app'
import { activeRunFor, useThreads, waitingOnUser } from '@/store/threads'
import { Logo, UserAvatar } from '@/components/brand'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Spinner } from '@/components/form'
import { cn, dayBucket, isMac, hotkey } from '@/lib/utils'
import { startNewTask } from '@/lib/run'

export function Sidebar() {
  // One string per list state: streaming tokens change a thread but not this, so the list stays put.
  const key = useThreads((s) =>
    Object.values(s.threads)
      .filter((t) => t.messages.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((t) => [t.id, t.title, dayBucket(t.updatedAt), activeRunFor(t) ? 1 : 0, waitingOnUser(t) ? 1 : 0].join('\u0001'))
      .join('\u0002')
  )
  const activeId = useThreads((s) => s.activeId)
  const setSidebar = useApp((s) => s.setSidebar)
  const setPalette = useApp((s) => s.setPalette)
  const setPanel = useApp((s) => s.setPanel)
  const openSettings = useApp((s) => s.openSettings)

  const groups = useMemo(() => {
    const out = new Map<string, Row[]>()
    for (const line of key ? key.split('\u0002') : []) {
      const [id, title, day, running, waiting] = line.split('\u0001')
      out.set(day, [...(out.get(day) ?? []), { id, title, running: running === '1', waiting: waiting === '1' }])
    }
    return [...out.entries()]
  }, [key])

  return (
    <aside className="flex w-[260px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
      <div className={cn('drag flex h-12 shrink-0 items-center gap-2 pr-2', isMac ? 'pl-[82px]' : 'pl-4')}>
        <Logo size={22} />
        <span className="text-[16px] font-semibold tracking-[-0.02em]">Worky</span>
        <div className="flex-1" />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={() => setSidebar(false)} aria-label="Close sidebar">
              <PanelLeftClose />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom">
            Close sidebar <Kbd className="ml-1">{hotkey('B')}</Kbd>
          </TooltipContent>
        </Tooltip>
      </div>

      <nav className="space-y-px px-2 pt-1 pb-2">
        <NavRow icon={<SquarePen />} label="New chat" hint={hotkey('N')} onClick={startNewTask} />
        <NavRow icon={<Search />} label="Search chats" hint={hotkey('K')} onClick={() => setPalette(true)} />
        <NavRow icon={<Layers />} label="Artifacts" onClick={() => setPanel(true, 'artifacts')} />
        <NavRow icon={<Cpu />} label="Agents" onClick={() => openSettings('agents')} />
      </nav>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        <nav className="px-2 pb-4">
          {groups.length === 0 && <p className="px-3 pt-3 text-[13px] leading-relaxed text-muted-foreground">Your chats will show up here.</p>}
          {groups.map(([label, list]) => (
            <div key={label} className="mt-5 first:mt-3">
              <div className="px-3 pb-1 text-[12.5px] text-muted-foreground">{label}</div>
              {list.map((t) => (
                <ThreadItem key={t.id} thread={t} active={t.id === activeId} />
              ))}
            </div>
          ))}
        </nav>
      </div>

      <div className="border-t border-sidebar-border p-2">
        <UpdateRow />
        <ProfileMenu />
      </div>
    </aside>
  )
}

function NavRow({ icon, label, hint, onClick }: { icon: React.ReactNode; label: string; hint?: string; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className="group flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[14px] text-sidebar-foreground transition-colors hover:bg-sidebar-accent [&_svg]:size-[17px] [&_svg]:text-sidebar-foreground/80"
    >
      {icon}
      <span className="flex-1 text-left">{label}</span>
      {hint && <span className="text-[11.5px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">{hint}</span>}
    </button>
  )
}

type Row = { id: string; title: string; running: boolean; waiting: boolean }

const ThreadItem = memo(function ThreadItem({ thread, active }: { thread: Row; active: boolean }) {
  const setActive = useThreads((s) => s.setActive)
  const rename = useThreads((s) => s.rename)
  const remove = useThreads((s) => s.remove)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(thread.title)
  const [menuOpen, setMenuOpen] = useState(false)
  const { running, waiting } = thread

  if (editing) {
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.target.select()}
        onBlur={() => {
          rename(thread.id, draft)
          setEditing(false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            setDraft(thread.title)
            setEditing(false)
          }
        }}
        className="h-9 w-full rounded-lg border border-ring bg-background px-3 text-sm outline-none"
      />
    )
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => setActive(thread.id)}
      onDoubleClick={() => setEditing(true)}
      onKeyDown={(e) => e.key === 'Enter' && setActive(thread.id)}
      className={cn(
        'group relative flex h-9 items-center gap-2 rounded-lg px-3 text-[14px] transition-colors',
        active || menuOpen ? 'bg-sidebar-accent text-foreground' : 'text-sidebar-foreground/90 hover:bg-sidebar-accent/60 hover:text-foreground'
      )}
    >
      <span className="min-w-0 flex-1 truncate">{thread.title}</span>
      {waiting ? (
        <span className="size-2 shrink-0 rounded-full bg-warning" title="Waiting for your approval" />
      ) : (
        running && <Spinner className="size-3.5 text-brand" />
      )}
      <DropdownMenu onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            onClick={(e) => e.stopPropagation()}
            className={cn(
              'flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground',
              menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
            )}
            aria-label="Chat options"
          >
            <Ellipsis className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-44 rounded-xl" onClick={(e) => e.stopPropagation()}>
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuItem variant="destructive" onSelect={() => remove(thread.id)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
})

/** Appears once a new version has downloaded, like the restart prompts in other desktop AI apps. */
function UpdateRow() {
  const u = useApp((s) => s.updateInfo)
  if (u.status !== 'ready') return null
  return (
    <button
      onClick={() => void window.worky.updater.install()}
      title={`Restart to update to Worky ${u.version}`}
      className="mb-1 flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-sidebar-accent"
    >
      <span className="flex size-6 items-center justify-center rounded-md bg-brand/12 text-brand [&_svg]:size-3.5">
        <ArrowDownToLine />
      </span>
      <span className="min-w-0 flex-1 truncate">Update ready</span>
      <span className="font-medium text-brand">Restart</span>
    </button>
  )
}

function ProfileMenu() {
  const settings = useApp((s) => s.settings)!
  const providers = useApp((s) => s.providers)
  const update = useApp((s) => s.update)
  const openSettings = useApp((s) => s.openSettings)
  const name = settings.userName || 'You'
  const connected = PROVIDER_IDS.filter((id) => providers[id]?.installed && settings.providers[id].enabled).length

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button className="flex w-full items-center gap-3 rounded-lg p-2 text-left transition-colors hover:bg-sidebar-accent data-[state=open]:bg-sidebar-accent">
          <UserAvatar name={name} />
          <div className="min-w-0 flex-1 leading-tight">
            <div className="truncate text-sm font-medium">{name}</div>
            <div className="truncate text-xs text-muted-foreground">
              {connected} agent{connected === 1 ? '' : 's'} connected
            </div>
          </div>
          <ChevronsUpDown className="size-4 text-muted-foreground" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-60 rounded-xl">
        <DropdownMenuLabel className="flex items-center gap-3 py-2 font-normal">
          <UserAvatar name={name} />
          <div className="leading-tight">
            <div className="text-sm font-medium">{name}</div>
            <div className="text-xs text-muted-foreground">Local profile</div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openSettings('general')}>
          <Settings /> Settings
          <DropdownMenuShortcut>{hotkey(',')}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openSettings('agents')}>
          <Cpu /> Agents
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2">
            <Palette className="size-4 text-muted-foreground" /> Theme
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="rounded-xl">
            <DropdownMenuRadioGroup value={settings.theme} onValueChange={(v) => void update({ theme: v as ThemePref })}>
              <DropdownMenuRadioItem value="system">
                <Monitor /> System
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="light">
                <Sun /> Light
              </DropdownMenuRadioItem>
              <DropdownMenuRadioItem value="dark">
                <Moon /> Dark
              </DropdownMenuRadioItem>
            </DropdownMenuRadioGroup>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onSelect={() => useApp.getState().setPalette(true)}>
          <Keyboard /> Commands
          <DropdownMenuShortcut>{hotkey('K')}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => window.worky.shell.openExternal('https://github.com/JuzerSaify/worky')}>
          <ExternalLink /> Help & source
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

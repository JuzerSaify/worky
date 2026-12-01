import { memo, useMemo, useState } from 'react'
import {
  ArrowDownToLine,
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
  Palette,
  Plus,
  Folder,
  FolderOpen,
  FolderPlus,
  Star,
  MessageSquare
} from '@/components/icons'
import { PROVIDERS } from '@shared/providers'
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
import { useConnectors } from '@/store/connectors'
import { appById } from '@shared/apps'
import { ConnectorLogo } from '@/features/connectors/ConnectorLogo'
import { cn, dayBucket, isMac, hotkey } from '@/lib/utils'
import { startNewTask } from '@/lib/run'

const COLLAPSED_KEY = 'worky.sidebar.collapsed'
const readCollapsed = (): string[] => {
  try {
    return JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]')
  } catch {
    return []
  }
}

type Row = { id: string; title: string; running: boolean; waiting: boolean; workspace: string | null; pinned: boolean; day: string }

/** Starred chats, then each project (folder) with its chats, then chats outside any project. */
export function Sidebar() {
  // One string per list state: streaming tokens change a thread but not this, so the list stays put.
  const key = useThreads((s) =>
    Object.values(s.threads)
      .filter((t) => t.messages.length > 0)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((t) => [t.id, t.title, dayBucket(t.updatedAt), activeRunFor(t) ? 1 : 0, waitingOnUser(t) ? 1 : 0, t.workspace ?? '', t.pinned ? 1 : 0].join('\u0001'))
      .join('\u0002')
  )
  const activeId = useThreads((s) => s.activeId)
  const activeWorkspace = useThreads((s) => (s.activeId ? s.threads[s.activeId]?.workspace : undefined))
  const recent = useApp((s) => s.settings?.recentWorkspaces ?? [])
  const setSidebar = useApp((s) => s.setSidebar)
  const setPalette = useApp((s) => s.setPalette)
  const update = useApp((s) => s.update)
  const [collapsed, setCollapsed] = useState<string[]>(readCollapsed)

  const { starred, projects, loose } = useMemo(() => {
    const rows: Row[] = (key ? key.split('\u0002') : []).map((line) => {
      const [id, title, day, running, waiting, workspace, pinned] = line.split('\u0001')
      return { id, title, day, running: running === '1', waiting: waiting === '1', workspace: workspace || null, pinned: pinned === '1' }
    })
    const byProject = new Map<string, Row[]>()
    // Recent folders show as projects even before their first chat, so you can start one there.
    for (const w of recent.slice(0, 6)) byProject.set(w, [])
    for (const r of rows) if (r.workspace && !r.pinned) byProject.set(r.workspace, [...(byProject.get(r.workspace) ?? []), r])
    const order = [...byProject.entries()].sort((a, b) => (b[1].length ? 1 : 0) - (a[1].length ? 1 : 0))
    const days = new Map<string, Row[]>()
    for (const r of rows) if (!r.workspace && !r.pinned) days.set(r.day, [...(days.get(r.day) ?? []), r])
    return { starred: rows.filter((r) => r.pinned), projects: order, loose: [...days.entries()] }
  }, [key, recent])

  const toggle = (path: string) => {
    const next = collapsed.includes(path) ? collapsed.filter((p) => p !== path) : [...collapsed, path]
    setCollapsed(next)
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify(next))
    } catch {
      /* ignore */
    }
  }
  const newProject = async () => {
    const dir = await window.worky.dialog.pickFolder()
    if (!dir) return
    await update({ workspace: dir })
    startNewTask()
  }
  const empty = !starred.length && !projects.length && !loose.length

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
      </nav>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        <nav className="px-2 pb-4">
          {empty && <p className="px-3 pt-3 text-[13px] leading-relaxed text-muted-foreground">Your chats will show up here.</p>}

          {starred.length > 0 && (
            <Section label="Starred">
              {starred.map((t) => (
                <ThreadItem key={t.id} thread={t} active={t.id === activeId} />
              ))}
            </Section>
          )}

          <Section
            label="Projects"
            action={
              <button onClick={() => void newProject()} className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-sidebar-accent hover:text-foreground" aria-label="New project" title="New project: open a folder">
                <Plus className="size-3.5" />
              </button>
            }
          >
            {projects.length === 0 && (
              <button onClick={() => void newProject()} className="flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground">
                <FolderPlus className="size-4" /> Open a folder as a project
              </button>
            )}
            {projects.map(([path, list]) => (
              <ProjectGroup key={path} path={path} chats={list} open={!collapsed.includes(path)} current={activeWorkspace === path} onToggle={() => toggle(path)} activeId={activeId} />
            ))}
          </Section>

          {loose.length > 0 && (
            <div className="mt-5">
              <div className="px-3 pb-1 text-[12.5px] font-medium text-muted-foreground">Chats</div>
              {loose.map(([label, list]) => (
                <div key={label} className="mt-2 first:mt-0">
                  <div className="px-3 pt-1 pb-0.5 text-[11.5px] text-muted-foreground/80">{label}</div>
                  {list.map((t) => (
                    <ThreadItem key={t.id} thread={t} active={t.id === activeId} />
                  ))}
                </div>
              ))}
            </div>
          )}
        </nav>
      </div>

      <div className="border-t border-sidebar-border p-2">
        <UpdateRow />
        <div className="flex items-center gap-2">
          <ProfileMenu />
          <ConnectorsButton />
        </div>
      </div>
    </aside>
  )
}

function Section({ label, action, children }: { label: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div className="mt-5 first:mt-3">
      <div className="flex h-6 items-center justify-between pr-1 pl-3">
        <span className="text-[12.5px] font-medium text-muted-foreground">{label}</span>
        {action}
      </div>
      <div className="mt-0.5">{children}</div>
    </div>
  )
}

const SHOWN = 5

function ProjectGroup({ path, chats, open, current, onToggle, activeId }: { path: string; chats: Row[]; open: boolean; current: boolean; onToggle: () => void; activeId: string | null }) {
  const update = useApp((s) => s.update)
  const setProjectDialog = useApp((s) => s.setProjectDialog)
  const hasInstructions = useApp((s) => Boolean(s.settings?.projects?.[path]?.instructions?.trim()))
  const [all, setAll] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const name = path.split(/[\\/]/).filter(Boolean).pop() ?? path
  const newChat = async () => {
    await update({ workspace: path })
    startNewTask()
  }
  const list = all ? chats : chats.slice(0, SHOWN)
  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => e.key === 'Enter' && onToggle()}
        className={cn(
          'group flex h-9 items-center gap-2.5 rounded-lg pr-1 pl-2.5 text-[14px] transition-colors',
          menuOpen ? 'bg-sidebar-accent' : 'hover:bg-sidebar-accent/60',
          current && !open ? 'text-foreground' : 'text-sidebar-foreground/90'
        )}
        title={path}
      >
        {open ? <FolderOpen className="size-4 shrink-0 text-sidebar-foreground/80" /> : <Folder className="size-4 shrink-0 text-sidebar-foreground/80" />}
        <span className="min-w-0 flex-1 truncate">{name}</span>
        {hasInstructions && <span className="size-1.5 shrink-0 rounded-full bg-foreground/40" title="Has project instructions" />}
        <span className={cn('flex items-center', menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}>
          <button
            onClick={(e) => {
              e.stopPropagation()
              void newChat()
            }}
            className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground"
            aria-label={`New chat in ${name}`}
            title={`New chat in ${name}`}
          >
            <SquarePen className="size-3.5" />
          </button>
          <DropdownMenu onOpenChange={setMenuOpen}>
            <DropdownMenuTrigger asChild>
              <button onClick={(e) => e.stopPropagation()} className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground" aria-label={`${name} options`}>
                <Ellipsis className="size-4" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-56 rounded-xl" onClick={(e) => e.stopPropagation()}>
              <DropdownMenuItem onSelect={() => void newChat()}>
                <SquarePen /> New chat in project
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => setProjectDialog(path)}>
                <Pencil /> Project instructions…
              </DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void window.worky.shell.openPath(path)}>
                <ExternalLink /> Show in file manager
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>
      {open && (
        <div className="ml-[17px] border-l border-sidebar-border pl-1.5">
          {chats.length === 0 && <p className="px-2.5 py-1.5 text-[12.5px] text-muted-foreground">No chats yet</p>}
          {list.map((t) => (
            <ThreadItem key={t.id} thread={t} active={t.id === activeId} compact />
          ))}
          {chats.length > SHOWN && (
            <button onClick={() => setAll(!all)} className="flex h-8 w-full items-center rounded-lg px-2.5 text-[12.5px] text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground">
              {all ? 'Show less' : `Show ${chats.length - SHOWN} more`}
            </button>
          )}
        </div>
      )}
    </div>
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

/** A chat as Markdown, for the "Export" action. */
function chatMarkdown(threadId: string): { name: string; text: string } | null {
  const t = useThreads.getState().threads[threadId]
  if (!t) return null
  const lines = [`# ${t.title}`, '', `_${new Date(t.createdAt).toLocaleString()}${t.workspace ? ` · ${t.workspace}` : ''}_`, '']
  for (const m of t.messages) {
    if (m.role === 'user') {
      lines.push('## You', '', m.text)
      for (const a of m.attachments ?? []) lines.push(`- ${a.image ? 'Image' : 'File'}: \`${a.path}\``)
    } else {
      const who = m.plan ? (PROVIDERS[m.plan.provider]?.name ?? 'Agent') : 'Agent'
      lines.push(`## ${who}`, '', m.text || (m.error ? `_${m.error}_` : '_No reply_'))
      if (m.changes?.length) lines.push('', `Changed: ${m.changes.map((c) => `\`${c.path}\``).join(', ')}`)
    }
    lines.push('')
  }
  return { name: `${t.title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80).trim() || 'chat'}.md`, text: lines.join('\n') }
}

const ThreadItem = memo(function ThreadItem({ thread, active, compact }: { thread: Row; active: boolean; compact?: boolean }) {
  const setActive = useThreads((s) => s.setActive)
  const rename = useThreads((s) => s.rename)
  const remove = useThreads((s) => s.remove)
  const move = useThreads((s) => s.move)
  const togglePin = useThreads((s) => s.togglePin)
  const recent = useApp((s) => s.settings?.recentWorkspaces ?? [])
  const toast = useApp((s) => s.toast)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(thread.title)
  const [menuOpen, setMenuOpen] = useState(false)
  const { running, waiting } = thread
  const folder = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p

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
        'group relative flex items-center gap-2 rounded-lg transition-colors',
        compact ? 'h-8 px-2.5 text-[13.5px]' : 'h-9 px-3 text-[14px]',
        active || menuOpen ? 'bg-sidebar-accent text-foreground' : 'text-sidebar-foreground/90 hover:bg-sidebar-accent/60 hover:text-foreground'
      )}
    >
      <span className="min-w-0 flex-1 truncate">{thread.title}</span>
      {waiting ? (
        <span className="size-2 shrink-0 rounded-full bg-warning" title="Waiting for your approval" />
      ) : (
        running && <Spinner className="size-3.5 text-muted-foreground" />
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
        <DropdownMenuContent align="start" className="w-52 rounded-xl" onClick={(e) => e.stopPropagation()}>
          <DropdownMenuItem onSelect={() => togglePin(thread.id)}>
            <Star /> {thread.pinned ? 'Unstar' : 'Star'}
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2">
              <Folder className="size-4 text-muted-foreground" /> Move to project
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56 rounded-xl">
              {recent.map((p) => (
                <DropdownMenuItem key={p} disabled={p === thread.workspace} onSelect={() => (move(thread.id, p), toast({ title: `Moved to ${folder(p)}` }))}>
                  <Folder /> <span className="truncate">{folder(p)}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuItem disabled={!thread.workspace} onSelect={() => (move(thread.id, null), toast({ title: 'Moved out of its project' }))}>
                <MessageSquare /> No project
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem
            onSelect={async () => {
              const md = chatMarkdown(thread.id)
              if (!md) return
              const saved = await window.worky.artifact.save(md.name, md.text)
              if (saved) toast({ title: 'Chat exported', description: saved, tone: 'success' })
            }}
          >
            <ArrowDownToLine /> Export as Markdown
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => remove(thread.id)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
})

/**
 * A normal update waiting for the person: ready to restart, waiting for tasks, or (with automatic
 * downloads off) available. Small updates install silently and never show here.
 */
function UpdateRow() {
  const u = useApp((s) => s.updateInfo)
  const silent = useApp((s) => s.settings?.silentUpdates !== false)
  const autoDownload = useApp((s) => s.settings?.autoUpdate !== false)
  const setDialog = useApp((s) => s.setUpdateDialog)
  if (u.kind === 'small' && silent && !u.waiting) return null
  const show = u.waiting || u.status === 'ready' || (u.status === 'available' && !autoDownload)
  if (!show) return null
  const label = u.waiting ? 'Restarting after tasks finish' : u.status === 'ready' ? `Worky ${u.version} is ready` : `Worky ${u.version} is available`
  return (
    <button
      onClick={() => setDialog('offer')}
      title={u.status === 'ready' ? `See what’s new and restart to update to Worky ${u.version}` : `See what’s new in Worky ${u.version}`}
      className="mb-1 flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-sidebar-accent"
    >
      <span className="flex size-6 items-center justify-center rounded-md bg-brand/12 text-brand [&_svg]:size-3.5">
        <ArrowDownToLine />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!u.waiting && <span className="font-medium text-brand">{u.status === 'ready' ? 'Restart' : 'View'}</span>}
    </button>
  )
}

/** Apps to show on the button before anything is connected. */
const SHOWCASE = ['notion', 'linear', 'atlassian']

/** "Connect apps", beside the profile: the apps agents can work in, with their logos. */
function ConnectorsButton() {
  const setOpen = useApp((s) => s.setConnectorsOpen)
  const { states, custom } = useConnectors()
  const connected = Object.keys(states).filter((id) => states[id]?.status === 'connected' || states[id]?.status === 'expired')
  const shown = (connected.length ? connected : SHOWCASE).slice(0, 3)
  const defs = shown.map((id) => appById(id, custom)).filter((d): d is NonNullable<typeof d> => Boolean(d))
  return (
    <button
      onClick={() => setOpen(true)}
      aria-label={connected.length ? `Connected apps, ${connected.length}` : 'Connect apps'}
      className="flex h-10 min-w-0 flex-1 items-center justify-center gap-2.5 rounded-full border border-sidebar-border bg-background px-4 text-[13.5px] font-medium shadow-[0_1px_2px_rgb(0_0_0/0.04)] transition-colors hover:bg-sidebar-accent"
    >
      <span className="truncate">{connected.length ? `${connected.length} app${connected.length === 1 ? '' : 's'} connected` : 'Connect apps'}</span>
      <span className="flex shrink-0 items-center gap-1" aria-hidden>
        {defs.map((d) => (
          <ConnectorLogo key={d.id} def={d} size={15} bare />
        ))}
      </span>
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
        <button
          aria-label={`${name}, ${connected} agent${connected === 1 ? '' : 's'} connected`}
          title={`${name} · ${connected} agent${connected === 1 ? '' : 's'} connected`}
          className="shrink-0 rounded-full p-0.5 transition-shadow outline-none hover:ring-2 hover:ring-sidebar-border focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:ring-2 data-[state=open]:ring-sidebar-border"
        >
          <UserAvatar name={name} className="size-9" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-64 rounded-xl">
        <DropdownMenuLabel className="flex items-center gap-3 py-2 font-normal">
          <UserAvatar name={name} />
          <div className="leading-tight">
            <div className="text-sm font-medium">{name}</div>
            <div className="text-xs text-muted-foreground">
              {connected} agent{connected === 1 ? '' : 's'} connected
            </div>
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

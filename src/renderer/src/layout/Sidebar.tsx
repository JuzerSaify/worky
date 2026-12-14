import { memo, useMemo, useState } from 'react'
import {
  ArrowDownToLine,
  Ellipsis,
  ExternalLink,
  Folder,
  FolderPlus,
  Keyboard,
  MessageSquare,
  Monitor,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Plug,
  Plus,
  Robot,
  Search,
  Settings,
  SquarePen,
  Sun,
  Trash2,
  Cpu,
  Palette
} from '@/components/icons'
import { PROVIDERS } from '@shared/providers'
import { PROVIDER_IDS, type ThemePref } from '@shared/types'
import { useApp } from '@/store/app'
import { activeRunFor, useThreads, waitingOnUser } from '@/store/threads'
import { botList, useBots, type Bot } from '@/store/bots'
import { Logo, UserAvatar } from '@/components/brand'
import { Mascot } from '@/features/mascot/Mascot'
import { useAgentMood } from '@/features/mascot/mood'
import { BotTile } from '@/features/bots/BotTile'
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
import { openBot, startNewTask } from '@/lib/run'

type Row = { id: string; title: string; running: boolean; waiting: boolean; workspace: string | null; day: string }

const folderName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p

/** The mascot mirrors every chat's agents at a glance; the plain mark if it's off. */
function SidebarMark({ size = 28 }: { size?: number }) {
  const on = useApp((s) => s.settings?.proactive?.mascot !== false)
  const mood = useAgentMood()
  if (!on) return <Logo size={size - 6} />
  return <Mascot size={size} mood={mood} className="no-drag" />
}

/**
 * The sidebar: a full column with bots and history, or a slim icon rail when folded.
 * Chats are disposable and grouped by day; bots are the persistent part, so they sit on top.
 */
export function Sidebar() {
  const open = useApp((s) => s.sidebarOpen)
  return open ? <FullSidebar /> : <Rail />
}

function useHistory(): [string, Row[]][] {
  // One string per list state: streaming tokens change a thread but not this, so the list stays put.
  const key = useThreads((s) =>
    Object.values(s.threads)
      .filter((t) => t.messages.length > 0 && !t.botId && !t.private)
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .map((t) => [t.id, t.title, dayBucket(t.updatedAt), activeRunFor(t) ? 1 : 0, waitingOnUser(t) ? 1 : 0, t.workspace ?? ''].join('\u0001'))
      .join('\u0002')
  )
  return useMemo(() => {
    const days = new Map<string, Row[]>()
    for (const line of key ? key.split('\u0002') : []) {
      const [id, title, day, running, waiting, workspace] = line.split('\u0001')
      days.set(day, [...(days.get(day) ?? []), { id, title, day, running: running === '1', waiting: waiting === '1', workspace: workspace || null }])
    }
    return [...days.entries()]
  }, [key])
}

function FullSidebar() {
  const history = useHistory()
  const activeId = useThreads((s) => s.activeId)
  const view = useApp((s) => s.view)
  const setView = useApp((s) => s.setView)
  const setSidebar = useApp((s) => s.setSidebar)
  const setPalette = useApp((s) => s.setPalette)
  const bots = botList(useBots((s) => s.bots))
  const activeBot = useThreads((s) => (s.activeId ? s.threads[s.activeId]?.botId : undefined))

  return (
    <aside className="sidebar-in flex w-[264px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
      <div className={cn('drag flex h-12 shrink-0 items-center gap-2 pr-2', isMac ? 'pl-[82px]' : 'pl-3.5')}>
        <SidebarMark />
        <span className="text-[16px] font-semibold tracking-[-0.02em]">Worky</span>
        <div className="flex-1" />
        <IconButton label="Collapse sidebar" kbd={hotkey('B')} onClick={() => setSidebar(false)}>
          <PanelLeftClose />
        </IconButton>
      </div>

      <nav className="space-y-px px-2 pt-1.5 pb-1">
        <NavRow icon={<SquarePen />} label="New chat" hint={hotkey('N')} onClick={startNewTask} />
        <NavRow icon={<Search />} label="Search" hint={hotkey('K')} onClick={() => setPalette(true)} />
        <NavRow icon={<Robot />} label="Bots" active={view === 'bots'} onClick={() => setView('bots')} />
        <ProjectsMenu>
          <NavRow icon={<Folder />} label="Projects" />
        </ProjectsMenu>
      </nav>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto px-2 pb-4">
        {bots.length > 0 && (
          <Section label="Your bots">
            {bots.map((b) => (
              <BotRow key={b.id} bot={b} active={view === 'chat' && activeBot === b.id} />
            ))}
          </Section>
        )}

        <Section label="History">
          {history.length === 0 && <p className="px-3 py-1.5 text-[13px] leading-relaxed text-muted-foreground">Your chats will show up here.</p>}
          {history.map(([label, list]) => (
            <div key={label} className="mt-3 first:mt-0">
              <div className="px-3 pt-0.5 pb-1 text-[11.5px] font-medium text-muted-foreground/75">{label}</div>
              {list.map((t) => (
                <ThreadItem key={t.id} thread={t} active={view === 'chat' && t.id === activeId} />
              ))}
            </div>
          ))}
        </Section>
      </div>

      <div className="p-2">
        <UpdateRow />
        <ProfileMenu full />
      </div>
    </aside>
  )
}

/** The folded sidebar: just the essentials, as icons. */
function Rail() {
  const setSidebar = useApp((s) => s.setSidebar)
  const setPalette = useApp((s) => s.setPalette)
  const view = useApp((s) => s.view)
  const setView = useApp((s) => s.setView)
  return (
    <aside className="flex w-[60px] shrink-0 flex-col items-center border-r border-sidebar-border bg-sidebar pb-2.5 text-sidebar-foreground">
      <div className={cn('drag flex w-full shrink-0 items-center justify-center', isMac ? 'h-[76px] items-end pb-1' : 'h-14')}>
        <button className="no-drag rounded-full" onClick={() => setSidebar(true)} aria-label="Expand sidebar">
          <SidebarMark size={30} />
        </button>
      </div>
      <div className="mt-1 flex flex-col items-center gap-1">
        <IconButton label="Expand sidebar" kbd={hotkey('B')} side="right" onClick={() => setSidebar(true)} big>
          <PanelLeftOpen />
        </IconButton>
        <IconButton label="New chat" kbd={hotkey('N')} side="right" onClick={startNewTask} big>
          <SquarePen />
        </IconButton>
        <IconButton label="Search" kbd={hotkey('K')} side="right" onClick={() => setPalette(true)} big>
          <Search />
        </IconButton>
        <IconButton label="Bots" side="right" onClick={() => setView('bots')} active={view === 'bots'} big>
          <Robot />
        </IconButton>
        <ProjectsMenu side="right">
          <IconButton label="Projects" side="right" big>
            <Folder />
          </IconButton>
        </ProjectsMenu>
      </div>
      <div className="flex-1" />
      <ProfileMenu />
    </aside>
  )
}

function IconButton({
  label,
  kbd,
  side = 'bottom',
  onClick,
  active,
  big,
  children,
  ...rest
}: { label: string; kbd?: string; side?: 'bottom' | 'right'; onClick?: () => void; active?: boolean; big?: boolean; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          {...rest}
          onClick={onClick}
          aria-label={label}
          className={cn(
            'no-drag flex items-center justify-center rounded-xl text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-foreground',
            big ? 'size-10 [&_svg]:size-[19px]' : 'size-8 [&_svg]:size-[18px]',
            active && 'bg-sidebar-accent text-foreground'
          )}
        >
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side={side}>
        {label}
        {kbd && <Kbd className="ml-1">{kbd}</Kbd>}
      </TooltipContent>
    </Tooltip>
  )
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="mt-4">
      <div className="px-3 pb-1 text-[12.5px] font-medium text-muted-foreground">{label}</div>
      {children}
    </div>
  )
}

function NavRow({ icon, label, hint, onClick, active, ...rest }: { icon: React.ReactNode; label: string; hint?: string; onClick?: () => void; active?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      {...rest}
      onClick={onClick}
      className={cn(
        'group flex h-9 w-full items-center gap-3 rounded-xl px-3 text-[14px] text-sidebar-foreground transition-colors hover:bg-sidebar-accent [&_svg]:size-[18px] [&_svg]:text-sidebar-foreground/75',
        active && 'bg-sidebar-accent text-foreground'
      )}
    >
      {icon}
      <span className="flex-1 text-left">{label}</span>
      {hint && <span className="text-[11.5px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">{hint}</span>}
    </button>
  )
}

/** Projects are folders: start a chat in one, open a new one, or edit its instructions. */
function ProjectsMenu({ children, side = 'bottom' }: { children: React.ReactElement; side?: 'bottom' | 'right' }) {
  const recent = useApp((s) => s.settings?.recentWorkspaces ?? [])
  const current = useApp((s) => s.settings?.workspace ?? null)
  const update = useApp((s) => s.update)
  const setProjectDialog = useApp((s) => s.setProjectDialog)
  const use = async (dir: string | null) => {
    await update({ workspace: dir })
    startNewTask()
  }
  const pick = async () => {
    const dir = await window.worky.dialog.pickFolder()
    if (dir) await use(dir)
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent side={side} align="start" className="w-64 rounded-xl">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Start a chat in a project</DropdownMenuLabel>
        {recent.slice(0, 8).map((p) => (
          <DropdownMenuItem key={p} onSelect={() => void use(p)} title={p}>
            <Folder /> <span className="min-w-0 flex-1 truncate">{folderName(p)}</span>
            {p === current && <span className="size-1.5 rounded-full bg-foreground/50" aria-label="Current" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem onSelect={() => void pick()}>
          <FolderPlus /> Open a folder…
        </DropdownMenuItem>
        {current && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem onSelect={() => setProjectDialog(current)}>
              <Pencil /> Instructions for {folderName(current)}…
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void use(null)}>
              <MessageSquare /> Chat outside any project
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function BotRow({ bot, active }: { bot: Bot; active: boolean }) {
  const running = useThreads((s) => Boolean(bot.threadId && activeRunFor(s.threads[bot.threadId])))
  const waiting = useThreads((s) => Boolean(bot.threadId && waitingOnUser(s.threads[bot.threadId])))
  return (
    <button
      onClick={() => openBot(bot)}
      className={cn(
        'flex h-9 w-full items-center gap-2.5 rounded-xl px-2 text-[14px] transition-colors',
        active ? 'bg-sidebar-accent text-foreground' : 'text-sidebar-foreground/90 hover:bg-sidebar-accent/70 hover:text-foreground'
      )}
    >
      <BotTile bot={bot} size={24} />
      <span className="min-w-0 flex-1 truncate text-left">{bot.name}</span>
      {waiting ? <span className="size-2 rounded-full bg-warning" title="Waiting for your approval" /> : running ? <Spinner className="size-3.5 text-muted-foreground" /> : bot.paused ? <span className="text-[11px] text-muted-foreground">Paused</span> : null}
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

const ThreadItem = memo(function ThreadItem({ thread, active }: { thread: Row; active: boolean }) {
  const setActive = useThreads((s) => s.setActive)
  const rename = useThreads((s) => s.rename)
  const remove = useThreads((s) => s.remove)
  const move = useThreads((s) => s.move)
  const recent = useApp((s) => s.settings?.recentWorkspaces ?? [])
  const setView = useApp((s) => s.setView)
  const toast = useApp((s) => s.toast)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(thread.title)
  const [menuOpen, setMenuOpen] = useState(false)
  const { running, waiting } = thread
  const open = () => {
    setActive(thread.id)
    setView('chat')
  }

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
        className="h-9 w-full rounded-xl border border-ring bg-background px-3 text-sm outline-none"
      />
    )
  }

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={open}
      onDoubleClick={() => setEditing(true)}
      onKeyDown={(e) => e.key === 'Enter' && open()}
      title={thread.workspace ? `${thread.title} · ${folderName(thread.workspace)}` : thread.title}
      className={cn(
        'group relative flex h-9 items-center gap-2 rounded-xl px-3 text-[14px] transition-colors',
        active || menuOpen ? 'bg-sidebar-accent text-foreground' : 'text-sidebar-foreground/85 hover:bg-sidebar-accent/70 hover:text-foreground'
      )}
    >
      <span className="min-w-0 flex-1 truncate">{thread.title}</span>
      {waiting ? <span className="size-2 shrink-0 rounded-full bg-warning" title="Waiting for your approval" /> : running && <Spinner className="size-3.5 text-muted-foreground" />}
      <DropdownMenu onOpenChange={setMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            onClick={(e) => e.stopPropagation()}
            className={cn('-mr-1.5 flex size-6 items-center justify-center rounded-md text-muted-foreground hover:text-foreground', menuOpen ? 'opacity-100' : 'opacity-0 group-hover:opacity-100')}
            aria-label="Chat options"
          >
            <Ellipsis className="size-4" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52 rounded-xl" onClick={(e) => e.stopPropagation()}>
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2">
              <Folder className="size-4 text-muted-foreground" /> Move to project
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56 rounded-xl">
              {recent.map((p) => (
                <DropdownMenuItem key={p} disabled={p === thread.workspace} onSelect={() => (move(thread.id, p), toast({ title: `Moved to ${folderName(p)}` }))}>
                  <Folder /> <span className="truncate">{folderName(p)}</span>
                </DropdownMenuItem>
              ))}
              {recent.length > 0 && <DropdownMenuSeparator />}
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
      className="mb-1 flex w-full items-center gap-2.5 rounded-xl px-2.5 py-2 text-left text-[13px] transition-colors hover:bg-sidebar-accent"
    >
      <span className="flex size-6 items-center justify-center rounded-md bg-brand/12 text-brand [&_svg]:size-3.5">
        <ArrowDownToLine />
      </span>
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {!u.waiting && <span className="font-medium text-brand">{u.status === 'ready' ? 'Restart' : 'View'}</span>}
    </button>
  )
}

function ProfileMenu({ full }: { full?: boolean }) {
  const settings = useApp((s) => s.settings)!
  const providers = useApp((s) => s.providers)
  const update = useApp((s) => s.update)
  const openSettings = useApp((s) => s.openSettings)
  const setConnectors = useApp((s) => s.setConnectorsOpen)
  const name = settings.userName || 'You'
  const connected = PROVIDER_IDS.filter((id) => providers[id]?.installed && settings.providers[id].enabled).length
  const agents = `${connected} agent${connected === 1 ? '' : 's'} connected`

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        {full ? (
          <button
            aria-label={`${name}, ${agents}`}
            className="flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left transition-colors outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-sidebar-accent"
          >
            <UserAvatar name={name} className="size-8" />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[13.5px] font-medium">{name}</span>
              <span className="block truncate text-[12px] text-muted-foreground">{agents}</span>
            </span>
            <Settings className="mr-1 size-4 text-muted-foreground" />
          </button>
        ) : (
          <button aria-label={`${name}, ${agents}`} className="rounded-full p-0.5 outline-none hover:ring-2 hover:ring-sidebar-border focus-visible:ring-2 focus-visible:ring-ring/50">
            <UserAvatar name={name} className="size-9" />
          </button>
        )}
      </DropdownMenuTrigger>
      <DropdownMenuContent side={full ? 'top' : 'right'} align={full ? 'start' : 'end'} className="w-64 rounded-xl">
        <DropdownMenuLabel className="flex items-center gap-3 py-2 font-normal">
          <UserAvatar name={name} />
          <div className="leading-tight">
            <div className="text-sm font-medium">{name}</div>
            <div className="text-xs text-muted-foreground">{agents}</div>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => openSettings('general')}>
          <Settings /> Settings
          <DropdownMenuShortcut>{hotkey(',')}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => openSettings('agents')}>
          <Cpu /> Agents & subscriptions
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setConnectors(true)}>
          <Plug /> Connected apps
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => useApp.getState().setBotDialog({})}>
          <Plus /> New bot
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

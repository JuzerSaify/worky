import { forwardRef, memo, useMemo, useState } from 'react'
import {
  ArrowDownToLine,
  Ellipsis,
  ExternalLink,
  Folder,
  FolderPlus,
  Ghost,
  Keyboard,
  MessageSquare,
  Monitor,
  Moon,
  PanelLeftOpen,
  Pause,
  Pencil,
  Pin,
  PinOff,
  Play,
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
import { PROVIDER_IDS, type ProviderId, type ThemePref } from '@shared/types'
import { useComputer } from '@/store/computer'
import { useApp } from '@/store/app'
import { activeRunFor, agentOf, lastPlanOf, useThreads, waitingOnUser, type Thread } from '@/store/threads'
import { botList, scheduleLabel, useBots, type Bot } from '@/store/bots'
import { exportChat, makeBotFromChat } from '@/lib/chat'
import { Logo, UserAvatar } from '@/components/brand'
import { ChatAvatar } from '@/components/chat-avatar'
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
import { cn, isMac, hotkey } from '@/lib/utils'
import { openBot, startNewTask } from '@/lib/run'

const folderName = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p

/** One line about where a conversation stands, for the list. Stable while a reply streams. */
function previewOf(t: Thread | undefined): string {
  const m = t?.messages.at(-1)
  if (!m) return ''
  if (m.role === 'assistant' && m.status === 'running') return 'Working…'
  if (m.role === 'assistant' && (m.error || m.status === 'error') && !m.text) return 'Failed'
  if (m.role === 'assistant' && m.status === 'canceled' && !m.text) return 'Stopped'
  const text = m.text
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<(?:https?|file):[^>\s]+>/g, 'a link')
    .replace(/\b(?:file:\/\/\/?|https?:\/\/)\S+/g, 'a link')
    .replace(/[#>*_`~|[\]]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  return (m.role === 'user' ? 'You: ' : '') + text.slice(0, 120)
}

type Row =
  | { kind: 'chat'; id: string; title: string; preview: string; at: number; running: boolean; waiting: boolean; workspace: string | null; agent: ProviderId | null; model: string; label: string }
  | { kind: 'bot'; bot: Bot; at: number }

/**
 * The mascot mirrors every chat's agents at a glance; the plain mark if it's off.
 */
function SidebarMark({ size = 28, still }: { size?: number; still?: boolean }) {
  const on = useApp((s) => s.settings?.proactive?.mascot !== false)
  const mood = useAgentMood()
  if (!on) return <Logo size={size - 6} />
  return <Mascot size={size} mood={mood} still={still} className="no-drag" />
}

/**
 * The sidebar, like a messenger's: pinned bots as big tiles on top, then every bot and chat in one
 * list, newest first, each with a line of where it stands. Folded, it becomes an icon rail.
 */
export function Sidebar() {
  const open = useApp((s) => s.sidebarOpen)
  return open ? <FullSidebar /> : <Rail />
}

/** Unpinned bots and chats, newest activity first. One string per list state keeps it calm while replies stream. */
function useRows(): Row[] {
  const bots = useBots((s) => s.bots)
  const key = useThreads((s) =>
    Object.values(s.threads)
      .filter((t) => t.messages.length > 0 && !t.botId && !t.private)
      .map((t) => [t.id, t.title, t.messages.at(-1)?.createdAt ?? t.createdAt, activeRunFor(t) ? 1 : 0, waitingOnUser(t) ? 1 : 0, t.workspace ?? '', previewOf(t), agentOf(t) ?? '', lastPlanOf(t)?.model ?? '', lastPlanOf(t)?.modelLabel ?? ''].join('\u0001'))
      .join('\u0002')
  )
  const botAt = useThreads((s) =>
    Object.values(bots)
      .map((b) => (b.threadId ? (s.threads[b.threadId]?.messages.at(-1)?.createdAt ?? b.createdAt) : (b.lastRun ?? b.createdAt)))
      .join(',')
  )
  return useMemo(() => {
    const at = botAt.split(',').map(Number)
    const rows: Row[] = Object.values(bots)
      .map((b, i) => ({ b, at: at[i] ?? b.createdAt }))
      .filter(({ b }) => !b.pinned)
      .map(({ b, at }) => ({ kind: 'bot' as const, bot: b, at }))
    for (const line of key ? key.split('\u0002') : []) {
      const [id, title, at, running, waiting, workspace, preview, agent, model, label] = line.split('\u0001')
      rows.push({
        kind: 'chat',
        id,
        title,
        preview,
        at: Number(at),
        running: running === '1',
        waiting: waiting === '1',
        workspace: workspace || null,
        agent: (agent || null) as ProviderId | null,
        model,
        label
      })
    }
    return rows.sort((a, b) => b.at - a.at)
  }, [key, botAt, bots])
}

function FullSidebar() {
  const rows = useRows()
  const activeId = useThreads((s) => s.activeId)
  const view = useApp((s) => s.view)
  const pinned = botList(useBots((s) => s.bots)).filter((b) => b.pinned)
  const activeBot = useThreads((s) => (s.activeId ? s.threads[s.activeId]?.botId : undefined))
  const home = view === 'chat' && !activeId
  const setPalette = useApp((s) => s.setPalette)
  const computerLive = useComputer((s) => s.state.active)

  return (
    <aside className="sidebar-in flex w-[300px] shrink-0 flex-col border-r border-sidebar-border bg-sidebar text-sidebar-foreground">
      <div className={cn('drag flex h-14 shrink-0 items-center gap-2 pr-3', isMac ? 'pl-[84px]' : 'pl-4')}>
        {!isMac && (
          <span className="flex items-center gap-2 pl-0.5">
            <Logo size={22} />
            <span className="text-[16.5px] font-semibold tracking-[-0.02em]">Worky</span>
          </span>
        )}
        <div className="flex-1" />
        <RoundButton label="Search" kbd={hotkey('K')} onClick={() => setPalette(true)}>
          <Search />
        </RoundButton>
        <NewMenu>
          <RoundButton label="New">
            <Plus />
          </RoundButton>
        </NewMenu>
      </div>

      <div className="grid shrink-0 grid-cols-3 gap-1 px-3 pt-1 pb-2">
        <PinTile label="Worky" active={home} onClick={startNewTask}>
          <WorkyFace />
        </PinTile>
        {pinned.map((b) => (
          <PinnedBot key={b.id} bot={b} active={view === 'chat' && activeBot === b.id} />
        ))}
      </div>

      <nav className="shrink-0 space-y-px px-3 pb-2" aria-label="Places">
        <NavRow icon={<Robot />} label="Bots" active={view === 'bots'} onClick={() => useApp.getState().setView('bots')} />
        <NavRow icon={<Monitor />} label="Screen" hint={computerLive ? 'Live' : undefined} onClick={() => useApp.getState().setPanel(true, 'screen')} />
        <NavRow icon={<Plug />} label="Connected apps" onClick={() => useApp.getState().setConnectorsOpen(true)} />
      </nav>

      <div className="scroll-thin min-h-0 flex-1 space-y-0.5 overflow-y-auto px-3 pb-4">
        {rows.length > 0 && <h2 className="px-2.5 pt-2 pb-1 text-[11px] font-semibold tracking-[0.06em] text-muted-foreground uppercase">Recent</h2>}
        {rows.length === 0 && (
          <div className="mx-1 mt-2 rounded-2xl border border-dashed px-4 py-5 text-center">
            <p className="text-[13px] font-medium">No chats yet</p>
            <p className="mt-1 text-[12.5px] leading-relaxed text-muted-foreground">Your chats and bots show up here. Start with a task on the right.</p>
          </div>
        )}
        {rows.map((r) =>
          r.kind === 'bot' ? <BotRow key={r.bot.id} bot={r.bot} active={view === 'chat' && activeBot === r.bot.id} /> : <ChatRow key={r.id} row={r} active={view === 'chat' && r.id === activeId} />
        )}
      </div>

      <div className="p-3 pt-1">
        <UpdateRow />
        <ProfileMenu full />
      </div>
    </aside>
  )
}

/** The folded sidebar: search, new, and the pinned bots as small faces. */
function Rail() {
  const setSidebar = useApp((s) => s.setSidebar)
  const setPalette = useApp((s) => s.setPalette)
  const view = useApp((s) => s.view)
  const activeId = useThreads((s) => s.activeId)
  const activeBot = useThreads((s) => (s.activeId ? s.threads[s.activeId]?.botId : undefined))
  const pinned = botList(useBots((s) => s.bots)).filter((b) => b.pinned)
  return (
    <aside className="flex w-[64px] shrink-0 flex-col items-center border-r border-sidebar-border bg-sidebar pb-3 text-sidebar-foreground">
      <div className={cn('drag flex w-full shrink-0 items-center justify-center', isMac ? 'h-[76px] items-end pb-1' : 'h-14')}>
        <IconButton label="Show sidebar" kbd={hotkey('B')} side="right" onClick={() => setSidebar(true)}>
          <PanelLeftOpen />
        </IconButton>
      </div>
      <div className="mt-1 flex flex-col items-center gap-2">
        <RoundButton label="Search" kbd={hotkey('K')} side="right" onClick={() => setPalette(true)}>
          <Search />
        </RoundButton>
        <NewMenu side="right">
          <RoundButton label="New" side="right">
            <Plus />
          </RoundButton>
        </NewMenu>
        <div className="my-1 h-px w-8 bg-sidebar-border" />
        <RailFace label="Worky" active={view === 'chat' && !activeId} onClick={startNewTask}>
          <SidebarMark size={34} still />
        </RailFace>
        {pinned.map((b) => (
          <RailFace key={b.id} label={b.name} active={view === 'chat' && activeBot === b.id} onClick={() => openBot(b)}>
            <BotTile bot={b} size={34} tile={false} />
          </RailFace>
        ))}
      </div>
      <div className="flex-1" />
      <ProfileMenu />
    </aside>
  )
}

function RailFace({ label, active, onClick, children }: { label: string; active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button onClick={onClick} aria-label={label} className={cn('flex size-11 items-center justify-center rounded-2xl transition-colors hover:bg-sidebar-accent', active && 'bg-sidebar-accent')}>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="right">{label}</TooltipContent>
    </Tooltip>
  )
}

function IconButton({
  label,
  kbd,
  side = 'bottom',
  onClick,
  children,
  ...rest
}: { label: string; kbd?: string; side?: 'bottom' | 'right'; onClick?: () => void; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          {...rest}
          onClick={onClick}
          aria-label={label}
          className="no-drag flex size-9 items-center justify-center rounded-xl text-sidebar-foreground/75 transition-colors hover:bg-sidebar-accent hover:text-foreground [&_svg]:size-[19px]"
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

/** The round outline buttons at the top: Search and New. */
const RoundButton = forwardRef<HTMLButtonElement, { label: string; kbd?: string; side?: 'bottom' | 'right'; children: React.ReactNode } & React.ButtonHTMLAttributes<HTMLButtonElement>>(
  function RoundButton({ label, kbd, side = 'bottom', children, ...rest }, ref) {
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            ref={ref}
            {...rest}
            aria-label={label}
            className="no-drag flex size-10 items-center justify-center rounded-full border border-sidebar-border bg-background text-foreground/80 shadow-xs transition-colors hover:bg-sidebar-accent hover:text-foreground data-[state=open]:bg-sidebar-accent [&_svg]:size-[19px]"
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
)

/** New: a chat (anywhere or in a project), a private chat, or a bot. */
function NewMenu({ children, side = 'bottom' }: { children: React.ReactElement; side?: 'bottom' | 'right' }) {
  const recent = useApp((s) => s.settings?.recentWorkspaces ?? [])
  const update = useApp((s) => s.update)
  const setView = useApp((s) => s.setView)
  const inProject = async (dir: string | null) => {
    await update({ workspace: dir })
    startNewTask()
  }
  const pick = async () => {
    const dir = await window.worky.dialog.pickFolder()
    if (dir) await inProject(dir)
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{children}</DropdownMenuTrigger>
      <DropdownMenuContent side={side} align={side === 'right' ? 'start' : 'end'} className="w-60 rounded-xl">
        <DropdownMenuItem onSelect={startNewTask}>
          <SquarePen /> New chat
          <DropdownMenuShortcut>{hotkey('N')}</DropdownMenuShortcut>
        </DropdownMenuItem>
        <DropdownMenuItem
          onSelect={() => {
            startNewTask()
            useApp.getState().setPrivateMode(true)
          }}
        >
          <Ghost /> New private chat
        </DropdownMenuItem>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger className="gap-2">
            <Folder className="size-4 text-muted-foreground" /> New chat in a project
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="w-60 rounded-xl">
            {recent.slice(0, 8).map((p) => (
              <DropdownMenuItem key={p} onSelect={() => void inProject(p)} title={p}>
                <Folder /> <span className="truncate">{folderName(p)}</span>
              </DropdownMenuItem>
            ))}
            {recent.length > 0 && <DropdownMenuSeparator />}
            <DropdownMenuItem onSelect={() => void pick()}>
              <FolderPlus /> Open a folder…
            </DropdownMenuItem>
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => useApp.getState().setBotDialog({})}>
          <Plus /> New bot
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setView('bots')}>
          <Robot /> All bots and templates
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** A big face in the pinned row, with its name under it. */
function PinTile({ label, active, unread, onClick, children }: { label: string; active: boolean; unread?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      aria-label={unread ? `${label}, new reply` : label}
      aria-current={active ? 'page' : undefined}
      className={cn('relative flex min-w-0 flex-col items-center gap-1 rounded-2xl px-1 pt-2.5 pb-2 transition-colors', active ? 'bg-sidebar-accent' : 'hover:bg-sidebar-accent/60')}
    >
      <span className="flex size-[60px] items-center justify-center">{children}</span>
      <span className="w-full truncate text-center text-[12.5px] text-foreground/85">{label}</span>
      {unread && <span className="absolute top-2.5 right-3 size-2 rounded-full bg-ping" />}
    </button>
  )
}

/** Worky itself: the general chat, and where a new one starts. */
function WorkyFace() {
  const on = useApp((s) => s.settings?.proactive?.mascot !== false)
  const mood = useAgentMood()
  if (!on) return <Logo size={40} />
  return <Mascot size={58} mood={mood} />
}

/** A pinned bot: click to open its chat, right-click for its options. */
function PinnedBot({ bot, active }: { bot: Bot; active: boolean }) {
  const mood = useAgentMood(bot.threadId ?? '__none__')
  const unread = useUnread(bot, active)
  const edit = useBots((s) => s.edit)
  const [menu, setMenu] = useState(false)
  return (
    <div className="relative" onContextMenu={(e) => (e.preventDefault(), setMenu(true))}>
      <PinTile label={bot.name} active={active || menu} unread={unread} onClick={() => openBot(bot)}>
        <BotTile bot={bot} size={58} tile={false} live mood={mood} />
      </PinTile>
      <DropdownMenu open={menu} onOpenChange={setMenu}>
        <DropdownMenuTrigger asChild>
          <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-52 rounded-xl">
          <DropdownMenuItem onSelect={() => useApp.getState().setBotDialog({ id: bot.id })}>
            <Pencil /> Edit bot
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => edit(bot.id, { pinned: false })}>
            <PinOff /> Unpin
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  )
}

/** A bot has news when its chat changed after you last looked. */
function useUnread(bot: Bot, active: boolean): boolean {
  return useThreads((s) => {
    const t = bot.threadId ? s.threads[bot.threadId] : undefined
    const last = t?.messages.at(-1)
    return Boolean(!active && last && last.role === 'assistant' && last.status !== 'running' && (last.createdAt ?? 0) > (bot.seenAt ?? 0))
  })
}

function BotRow({ bot, active }: { bot: Bot; active: boolean }) {
  const running = useThreads((s) => Boolean(bot.threadId && activeRunFor(s.threads[bot.threadId])))
  const waiting = useThreads((s) => Boolean(bot.threadId && waitingOnUser(s.threads[bot.threadId])))
  const preview = useThreads((s) => previewOf(bot.threadId ? s.threads[bot.threadId] : undefined))
  const unread = useUnread(bot, active)
  const edit = useBots((s) => s.edit)
  const remove = useBots((s) => s.remove)
  const [menuOpen, setMenuOpen] = useState(false)
  return (
    <ListRow
      active={active || menuOpen}
      onOpen={() => openBot(bot)}
      face={<BotTile bot={bot} size={38} tile={false} mood={waiting ? 'waiting' : running ? 'working' : 'idle'} />}
      title={bot.name}
      preview={bot.paused ? 'Paused' : preview || bot.about || scheduleLabel(bot)}
      unread={unread}
      waiting={waiting}
      menu={
        <RowMenu onOpenChange={setMenuOpen}>
          <DropdownMenuItem onSelect={() => useApp.getState().setBotDialog({ id: bot.id })}>
            <Pencil /> Edit bot
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => edit(bot.id, { pinned: true })}>
            <Pin /> Pin to the top
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => edit(bot.id, { paused: !bot.paused })}>
            {bot.paused ? <Play /> : <Pause />} {bot.paused ? 'Resume schedule' : 'Pause schedule'}
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => remove(bot.id)}>
            <Trash2 /> Delete bot
          </DropdownMenuItem>
        </RowMenu>
      }
    />
  )
}

/** One conversation in the list: face, name in bold, and a line of where it stands. */
function ListRow({
  active,
  onOpen,
  onRename,
  face,
  title,
  preview,
  unread,
  waiting,
  running,
  menu,
  hint
}: {
  active: boolean
  onOpen: () => void
  onRename?: () => void
  face: React.ReactNode
  title: string
  preview: string
  unread?: boolean
  waiting?: boolean
  running?: boolean
  menu: React.ReactNode
  hint?: string
}) {
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onDoubleClick={onRename}
      onKeyDown={(e) => e.key === 'Enter' && onOpen()}
      title={hint ?? title}
      aria-current={active ? 'page' : undefined}
      className={cn('group relative flex items-center gap-3 rounded-2xl px-2.5 py-2 transition-colors', active ? 'bg-sidebar-accent' : 'hover:bg-sidebar-accent/60')}
    >
      <span className="flex size-10 shrink-0 items-center justify-center">{face}</span>
      <span className="min-w-0 flex-1 leading-tight">
        <span className={cn('block truncate text-[14.5px] font-semibold', !unread && 'text-foreground/90')}>{title}</span>
        <span className={cn('mt-0.5 block truncate text-[13px]', unread ? 'text-foreground/80' : 'text-muted-foreground')}>{preview}</span>
      </span>
      <span className="flex shrink-0 items-center group-hover:hidden has-[*]:ml-1">
        {waiting ? <span className="size-2 rounded-full bg-warning" title="Waiting for your OK" /> : running ? <Spinner className="size-3.5 text-muted-foreground" /> : unread ? <span className="size-2 rounded-full bg-ping" title="New reply" /> : null}
      </span>
      {menu}
    </div>
  )
}

function RowMenu({ onOpenChange, children }: { onOpenChange: (open: boolean) => void; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <DropdownMenu
      onOpenChange={(v) => {
        setOpen(v)
        onOpenChange(v)
      }}
    >
      <DropdownMenuTrigger asChild>
        <button
          onClick={(e) => e.stopPropagation()}
          className={cn('-mr-1 flex size-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-background hover:text-foreground', open ? 'flex' : 'hidden group-hover:flex')}
          aria-label="Options"
        >
          <Ellipsis className="size-4" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-52 rounded-xl" onClick={(e) => e.stopPropagation()}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const ChatRow = memo(function ChatRow({ row, active }: { row: Extract<Row, { kind: 'chat' }>; active: boolean }) {
  const setActive = useThreads((s) => s.setActive)
  const rename = useThreads((s) => s.rename)
  const remove = useThreads((s) => s.remove)
  const move = useThreads((s) => s.move)
  const recent = useApp((s) => s.settings?.recentWorkspaces ?? [])
  const setView = useApp((s) => s.setView)
  const toast = useApp((s) => s.toast)
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(row.title)
  const [menuOpen, setMenuOpen] = useState(false)
  const open = () => {
    setActive(row.id)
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
          rename(row.id, draft)
          setEditing(false)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          if (e.key === 'Escape') {
            setDraft(row.title)
            setEditing(false)
          }
        }}
        className="my-1 h-11 w-full rounded-2xl border border-ring bg-background px-3 text-[14px] outline-none"
      />
    )
  }

  return (
    <ListRow
      active={active || menuOpen}
      onOpen={open}
      onRename={() => setEditing(true)}
      face={<ChatAvatar agent={row.agent} model={row.model} label={row.label} size={38} />}
      title={row.title}
      preview={row.preview}
      waiting={row.waiting}
      running={row.running}
      hint={row.workspace ? `${row.title} · ${folderName(row.workspace)}` : row.title}
      menu={
        <RowMenu onOpenChange={setMenuOpen}>
          <DropdownMenuItem onSelect={() => setEditing(true)}>
            <Pencil /> Rename
          </DropdownMenuItem>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2">
              <Folder className="size-4 text-muted-foreground" /> Move to project
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="w-56 rounded-xl">
              {recent.map((p) => (
                <DropdownMenuItem key={p} disabled={p === row.workspace} onSelect={() => (move(row.id, p), toast({ title: `Moved to ${folderName(p)}` }))}>
                  <Folder /> <span className="truncate">{folderName(p)}</span>
                </DropdownMenuItem>
              ))}
              {recent.length > 0 && <DropdownMenuSeparator />}
              <DropdownMenuItem disabled={!row.workspace} onSelect={() => (move(row.id, null), toast({ title: 'Moved out of its project' }))}>
                <MessageSquare /> No project
              </DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
          <DropdownMenuItem onSelect={() => makeBotFromChat(row.id)}>
            <Robot /> Make it a bot
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={() => void exportChat(row.id)}>
            <ArrowDownToLine /> Export as Markdown
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onSelect={() => remove(row.id)}>
            <Trash2 /> Delete
          </DropdownMenuItem>
        </RowMenu>
      }
    />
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

/** A place in the app: Bots, the Screen, connected apps. */
function NavRow({ icon, label, hint, active, onClick }: { icon: React.ReactNode; label: string; hint?: string; active?: boolean; onClick: () => void }) {
  return (
    <button
      onClick={onClick}
      className={cn(
        'flex h-9 w-full items-center gap-3 rounded-xl px-2.5 text-left text-[13.5px] text-sidebar-foreground/85 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground [&_svg]:size-[17px] [&_svg]:text-muted-foreground',
        active && 'bg-sidebar-accent font-medium text-sidebar-foreground'
      )}
    >
      {icon}
      <span className="flex-1 truncate">{label}</span>
      {hint && (
        <span className="flex items-center gap-1.5 text-[11.5px] font-medium text-ping">
          <span className="size-1.5 animate-pulse rounded-full bg-ping" />
          {hint}
        </span>
      )}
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
            className="flex w-full items-center gap-3 rounded-2xl px-2 py-1.5 text-left transition-colors outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-ring/50 data-[state=open]:bg-sidebar-accent"
          >
            <UserAvatar name={name} className="size-8" />
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block truncate text-[14px] font-medium">{name}</span>
              <span className="block truncate text-[12px] text-muted-foreground">{agents}</span>
            </span>
            <Settings className="size-4 text-muted-foreground" />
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

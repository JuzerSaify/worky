import { useRef, useState, type ReactNode } from 'react'
import { FolderTree, Globe, Layers, ListTodo, Monitor, Plus, X } from '@/components/icons'
import { useApp, type PanelTab } from '@/store/app'
import { activeRunFor, useThreads } from '@/store/threads'
import { useComputer } from '@/store/computer'
import { Spinner } from '@/components/form'
import { useBots } from '@/store/bots'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { cn, isMac } from '@/lib/utils'
import { MIN_PANEL, panelLayout, useWindowWidth } from '@/lib/layout'
import { AgentBrowser } from './AgentBrowser'
import { FilesTab } from './FilesTab'
import { ArtifactsTab } from '../artifacts/ArtifactsTab'
import { AboutTab } from './AboutTab'
import { ScreenTab } from './ScreenTab'

const META: Record<PanelTab, { icon: ReactNode; label: string; hint: string }> = {
  agent: { icon: <ListTodo />, label: 'Overview', hint: 'The task now: plan, live steps, changes and usage' },
  browser: { icon: <Globe />, label: 'Browser', hint: 'The browser Worky drives while you watch' },
  screen: { icon: <Monitor />, label: 'Screen', hint: 'Your computer: live view and what Worky did on it' },
  files: { icon: <FolderTree />, label: 'Files', hint: 'This project’s files and what Worky changed' },
  artifacts: { icon: <Layers />, label: 'Artifacts', hint: 'Pages, apps, diagrams and docs Worky made' }
}

const base = (p: string) => p.split(/[\\/]/).pop() || p

/** A tab's live title: the page, the file, the artifact it shows. */
function useTabTitle(tab: PanelTab): string {
  const page = useApp((s) => s.browserPage)
  const preview = useApp((s) => s.preview?.path)
  const diff = useApp((s) => s.diff?.path)
  const sel = useApp((s) => s.artifactSel)
  const botId = useThreads((s) => (s.activeId ? s.threads[s.activeId]?.botId : undefined))
  const botName = useBots((s) => (botId ? s.bots[botId]?.name : undefined))
  const artifactTitle = useThreads((s) => {
    const t = s.activeId ? s.threads[s.activeId] : undefined
    if (!t?.artifacts) return undefined
    const list = Object.values(t.artifacts)
    const chosen = sel && sel.threadId === t.id ? t.artifacts[sel.id] : list.sort((a, b) => b.updatedAt - a.updatedAt)[0]
    return chosen?.title
  })
  if (tab === 'agent') return botName ?? 'Overview'
  if (tab === 'browser') {
    if (!page || page.url === 'about:blank' || !page.url) return 'New tab'
    try {
      return page.title?.trim() || new URL(page.url).host
    } catch {
      return page.title || 'Browser'
    }
  }
  if (tab === 'screen') return 'Screen'
  if (tab === 'files') return diff ? base(diff) : preview ? base(preview) : 'Files'
  return artifactTitle ?? 'Artifacts'
}

/** A small live sign on a tab: working, live, or how many things are in it. */
function useBadge(tab: PanelTab): ReactNode {
  const running = useThreads((s) => Boolean(s.activeId && activeRunFor(s.threads[s.activeId])))
  const live = useComputer((s) => s.state.active)
  const changed = useThreads((s) => {
    const t = s.activeId ? s.threads[s.activeId] : undefined
    if (!t) return 0
    const set = new Set<string>()
    for (const m of t.messages) for (const c of m.changes ?? []) set.add(c.path)
    return set.size
  })
  const made = useThreads((s) => Object.keys((s.activeId && s.threads[s.activeId]?.artifacts) || {}).length)
  if (tab === 'agent' && running) return <Spinner className="size-3 text-ping" />
  if (tab === 'screen' && live) return <span className="size-1.5 animate-pulse rounded-full bg-ping" />
  const n = tab === 'files' ? changed : tab === 'artifacts' ? made : 0
  return n ? <span className="rounded-full bg-muted px-1.5 text-[10.5px] leading-4 font-medium text-muted-foreground tabular-nums">{n}</span> : null
}

function Tab({ tab, active }: { tab: PanelTab; active: boolean }) {
  const setPanel = useApp((s) => s.setPanel)
  const closeTab = useApp((s) => s.closeTab)
  const title = useTabTitle(tab)
  const badge = useBadge(tab)
  return (
    <div
      role="tab"
      aria-selected={active}
      tabIndex={0}
      onClick={() => setPanel(true, tab)}
      onKeyDown={(e) => e.key === 'Enter' && setPanel(true, tab)}
      onMouseDown={(e) => e.button === 1 && (e.preventDefault(), closeTab(tab))}
      title={title}
      className={cn(
        'no-drag group relative flex h-8 min-w-0 shrink-0 cursor-default items-center gap-1.5 rounded-full text-[13px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40 [&>svg]:size-[15px] [&>svg]:shrink-0',
        active ? 'max-w-[200px] shrink bg-foreground/[0.07] pr-1 pl-3 font-medium text-foreground dark:bg-white/[0.09]' : 'w-8 justify-center text-muted-foreground hover:bg-accent/70 hover:text-foreground'
      )}
    >
      {META[tab].icon}
      {active && <span className="min-w-0 truncate">{title}</span>}
      {badge && <span className={cn('flex shrink-0 items-center', !active && 'absolute -top-0.5 -right-0.5 [&>span]:px-1 [&>span]:text-[9.5px] [&>span]:leading-3.5')}>{badge}</span>}
      <button
        onClick={(e) => {
          e.stopPropagation()
          closeTab(tab)
        }}
        className={cn('flex size-5 shrink-0 items-center justify-center rounded-full opacity-60 hover:bg-foreground/10 hover:opacity-100', !active && 'hidden')}
        aria-label={`Close ${title}`}
      >
        <X className="size-3.5" />
      </button>
    </div>
  )
}

function OpenMenu({ trigger }: { trigger: ReactNode }) {
  const setPanel = useApp((s) => s.setPanel)
  const open = useApp((s) => s.panelTabs)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64 rounded-xl p-1.5">
        {(Object.keys(META) as PanelTab[]).filter((t) => !open.includes(t)).map((t) => (
          <DropdownMenuItem key={t} className="gap-3 rounded-lg py-2" onSelect={() => setPanel(true, t)}>
            <span className="text-muted-foreground [&_svg]:size-4">{META[t].icon}</span>
            <span className="min-w-0 flex-1">
              <span className="block text-[13.5px] font-medium">{META[t].label}</span>
              <span className="block truncate text-xs text-muted-foreground">{META[t].hint}</span>
            </span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Every tab closed: what the workspace can show, one click each. */
function Empty() {
  const setPanel = useApp((s) => s.setPanel)
  return (
    <div className="flex h-full flex-col items-center justify-center px-6 text-center">
      <h3 className="text-[15px] font-medium">Open a tab</h3>
      <p className="mt-1 max-w-[300px] text-[13px] text-muted-foreground">Worky opens these as it works. You can open and close them too.</p>
      <div className="mt-5 grid w-full max-w-[360px] grid-cols-2 gap-2">
        {(Object.keys(META) as PanelTab[]).map((t) => (
          <button
            key={t}
            onClick={() => setPanel(true, t)}
            className="flex flex-col items-start gap-2 rounded-2xl border bg-card p-3.5 text-left transition-colors hover:bg-accent/60 [&_svg]:size-[18px] [&_svg]:text-muted-foreground"
          >
            {META[t].icon}
            <span className="min-w-0">
              <span className="block text-[13.5px] font-medium">{META[t].label}</span>
              <span className="mt-0.5 line-clamp-2 block text-[12px] leading-snug text-muted-foreground">{META[t].hint}</span>
            </span>
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * The agent workspace, as tabs: only what you or an agent opened, each with a close button, and +
 * to open more. The browser stays mounted even with its tab closed, so pages and sign-ins survive.
 */
export function AgentPanel() {
  const open = useApp((s) => s.panelOpen)
  const tabs = useApp((s) => s.panelTabs)
  const tab = useApp((s) => s.panelTab)
  const wanted = useApp((s) => s.panelWidth)
  const sidebarOpen = useApp((s) => s.sidebarOpen)
  const sidebarWidth = useApp((s) => s.sidebarWidth)
  const windowWidth = useWindowWidth()
  const { width, overlay } = panelLayout(windowWidth, sidebarOpen ? sidebarWidth : 0, wanted)
  const setPanel = useApp((s) => s.setPanel)
  const setWidth = useApp((s) => s.setPanelWidth)
  const [dragging, setDragging] = useState(false)
  const start = useRef({ x: 0, w: 0 })
  const current = tabs.includes(tab) ? tab : undefined

  return (
    <aside
      className={cn(
        'flex shrink-0 flex-col overflow-hidden bg-background',
        overlay ? 'absolute inset-y-0 right-0 z-40' : 'relative',
        open && 'border-l bg-sidebar/40',
        open && overlay && 'shadow-2xl',
        !dragging && 'transition-[width] duration-300 ease-[cubic-bezier(0.32,0.72,0,1)]'
      )}
      style={{ width: open ? width : 0 }}
      aria-hidden={!open}
    >
      <div
        onPointerDown={(e) => {
          start.current = { x: e.clientX, w: width }
          setDragging(true)
          ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
        }}
        onPointerMove={(e) => {
          if (!dragging) return
          const max = Math.max(440, window.innerWidth * 0.62)
          setWidth(Math.min(max, Math.max(MIN_PANEL, start.current.w + (start.current.x - e.clientX))))
        }}
        onPointerUp={() => setDragging(false)}
        className={cn('absolute inset-y-0 left-0 z-40 w-1 cursor-col-resize transition-colors hover:bg-ring/40', dragging && 'bg-ring/50')}
      />
      {dragging && <div className="fixed inset-0 z-30 cursor-col-resize" />}

      <header className={cn('drag flex h-14 shrink-0 items-center gap-1 border-b px-2.5', !isMac && 'pr-[148px]')} style={{ minWidth: 360 }}>
        <nav className="flex min-w-0 items-center gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden" role="tablist" aria-label="Workspace tabs">
          {tabs.map((t) => (
            <Tab key={t} tab={t} active={t === current} />
          ))}
        </nav>
        {tabs.length < Object.keys(META).length && (
          <OpenMenu
            trigger={
              <Button variant="ghost" size="icon-sm" className="no-drag shrink-0 rounded-full text-muted-foreground" aria-label="Open a tab" title="Open a tab">
                <Plus />
              </Button>
            }
          />
        )}
        <div className="flex-1" />
        <Button variant="ghost" size="icon-sm" className="no-drag shrink-0 rounded-full text-muted-foreground" onClick={() => setPanel(false)} aria-label="Hide workspace" title="Hide workspace">
          <X />
        </Button>
      </header>

      <div className="relative flex-1" style={{ minWidth: 360 }}>
        {!current && (
          <div className="absolute inset-0">
            <Empty />
          </div>
        )}
        {current === 'agent' && (
          <div className="absolute inset-0">
            <AboutTab />
          </div>
        )}
        {current === 'artifacts' && (
          <div className="absolute inset-0">
            <ArtifactsTab />
          </div>
        )}
        {current === 'screen' && (
          <div className="absolute inset-0">
            <ScreenTab />
          </div>
        )}
        {current === 'files' && (
          <div className="absolute inset-0">
            <FilesTab />
          </div>
        )}
        <div className={cn('absolute inset-0', current === 'browser' ? 'visible' : 'invisible')}>
          <AgentBrowser />
        </div>
      </div>
    </aside>
  )
}

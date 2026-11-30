import { useRef, useState } from 'react'
import { FolderTree, Globe, Layers, X } from '@/components/icons'
import { useApp, type PanelTab } from '@/store/app'
import { Button } from '@/components/ui/button'
import { cn, isMac } from '@/lib/utils'
import { MIN_PANEL, panelLayout, useWindowWidth } from '@/lib/layout'
import { AgentBrowser } from './AgentBrowser'
import { FilesTab } from './FilesTab'
import { ArtifactsTab } from '../artifacts/ArtifactsTab'
import { useThreads } from '@/store/threads'

/**
 * The agent workspace: Artifacts, Files and Browser. It stays mounted while hidden so the browser keeps
 * its page and sign-ins; the agent re-opens it automatically when it needs the browser.
 */
export function AgentPanel() {
  const open = useApp((s) => s.panelOpen)
  const tab = useApp((s) => s.panelTab)
  const wanted = useApp((s) => s.panelWidth)
  const sidebarOpen = useApp((s) => s.sidebarOpen)
  const windowWidth = useWindowWidth()
  const { width, overlay } = panelLayout(windowWidth, sidebarOpen, wanted)
  const setPanel = useApp((s) => s.setPanel)
  const setWidth = useApp((s) => s.setPanelWidth)
  const artifactCount = useThreads((s) => Object.keys((s.activeId && s.threads[s.activeId]?.artifacts) || {}).length)
  const [dragging, setDragging] = useState(false)
  const start = useRef({ x: 0, w: 0 })

  return (
    <aside
      className={cn(
        'flex shrink-0 flex-col overflow-hidden bg-background',
        overlay ? 'absolute inset-y-0 right-0 z-40' : 'relative',
        open && 'border-l',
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

      <header className={cn('drag flex h-12 shrink-0 items-stretch gap-2 border-b px-2', !isMac && 'pr-[148px]')} style={{ minWidth: 360 }}>
        <nav className="flex h-full items-stretch gap-1" role="tablist" aria-label="Workspace">
          {(
            [
              ['artifacts', <Layers key="i" />, 'Artifacts', artifactCount],
              ['files', <FolderTree key="i" />, 'Files', 0],
              ['browser', <Globe key="i" />, 'Browser', 0]
            ] as const
          ).map(([id, icon, label, count]) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              onClick={() => setPanel(true, id as PanelTab)}
              className={cn(
                'relative flex items-center gap-1.5 px-2.5 text-[13px] font-medium transition-colors [&_svg]:size-[15px]',
                tab === id ? 'text-foreground' : 'text-muted-foreground hover:text-foreground'
              )}
            >
              {icon}
              {label}
              {count > 0 && <span className="rounded-full bg-muted px-1.5 text-[10.5px] leading-4 tabular-nums">{count}</span>}
              <span className={cn('absolute inset-x-2 -bottom-px h-[2px] rounded-full bg-foreground transition-opacity', tab === id ? 'opacity-100' : 'opacity-0')} />
            </button>
          ))}
        </nav>
        <div className="flex-1" />
        <Button variant="ghost" size="icon-sm" className="self-center text-muted-foreground" onClick={() => setPanel(false)} aria-label="Close workspace">
          <X />
        </Button>
      </header>

      <div className="relative flex-1" style={{ minWidth: 360 }}>
        {tab === 'artifacts' && (
          <div className="absolute inset-0">
            <ArtifactsTab />
          </div>
        )}
        {tab === 'files' && (
          <div className="absolute inset-0">
            <FilesTab />
          </div>
        )}
        <div className={cn('absolute inset-0', tab === 'browser' ? 'visible' : 'invisible')}>
          <AgentBrowser />
        </div>
      </div>
    </aside>
  )
}

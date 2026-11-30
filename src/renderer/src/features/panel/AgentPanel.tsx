import { useRef, useState } from 'react'
import { FolderTree, Globe, Layers, X } from 'lucide-react'
import { useApp, type PanelTab } from '@/store/app'
import { Button } from '@/components/ui/button'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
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

      <header className={cn('drag flex h-12 shrink-0 items-center gap-2 border-b px-3', !isMac && 'pr-[148px]')} style={{ minWidth: 360 }}>
        <Tabs value={tab} onValueChange={(v) => setPanel(true, v as PanelTab)}>
          <TabsList className="h-8">
            <TabsTrigger value="artifacts" className="gap-1.5 px-3 text-[13px]">
              <Layers /> Artifacts
              {artifactCount > 0 && <span className="ml-0.5 rounded-full bg-foreground/8 px-1.5 text-[10.5px] leading-4 tabular-nums">{artifactCount}</span>}
            </TabsTrigger>
            <TabsTrigger value="files" className="gap-1.5 px-3 text-[13px]">
              <FolderTree /> Files
            </TabsTrigger>
            <TabsTrigger value="browser" className="gap-1.5 px-3 text-[13px]">
              <Globe /> Browser
            </TabsTrigger>
          </TabsList>
        </Tabs>
        <div className="flex-1" />
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={() => setPanel(false)} aria-label="Close workspace">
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

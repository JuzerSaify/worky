import { useEffect } from 'react'
import type { ThemePref } from '@shared/types'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { startNewTask } from '@/lib/run'

export function useTheme(pref: ThemePref | undefined) {
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark = pref === 'dark' || ((pref ?? 'system') === 'system' && mq.matches)
      document.documentElement.classList.toggle('dark', dark)
    }
    apply()
    mq.addEventListener('change', apply)
    return () => mq.removeEventListener('change', apply)
  }, [pref])
}

/** Streams agent events from the main process into the thread store. */
export function useAgentEvents() {
  useEffect(() => {
    const off = window.worky.agent.onEvent((e) => {
      const threads = useThreads.getState()
      threads.apply(e)
      // A newly published artifact opens in the workspace panel, if its chat is the one on screen.
      if (e.type === 'artifact') {
        const threadId = threads.runs[e.runId]?.[0]
        if (threadId && threadId === useThreads.getState().activeId) useApp.getState().showArtifact(threadId, e.artifact.id)
      }
    })
    const offReveal = window.worky.browser.onReveal(() => useApp.getState().setPanel(true, 'browser'))
    const offBlocked = window.worky.browser.onBlocked((site) =>
      useApp.getState().toast({ title: `Blocked ${site}`, description: 'It’s on your blocked sites list in Settings → Browser.' })
    )
    const offFile = window.worky.browser.onOpenFile((path) => useApp.getState().showFile(path))
    const offStatus = window.worky.providers.onStatus((list) => useApp.getState().setProviders(list))
    const offUpdate = window.worky.updater.onState((u) => useApp.getState().setUpdateInfo(u))
    return () => {
      off()
      offReveal()
      offBlocked()
      offFile()
      offStatus()
      offUpdate()
    }
  }, [])
}

function runShortcut(action: string) {
  const app = useApp.getState()
  if (action === 'palette') app.setPalette(!app.paletteOpen)
  else if (action === 'new-chat') {
    app.setPalette(false)
    startNewTask()
  } else if (action === 'sidebar') app.setSidebar(!app.sidebarOpen)
  else if (action === 'panel') app.setPanel(!app.panelOpen)
  else if (action === 'settings') app.openSettings()
}

const KEYS: Record<string, string> = { n: 'new-chat', k: 'palette', b: 'sidebar', j: 'panel', ',': 'settings' }

/**
 * App shortcuts arrive from the main process (it sees keys Chromium reserves, like Ctrl/Cmd+N).
 * The keydown listener is a fallback for any key event main didn't intercept.
 */
export function useShortcuts() {
  useEffect(() => {
    const off = window.worky.app.onShortcut(runShortcut)
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.defaultPrevented) return
      const action = KEYS[e.key.toLowerCase()]
      if (!action) return
      e.preventDefault()
      runShortcut(action)
    }
    window.addEventListener('keydown', onKey)
    return () => {
      off()
      window.removeEventListener('keydown', onKey)
    }
  }, [])
}

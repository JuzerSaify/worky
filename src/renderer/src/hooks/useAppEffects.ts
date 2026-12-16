import { useComputer } from '@/store/computer'
import { useEffect } from 'react'
import { sendQueued } from '@/lib/run'
import type { AgentEvent, ThemePref } from '@shared/types'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { sendPrompt, startLive, startNewTask } from '@/lib/run'
import { followConnectors } from '@/store/connectors'
import { followUsage } from '@/store/usage'
import { followedFile } from '@/lib/follow'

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
    followConnectors()
    followUsage()
  }, [])
  useEffect(() => {
    // Streamed tokens arrive far faster than the screen refreshes: queue them and apply once per
    // frame, merging consecutive text deltas, so long replies stream smoothly.
    let queue: AgentEvent[] = []
    let frame = 0
    const flush = () => {
      frame = 0
      const batch = queue
      queue = []
      const merged: AgentEvent[] = []
      for (const e of batch) {
        const last = merged[merged.length - 1]
        if ((e.type === 'text' || e.type === 'thinking') && last?.type === e.type && last.runId === e.runId) {
          merged[merged.length - 1] = { ...last, delta: last.delta + e.delta }
        } else merged.push(e)
      }
      for (const e of merged) {
        const threads = useThreads.getState()
        const threadId = threads.runs[e.runId]?.[0]
        threads.apply(e)
        // Follow along: with the Files tab showing, each file the agent changes opens there.
        if (e.type === 'tool' && e.status === 'done' && threadId && threadId === useThreads.getState().activeId) {
          const app = useApp.getState()
          if (app.followAgent && app.panelOpen && app.panelTab === 'files') {
            const file = followedFile(useThreads.getState(), e.runId, e.toolId)
            if (file) app.showFile(file)
          }
        }
        // A follow-up typed while this run worked goes out now.
        if (e.type === 'done' && threadId) setTimeout(() => sendQueued(threadId), 0)
        // A newly published artifact opens in the workspace panel, if its chat is the one on screen.
        if (e.type === 'artifact' && threadId && threadId === useThreads.getState().activeId) useApp.getState().showArtifact(threadId, e.artifact.id)
      }
    }
    const off = window.worky.agent.onEvent((e) => {
      queue.push(e)
      // Plans and endings show at once; everything else waits for the next frame.
      if (e.type === 'plan' || e.type === 'done' || e.type === 'approval') {
        if (frame) cancelAnimationFrame(frame)
        flush()
      } else if (!frame) frame = requestAnimationFrame(flush)
    })
    const offReveal = window.worky.browser.onReveal(() => useApp.getState().setPanel(true, 'browser'))
    const offBlocked = window.worky.browser.onBlocked((site) =>
      useApp.getState().toast({ title: `Blocked ${site}`, description: 'It’s on your blocked sites list in Settings → Browser.' })
    )
    const offFile = window.worky.browser.onOpenFile((path) => useApp.getState().showFile(path))
    const offStatus = window.worky.deepseek.onChange((s) => useApp.getState().setKeyState(s))
    const offUpdate = window.worky.updater.onState((u) => useApp.getState().setUpdateInfo(u))
    // Computer use: a run that takes the screen opens the Screen tab, so its steps are there to review.
    const offComputer = window.worky.computer.onState((st) => {
      const was = useComputer.getState().state.active
      useComputer.getState().setState(st)
      if (st.active && !was) {
        useComputer.getState().clear()
        useApp.getState().setPanel(true, 'screen')
      }
    })
    const offSteps = window.worky.computer.onActivity((a) => useComputer.getState().add(a))
    return () => {
      offComputer()
      offSteps()
      if (frame) cancelAnimationFrame(frame)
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
  else if (action === 'shortcuts') app.setShortcuts(!app.shortcutsOpen)
}

const KEYS: Record<string, string> = { n: 'new-chat', k: 'palette', b: 'sidebar', j: 'panel', ',': 'settings', '/': 'shortcuts' }

/**
 * App shortcuts arrive from the main process (it sees keys Chromium reserves, like Ctrl/Cmd+N).
 * The keydown listener is a fallback for any key event main didn't intercept.
 */
export function useShortcuts() {
  useEffect(() => {
    const off = window.worky.app.onShortcut(runShortcut)
    // A request from the quick-ask bar: a new chat, started right away.
    const offQuick = window.worky.quick.onAsk((prompt) => {
      useApp.getState().setPalette(false)
      useApp.getState().closeSettings?.()
      startNewTask()
      void sendPrompt(prompt)
    })
    // Live: the first request of a session, from the bar (this window keeps its chat).
    const offLive = window.worky.live.onStart(({ text, voice }) => void startLive(text, { voice }))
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
      offQuick()
      offLive()
      window.removeEventListener('keydown', onKey)
    }
  }, [])
}

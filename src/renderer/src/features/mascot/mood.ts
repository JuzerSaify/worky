import { useEffect, useRef, useState } from 'react'
import { useThreads } from '@/store/threads'
import type { MascotMood } from './Mascot'

type Busy = 'none' | 'thinking' | 'working' | 'waiting'

/** What the agents are doing right now, across every chat (a string, so it re-renders only on change). */
function busyOf(state: ReturnType<typeof useThreads.getState>, threadId?: string | null): Busy {
  let out: Busy = 'none'
  for (const [tid, mid] of Object.values(state.runs)) {
    if (threadId && tid !== threadId) continue
    const m = state.threads[tid]?.messages.find((x) => x.id === mid)
    if (!m || m.status !== 'running') continue
    if (m.parts.some((p) => p.kind === 'approval' && p.state === 'pending')) return 'waiting'
    const lastPart = m.parts[m.parts.length - 1]
    const working = lastPart?.kind === 'tool' && lastPart.tool.status === 'running'
    out = working ? 'working' : out === 'working' ? out : 'thinking'
  }
  return out
}

const SLEEP_AFTER = 4 * 60_000

/**
 * The mascot's mood: waiting on you beats working beats thinking; a run that just ended shows
 * happy or sad for a few seconds; a long quiet spell makes it doze until you move.
 * Pass a chat id to follow only that chat.
 */
export function useAgentMood(threadId?: string | null): MascotMood {
  const busy = useThreads((s) => busyOf(s, threadId))
  const [after, setAfter] = useState<'happy' | 'sad' | null>(null)
  const [sleepy, setSleepy] = useState(false)
  const prev = useRef<Busy>(busy)

  useEffect(() => {
    const was = prev.current
    prev.current = busy
    if (was === 'none' || busy !== 'none') {
      if (busy !== 'none') setAfter(null)
      return
    }
    // A run just ended: how did the most recent one go?
    const s = useThreads.getState()
    const threads = threadId ? [s.threads[threadId]].filter(Boolean) : Object.values(s.threads)
    const last = threads
      .map((t) => t!.messages[t!.messages.length - 1])
      .filter((m) => m?.role === 'assistant')
      .sort((a, b) => (b?.createdAt ?? 0) - (a?.createdAt ?? 0))[0]
    const mood = last?.status === 'error' ? 'sad' : last?.status === 'success' ? 'happy' : null
    setAfter(mood)
    if (!mood) return
    const t = setTimeout(() => setAfter(null), mood === 'happy' ? 3200 : 5000)
    return () => clearTimeout(t)
  }, [busy, threadId])

  useEffect(() => {
    let timer = setTimeout(() => setSleepy(true), SLEEP_AFTER)
    const wake = () => {
      setSleepy(false)
      clearTimeout(timer)
      timer = setTimeout(() => setSleepy(true), SLEEP_AFTER)
    }
    window.addEventListener('pointermove', wake, { passive: true })
    window.addEventListener('keydown', wake)
    return () => {
      clearTimeout(timer)
      window.removeEventListener('pointermove', wake)
      window.removeEventListener('keydown', wake)
    }
  }, [])

  if (busy !== 'none') return busy
  if (after) return after
  return sleepy ? 'sleepy' : 'idle'
}

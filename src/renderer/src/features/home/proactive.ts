import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import type { ProactiveBrief, ProactiveItem } from '@shared/types'
import { useApp } from '@/store/app'
import { useThreads, type Thread } from '@/store/threads'

/**
 * The home feed: what needs you now (from the chats themselves), then what Worky suggests next
 * (the project's git state, and a DeepSeek brief when a key is saved). The brief is fetched once
 * and refreshed when you come back after a while, never on every visit to the home screen.
 */

function ago(ts: number): string {
  const m = Math.round((Date.now() - ts) / 60_000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  if (h < 24) return `${h} h ago`
  const d = Math.round(h / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

const DAY = 24 * 60 * 60_000

/** What the chats themselves say needs attention. Newest first, at most one per chat. */
export function attentionItems(threads: Thread[]): ProactiveItem[] {
  const out: ProactiveItem[] = []
  for (const t of [...threads].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 30)) {
    const last = t.messages[t.messages.length - 1]
    if (!last || last.role !== 'assistant') continue
    const title = t.title || 'Untitled chat'
    if (last.status === 'running' && last.parts.some((p) => p.kind === 'approval' && p.state === 'pending')) {
      out.push({ id: `wait-${t.id}`, kind: 'attention', title: 'An agent needs your OK', detail: title, threadId: t.id })
    } else if (t.queued) {
      out.push({ id: `queue-${t.id}`, kind: 'resume', title: 'A follow-up is queued', detail: `“${t.queued.text.slice(0, 60)}” in ${title}`, threadId: t.id })
    } else if (last.status === 'error' && Date.now() - t.updatedAt < 3 * DAY) {
      out.push({ id: `err-${t.id}`, kind: 'attention', title: 'Pick up where it stopped', detail: `${title} · stopped ${ago(t.updatedAt)}`, threadId: t.id })
    } else if (last.status === 'canceled' && Date.now() - t.updatedAt < 2 * DAY) {
      out.push({ id: `stop-${t.id}`, kind: 'resume', title: 'Finish what you stopped', detail: `${title} · ${ago(t.updatedAt)}`, threadId: t.id })
    } else if (last.status === 'success' && last.changes?.length && !last.undone?.length && Date.now() - t.updatedAt < DAY) {
      const n = last.changes.length
      out.push({ id: `chg-${t.id}`, kind: 'review', title: `Review ${n} changed file${n === 1 ? '' : 's'}`, detail: `${title} · ${ago(t.updatedAt)}`, threadId: t.id })
    }
    if (out.length >= 4) break
  }
  return out
}

interface BriefState {
  brief: ProactiveBrief | null
  loading: boolean
  key: string
  load(opts: { workspace: string | null; userName?: string; force?: boolean }): Promise<void>
}

const REFRESH = 30 * 60_000

export const useBrief = create<BriefState>((set, get) => ({
  brief: null,
  loading: false,
  key: '',
  async load({ workspace, userName, force }) {
    const key = String(workspace)
    const { brief, loading } = get()
    if (loading) return
    if (!force && brief && get().key === key && Date.now() - brief.at < REFRESH) return
    set({ loading: true })
    try {
      const recent = Object.values(useThreads.getState().threads)
        .filter((t) => t.messages.length)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 8)
        .map((t) => ({ title: t.title || 'Untitled chat', status: t.messages[t.messages.length - 1]?.status, ago: ago(t.updatedAt) }))
      const next = await window.worky.proactive.brief({ workspace, recent, hour: new Date().getHours(), userName, force })
      set({ brief: next, key })
    } catch {
      /* offline or no key: the local feed still works */
    } finally {
      set({ loading: false })
    }
  }
}))

/** Everything the home screen suggests, most urgent first. */
export function useProactive() {
  const settings = useApp((s) => s.settings)
  const threadsMap = useThreads((s) => s.threads)
  const brief = useBrief((s) => s.brief)
  const loading = useBrief((s) => s.loading)
  const load = useBrief((s) => s.load)
  const enabled = settings?.proactive?.enabled !== false
  const workspace = settings?.workspace ?? null

  useEffect(() => {
    if (!enabled) return
    void load({ workspace, userName: settings?.userName })
    // Coming back to Worky after a while refreshes the brief.
    const onFocus = () => void load({ workspace, userName: settings?.userName })
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [enabled, workspace, settings?.userName, load])

  const items = useMemo(() => {
    if (!enabled) return []
    const now = attentionItems(Object.values(threadsMap))
    const next = (brief?.items ?? []).filter((i) => !now.some((n) => n.id === i.id))
    return [...now, ...next].slice(0, 6)
  }, [enabled, threadsMap, brief])

  return {
    items,
    greeting: brief?.greeting,
    source: brief?.source,
    loading,
    refresh: () => void load({ workspace, userName: settings?.userName, force: true })
  }
}

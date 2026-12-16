import { create } from 'zustand'
import { titleFromPrompt } from '@shared/composer'
import { persist, type PersistStorage, type StorageValue } from 'zustand/middleware'
import type { AgentEvent, ApprovalRequest, ArtifactPayload, ArtifactType, ChangedFile, RunPlan, ToolStatus, WorkMode, Attachment } from '@shared/types'
import type { FailureCode } from '@shared/failures'
import { uid } from '@/lib/utils'

export interface ToolCall {
  id: string
  name: string
  title?: string
  input?: string
  output?: string
  status: ToolStatus
  startedAt: number
  endedAt?: number
  /** The connected app this tool belongs to. */
  connector?: string
}

export type Part =
  | { kind: 'text'; text: string }
  | { kind: 'thinking'; text: string }
  | { kind: 'tool'; tool: ToolCall }
  | { kind: 'notice'; level: 'info' | 'warn'; text: string }
  | { kind: 'approval'; request: ApprovalRequest; state: ApprovalState; rule?: string; note?: string }
  | { kind: 'artifact'; id: string; version: number }
  /** Something the person added while the task ran; the agent took it in at its next step. */
  | { kind: 'steer'; text: string }

export interface ArtifactVersion {
  content: string
  createdAt: number
  runId?: string
}

/** A deliverable shown in the Artifacts panel. Each publish with the same id adds a version. */
export interface Artifact {
  id: string
  title: string
  type: ArtifactType
  language?: string
  path?: string
  versions: ArtifactVersion[]
  createdAt: number
  updatedAt: number
}

const MAX_VERSIONS = 20

export type ApprovalState = 'pending' | 'allowed' | 'denied' | 'expired'

export type RunStatus = 'running' | 'success' | 'error' | 'canceled'

export interface Message {
  id: string
  role: 'user' | 'assistant'
  text: string
  parts: Part[]
  createdAt: number
  runId?: string
  plan?: RunPlan
  status?: RunStatus
  error?: string
  errorCode?: FailureCode
  durationMs?: number
  usage?: { inputTokens?: number; outputTokens?: number; cachedTokens?: number; costUsd?: number }
  logs?: string[]
  /** Files and images the person attached to this message. */
  attachments?: Attachment[]
  /** Files this run changed (from the workspace checkpoint) and which of them were undone. */
  changes?: ChangedFile[]
  undone?: string[]
}

export interface Thread {
  id: string
  title: string
  createdAt: number
  updatedAt: number
  workspace: string | null
  /** Starred chats stay at the top of the sidebar. */
  pinned?: boolean
  /** The bot this chat belongs to: a bot keeps one ongoing chat. */
  botId?: string
  /** A private chat: never saved, gone once you leave it, and kept out of memory. */
  private?: boolean
  mode: WorkMode
  /** From before Worky had one agent: each agent's session. No longer used. */
  sessions: Record<string, string>
  lastProvider?: string
  /** Actions the user chose to always allow in this chat (permission rules). */
  allowRules?: string[]
  artifacts?: Record<string, Artifact>
  /** A follow-up typed while an agent was working: sent when the run ends. */
  queued?: { text: string; attachments: Attachment[] }
  /** A Live session's chat: each request is a turn, and a new message here goes on in Live. */
  live?: boolean
  /** While the session is open: working on a request, or waiting for the next. */
  liveState?: 'working' | 'waiting'
  messages: Message[]
}

interface ThreadState {
  threads: Record<string, Thread>
  activeId: string | null
  /** runId → [threadId, messageId] */
  runs: Record<string, [string, string]>

  /** A new chat, opened unless `open` is false (a Live session's chat starts in the background). */
  create(opts: { workspace: string | null; mode: WorkMode; botId?: string; private?: boolean; title?: string; live?: boolean; open?: boolean }): string
  setActive(id: string | null): void
  rename(id: string, title: string): void
  remove(id: string): void
  /** Move a chat to another project (or none). Agents start fresh sessions there with the chat so far. */
  move(id: string, workspace: string | null): void
  /** Keep a chat at the top of the sidebar, or let it go back to its place. */
  pin(id: string, on: boolean): void
  /** Hands a chat to a bot: it becomes that bot's ongoing chat. */
  attachBot(id: string, botId: string): void
  setQueued(id: string, queued: { text: string; attachments: Attachment[] } | null): void
  /** Drop a message and everything after it (editing a message reruns from there). */
  truncateFrom(threadId: string, messageId: string): Message | undefined
  clearAll(): void
  addTurn(threadId: string, prompt: string, attachments?: Attachment[], runId?: string): { runId: string; messageId: string }
  markUndone(runId: string, paths: string[]): void
  /** Add or update an artifact; returns the version number it became. */
  putArtifact(threadId: string, payload: ArtifactPayload, runId?: string): number
  removeArtifact(threadId: string, id: string): void
  apply(e: AgentEvent): void
}

/**
 * Persists chats to a JSON file in the app data folder. The state is serialized only once the
 * stream goes quiet (and on close), never per token, so long chats stay smooth.
 */
function fileStorage<T>(): PersistStorage<T> {
  let timer: ReturnType<typeof setTimeout> | null = null
  let pending: [string, StorageValue<T>] | null = null
  const flush = () => {
    if (timer) clearTimeout(timer)
    timer = null
    if (pending) void window.worky.store.set(pending[0], JSON.stringify(pending[1]))
    pending = null
  }
  window.addEventListener('beforeunload', flush)
  return {
    getItem: async (k) => {
      const raw = (await window.worky.store.get(k)) ?? localStorage.getItem(k)
      if (!raw) return null
      try {
        return JSON.parse(raw) as StorageValue<T>
      } catch {
        return null
      }
    },
    setItem: (k, v) => {
      pending = [k, v]
      if (timer) clearTimeout(timer)
      timer = setTimeout(flush, 800)
    },
    removeItem: (k) => void window.worky.store.set(k, '{}')
  }
}

const titleFrom = titleFromPrompt

/** Insert a new artifact or a new version of one (unchanged content adds no version). */
export function upsertArtifact(all: Record<string, Artifact>, p: ArtifactPayload, runId?: string): { artifacts: Record<string, Artifact>; version: number } {
  const now = Date.now()
  const prev = all[p.id]
  if (prev && prev.versions[prev.versions.length - 1]?.content === p.content) {
    return { artifacts: { ...all, [p.id]: { ...prev, title: p.title, type: p.type, updatedAt: now } }, version: prev.versions.length }
  }
  const versions = [...(prev?.versions ?? []), { content: p.content, createdAt: now, runId }].slice(-MAX_VERSIONS)
  const artifact: Artifact = {
    id: p.id,
    title: p.title,
    type: p.type,
    language: p.language ?? prev?.language,
    path: p.path ?? prev?.path,
    versions,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now
  }
  return { artifacts: { ...all, [p.id]: artifact }, version: versions.length }
}

function patchMessage(state: ThreadState, runId: string, fn: (m: Message, t: Thread) => void): Partial<ThreadState> | ThreadState {
  const ref = state.runs[runId]
  if (!ref) return state
  const [threadId, messageId] = ref
  const thread = state.threads[threadId]
  if (!thread) return state
  const idx = thread.messages.findIndex((m) => m.id === messageId)
  if (idx < 0) return state
  const msg: Message = { ...thread.messages[idx], parts: [...thread.messages[idx].parts] }
  const nextThread: Thread = { ...thread, sessions: { ...thread.sessions }, messages: [...thread.messages] }
  fn(msg, nextThread)
  nextThread.messages[idx] = msg
  nextThread.updatedAt = Date.now()
  return { threads: { ...state.threads, [threadId]: nextThread } }
}

export const useThreads = create<ThreadState>()(
  persist(
    (set, get) => ({
      threads: {},
      activeId: null,
      runs: {},

      create({ workspace, mode, botId, private: priv, title, live, open = true }) {
        const id = uid('th')
        const now = Date.now()
        const thread: Thread = { id, title: title ?? 'New task', createdAt: now, updatedAt: now, workspace, mode, sessions: {}, messages: [], botId, private: priv || undefined, live: live || undefined }
        if (!open) {
          set({ threads: { ...get().threads, [id]: thread } })
          return id
        }
        set({ threads: { ...dropPrivate(get().threads, get().activeId), [id]: thread }, activeId: id })
        return id
      },
      setActive(id) {
        if (id === get().activeId) return
        set({ threads: dropPrivate(get().threads, get().activeId), activeId: id })
      },
      rename(id, title) {
        const t = get().threads[id]
        if (!t) return
        set({ threads: { ...get().threads, [id]: { ...t, title: title.trim() || t.title } } })
      },
      move(id, workspace) {
        const t = get().threads[id]
        if (!t || t.workspace === workspace) return
        // Agent sessions belong to a folder, so the next turn starts a new one (with the chat handed over).
        set({ threads: { ...get().threads, [id]: { ...t, workspace, sessions: {}, updatedAt: Date.now() } } })
      },
      pin(id, on) {
        const t = get().threads[id]
        if (t && Boolean(t.pinned) !== on) set({ threads: { ...get().threads, [id]: { ...t, pinned: on || undefined } } })
      },
      attachBot(id, botId) {
        const t = get().threads[id]
        if (t) set({ threads: { ...get().threads, [id]: { ...t, botId, updatedAt: Date.now() } } })
      },
      setQueued(id, queued) {
        const t = get().threads[id]
        if (t) set({ threads: { ...get().threads, [id]: { ...t, queued: queued ?? undefined } } })
      },
      truncateFrom(threadId, messageId) {
        const t = get().threads[threadId]
        if (!t) return undefined
        const i = t.messages.findIndex((m) => m.id === messageId)
        if (i < 0) return undefined
        // The agents' sessions still hold the dropped turns, so start fresh ones; the kept turns are handed over.
        set({ threads: { ...get().threads, [threadId]: { ...t, messages: t.messages.slice(0, i), sessions: {}, updatedAt: Date.now() } } })
        return t.messages[i]
      },
      remove(id) {
        const threads = { ...get().threads }
        delete threads[id]
        const activeId = get().activeId === id ? null : get().activeId
        set({ threads, activeId })
      },
      clearAll() {
        set({ threads: {}, activeId: null, runs: {} })
      },
      addTurn(threadId, prompt, attachments, given) {
        const t = get().threads[threadId]
        const runId = given ?? uid('run')
        const now = Date.now()
        const user: Message = { id: uid('m'), role: 'user', text: prompt, parts: [], createdAt: now, ...(attachments?.length ? { attachments } : {}) }
        const assistant: Message = { id: uid('m'), role: 'assistant', text: '', parts: [], createdAt: now, runId, status: 'running' }
        const next: Thread = {
          ...t,
          title: t.messages.length === 0 ? titleFrom(prompt) : t.title,
          updatedAt: now,
          messages: [...t.messages, user, assistant]
        }
        set({ threads: { ...get().threads, [threadId]: next }, runs: { ...get().runs, [runId]: [threadId, assistant.id] } })
        return { runId, messageId: assistant.id }
      },
      putArtifact(threadId, payload, runId) {
        const t = get().threads[threadId]
        if (!t) return 0
        const next = upsertArtifact(t.artifacts ?? {}, payload, runId)
        set({ threads: { ...get().threads, [threadId]: { ...t, artifacts: next.artifacts, updatedAt: Date.now() } } })
        return next.version
      },
      removeArtifact(threadId, id) {
        const t = get().threads[threadId]
        if (!t?.artifacts?.[id]) return
        const artifacts = { ...t.artifacts }
        delete artifacts[id]
        set({ threads: { ...get().threads, [threadId]: { ...t, artifacts } } })
      },
      markUndone(runId, paths) {
        const threads = { ...get().threads }
        for (const t of Object.values(threads)) {
          const i = t.messages.findIndex((m) => m.runId === runId)
          if (i < 0) continue
          const msg = t.messages[i]
          const messages = [...t.messages]
          messages[i] = { ...msg, undone: [...new Set([...(msg.undone ?? []), ...paths])] }
          threads[t.id] = { ...t, messages }
        }
        set({ threads })
      },
      apply(e) {
        // Live: a new request in the session becomes a turn of its own, under the id main gave it.
        if (e.type === 'turn') {
          if (!get().runs[e.runId] && get().threads[e.threadId]) get().addTurn(e.threadId, e.text, undefined, e.runId)
          return
        }
        if (e.type === 'live') {
          const threadId = get().runs[e.runId]?.[0] ?? Object.values(get().threads).find((t) => t.messages.some((m) => m.runId === e.runId))?.id
          const t = threadId ? get().threads[threadId] : undefined
          if (!t) return
          const liveState = e.state === 'ended' ? undefined : e.state
          if (t.liveState !== liveState) set({ threads: { ...get().threads, [t.id]: { ...t, liveState } } })
          return
        }
        set((state) =>
          patchMessage(state, e.runId, (m, t) => {
            const last = m.parts[m.parts.length - 1]
            switch (e.type) {
              case 'plan':
                m.plan = e.plan
                t.lastProvider = e.plan.provider
                break
              case 'text':
                if (last?.kind === 'text') m.parts[m.parts.length - 1] = { kind: 'text', text: last.text + e.delta }
                else m.parts.push({ kind: 'text', text: e.delta.replace(/^\n+/, '') })
                m.text += e.delta
                break
              case 'thinking':
                if (last?.kind === 'thinking') m.parts[m.parts.length - 1] = { kind: 'thinking', text: last.text + e.delta }
                else m.parts.push({ kind: 'thinking', text: e.delta })
                break
              case 'tool': {
                const i = m.parts.findIndex((p) => p.kind === 'tool' && p.tool.id === e.toolId)
                if (i >= 0) {
                  const prev = (m.parts[i] as { kind: 'tool'; tool: ToolCall }).tool
                  m.parts[i] = {
                    kind: 'tool',
                    tool: {
                      ...prev,
                      name: prev.name === 'tool' ? e.name : prev.name,
                      title: e.title || prev.title,
                      input: e.input ?? prev.input,
                      output: e.output ?? prev.output,
                      status: e.status,
                      connector: e.connector ?? prev.connector,
                      endedAt: e.status === 'running' ? undefined : Date.now()
                    }
                  }
                } else {
                  m.parts.push({
                    kind: 'tool',
                    tool: {
                      id: e.toolId,
                      name: e.name,
                      title: e.title,
                      input: e.input,
                      output: e.output,
                      status: e.status,
                      connector: e.connector,
                      startedAt: Date.now(),
                      endedAt: e.status === 'running' ? undefined : Date.now()
                    }
                  })
                }
                break
              }
              case 'retract': {
                // Worky's fact check found problems in the answer: the corrected one replaces it.
                let removed = ''
                // What the person added while it was being written stays, after the answer goes.
                const added: Part[] = []
                while (m.parts.length && m.parts[m.parts.length - 1].kind === 'steer') added.unshift(m.parts.pop()!)
                while (m.parts.length && (m.parts[m.parts.length - 1].kind === 'text' || m.parts[m.parts.length - 1].kind === 'thinking')) {
                  const p = m.parts.pop()!
                  if (p.kind === 'text') removed = p.text + removed
                }
                m.parts.push(...added)
                if (removed && m.text.endsWith(removed)) m.text = m.text.slice(0, m.text.length - removed.length)
                else if (removed) m.text = m.text.replace(removed, '')
                break
              }
              case 'usage':
                m.usage = {
                  inputTokens: e.inputTokens ?? m.usage?.inputTokens,
                  outputTokens: e.outputTokens ?? m.usage?.outputTokens,
                  cachedTokens: e.cachedTokens ?? m.usage?.cachedTokens,
                  costUsd: e.costUsd ?? m.usage?.costUsd
                }
                break
              case 'changes':
                m.changes = e.files
                break
              case 'notice':
                m.parts.push({ kind: 'notice', level: e.level, text: e.message })
                break
              case 'steer':
                m.parts.push({ kind: 'steer', text: e.text })
                break
              case 'leftover': {
                // Too late for this task: they go out as the next message instead of showing here.
                m.parts = m.parts.filter((p) => !(p.kind === 'steer' && e.texts.includes(p.text)))
                const words = e.texts.join('\n\n')
                t.queued = t.queued ? { ...t.queued, text: `${t.queued.text}\n\n${words}`.trim() } : { text: words, attachments: [] }
                break
              }
              case 'artifact': {
                const next = upsertArtifact(t.artifacts ?? {}, e.artifact, e.runId)
                t.artifacts = next.artifacts
                // One chip per artifact per reply, pointing at its latest version.
                const i = m.parts.findIndex((p) => p.kind === 'artifact' && p.id === e.artifact.id)
                if (i >= 0) m.parts[i] = { kind: 'artifact', id: e.artifact.id, version: next.version }
                else m.parts.push({ kind: 'artifact', id: e.artifact.id, version: next.version })
                break
              }
              case 'approval':
                m.parts.push({ kind: 'approval', request: e.request, state: 'pending' })
                break
              case 'approval-resolved': {
                const i = m.parts.findIndex((p) => p.kind === 'approval' && p.request.id === e.id)
                if (i >= 0) m.parts[i] = { ...(m.parts[i] as Extract<Part, { kind: 'approval' }>), state: e.state, rule: e.rule, ...(e.note ? { note: e.note } : {}) }
                if (e.rule && !t.allowRules?.includes(e.rule)) t.allowRules = [...(t.allowRules ?? []), e.rule]
                break
              }
              case 'log':
                m.logs = [...(m.logs ?? []), e.line].slice(-80)
                break
              case 'error':
                m.error = m.error ? `${m.error}\n\n${e.message}` : e.message
                if (e.code && !m.errorCode) m.errorCode = e.code
                break
              case 'done':
                m.status = e.status
                m.durationMs = e.durationMs
                // Close any tool rows the agent never reported back on.
                m.parts = m.parts.map((p) =>
                  p.kind === 'tool' && p.tool.status === 'running'
                    ? { kind: 'tool', tool: { ...p.tool, status: e.status === 'success' ? 'done' : 'error', endedAt: Date.now() } }
                    : p.kind === 'approval' && p.state === 'pending'
                      ? { ...p, state: 'expired' }
                      : p
                )
                break
            }
          })
        )
        if (e.type === 'done') {
          const runs = { ...get().runs }
          delete runs[e.runId]
          set({ runs })
        }
      }
    }),
    {
      name: 'worky.threads.v1',
      storage: fileStorage<Pick<ThreadState, 'threads' | 'activeId'>>(),
      // Private chats are never written to disk.
      partialize: (s) => ({
        threads: Object.fromEntries(Object.entries(s.threads).filter(([, t]) => !t.private)),
        activeId: s.activeId && s.threads[s.activeId]?.private ? null : s.activeId
      }),
      onRehydrateStorage: () => (state) => {
        // Runs can't survive a restart; mark anything left running as canceled.
        if (!state) return
        for (const t of Object.values(state.threads)) {
          delete t.liveState
          t.messages = t.messages.map((m) =>
            m.status === 'running'
              ? { ...m, status: 'canceled', parts: m.parts.map((p) => (p.kind === 'approval' && p.state === 'pending' ? { ...p, state: 'expired' } : p)) }
              : m
          )
        }
      }
    }
  )
)

/** Leaving a private chat forgets it, unless an agent is still working in it. */
function dropPrivate(threads: Record<string, Thread>, leaving: string | null): Record<string, Thread> {
  const t = leaving ? threads[leaving] : undefined
  if (!t?.private || activeRunFor(t)) return threads
  const next = { ...threads }
  delete next[t.id]
  return next
}

/** Threads with an agent waiting on the user's approval. */
export function waitingOnUser(thread: Thread | undefined): boolean {
  const last = thread?.messages[thread.messages.length - 1]
  return Boolean(last?.status === 'running' && last.parts.some((p) => p.kind === 'approval' && p.state === 'pending'))
}

/** The last run's plan in a chat: which model answered, for its face. */
export function lastPlanOf(t: Thread | undefined): RunPlan | undefined {
  if (!t) return undefined
  for (let i = t.messages.length - 1; i >= 0; i--) if (t.messages[i].plan) return t.messages[i].plan
  return undefined
}

/** The agent that last answered in a chat: its avatar, and what the About panel shows. */
export function agentOf(t: Thread | undefined): string | undefined {
  if (!t) return undefined
  for (let i = t.messages.length - 1; i >= 0; i--) {
    const p = t.messages[i].plan?.provider
    if (p) return p
  }
  return t.lastProvider
}

export function activeRunFor(thread: Thread | undefined): Message | undefined {
  if (!thread) return undefined
  const last = thread.messages[thread.messages.length - 1]
  return last?.role === 'assistant' && last.status === 'running' ? last : undefined
}

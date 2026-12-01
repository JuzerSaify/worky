import type { Attachment, HistoryEntry, ProviderId } from '@shared/types'
import { useApp } from '@/store/app'
import { useThreads, type Message } from '@/store/threads'

/** The chat so far, condensed for an agent that joins it: recent turns first to fit, oldest first in order. */
export function historyFor(messages: Message[], budget = 16_000): HistoryEntry[] {
  const out: HistoryEntry[] = []
  let used = 0
  for (const m of [...messages].reverse()) {
    const attached = m.attachments?.length ? `\n(Attached: ${m.attachments.map((a) => a.path).join(', ')})` : ''
    const text = m.text.trim() + attached
    if (!text && !m.changes?.length) continue
    const clipped = text.length > 2400 ? `${text.slice(0, 1600)}\n…\n${text.slice(-700)}` : text
    used += clipped.length
    if (used > budget && out.length) break
    out.push({
      role: m.role,
      text: clipped,
      agent: m.role === 'assistant' ? m.plan?.provider : undefined,
      local: m.role === 'assistant' && m.plan?.local ? true : undefined,
      files: m.changes?.length ? m.changes.filter((f) => !m.undone?.includes(f.path)).map((f) => f.path).slice(0, 30) : undefined
    })
  }
  return out.reverse()
}

export function startNewTask() {
  useThreads.getState().setActive(null)
  requestAnimationFrame(() => document.getElementById('worky-composer')?.focus())
}

/** What the agent reads about attachments: images to look at, files for context. */
export function attachmentContext(atts: Attachment[], root?: string | null): string {
  const rel = (p: string) => (root && (p.startsWith(root + '/') || p.startsWith(root + '\\')) ? p.slice(root.length + 1).replace(/\\/g, '/') : p)
  const images = atts.filter((a) => a.image)
  const files = atts.filter((a) => !a.image)
  let out = ''
  if (images.length) out += `\n\nImages attached (open each one to look at it):\n${images.map((a) => `- \`${a.path}\``).join('\n')}`
  if (files.length) out += `\n\nFiles for context:\n${files.map((a) => `- \`${rel(a.path)}\``).join('\n')}`
  return out
}

/** Sends a prompt through the Worky super-agent, creating a task if none is open. */
export async function sendPrompt(text: string, attachments: Attachment[] = [], opts: { threadId?: string; provider?: ProviderId } = {}) {
  const typed = text.trim()
  const shown = typed || (attachments.some((a) => a.image) ? 'What’s in this image?' : attachments.length ? 'Take a look at these files.' : '')
  if (!shown) return
  const settings = useApp.getState().settings
  if (!settings) return
  const store = useThreads.getState()
  const target = opts.threadId ?? store.activeId
  const threadId = target && store.threads[target] ? target : store.create({ workspace: settings.workspace, mode: settings.workMode })
  const thread = useThreads.getState().threads[threadId]
  const { runId } = useThreads.getState().addTurn(threadId, shown, attachments)
  const prompt = shown + attachmentContext(attachments, thread.workspace ?? settings.workspace)
  const prev = [...thread.messages].reverse().find((m) => m.role === 'assistant' && m.plan)?.plan
  try {
    await window.worky.agent.run({
      runId,
      threadId,
      prompt,
      provider: opts.provider ?? settings.defaultProvider,
      effort: settings.effort,
      autonomy: settings.autonomy,
      workMode: settings.workMode,
      cwd: thread.workspace,
      sessions: thread.sessions,
      lastProvider: !opts.provider && settings.defaultProvider === 'auto' ? thread.lastProvider : undefined,
      lastPlan: prev ? { category: prev.category, effort: prev.effort, browserTools: prev.browserTools } : undefined,
      allowRules: thread.allowRules,
      history: historyFor(thread.messages),
      images: attachments.filter((a) => a.image).map((a) => a.path)
    })
  } catch (err) {
    useThreads.getState().apply({ type: 'error', runId, message: String(err) })
    useThreads.getState().apply({ type: 'done', runId, status: 'error', durationMs: 0 })
  }
}

/**
 * Ask again. "Try again" replaces the last reply; asking another agent keeps it, so the two
 * answers sit side by side (and the second agent sees the first).
 */
export function retryLast(threadId: string, provider?: ProviderId, opts: { keep?: boolean } = {}) {
  const thread = useThreads.getState().threads[threadId]
  const lastUser = [...(thread?.messages ?? [])].reverse().find((m) => m.role === 'user')
  if (!lastUser) return
  if (!opts.keep) useThreads.getState().truncateFrom(threadId, lastUser.id)
  void sendPrompt(lastUser.text, lastUser.attachments, { threadId, provider })
}

/** A run ended: send the follow-up queued in its chat, if any. */
export function sendQueued(threadId: string) {
  const t = useThreads.getState().threads[threadId]
  if (!t?.queued) return
  const { text, attachments } = t.queued
  useThreads.getState().setQueued(threadId, null)
  void sendPrompt(text, attachments, { threadId })
}

export function cancelRun(runId: string | undefined) {
  if (runId) void window.worky.agent.cancel(runId)
}

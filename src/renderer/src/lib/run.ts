import type { Attachment, EffortMode, HistoryEntry, ProviderId } from '@shared/types'
import { useApp } from '@/store/app'
import { useBots, type Bot } from '@/store/bots'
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
  useApp.getState().setView('chat')
  requestAnimationFrame(() => document.getElementById('worky-composer')?.focus())
}

/** The bot's ongoing chat, made if it has none (or it was deleted). */
export function botThread(bot: Bot, activate = true): string {
  const store = useThreads.getState()
  const existing = bot.threadId && store.threads[bot.threadId] ? bot.threadId : null
  if (existing) {
    if (activate) store.setActive(existing)
    return existing
  }
  const prevActive = store.activeId
  const settings = useApp.getState().settings
  const id = store.create({ workspace: bot.workspace, mode: settings?.workMode ?? 'cowork', botId: bot.id, title: bot.name })
  if (!activate) useThreads.getState().setActive(prevActive)
  useBots.getState().edit(bot.id, { threadId: id })
  return id
}

export function openBot(bot: Bot) {
  botThread(bot)
  useApp.getState().setView('chat')
  requestAnimationFrame(() => document.getElementById('worky-composer')?.focus())
}

/** Runs a bot's task now, in its own chat. Scheduled runs don't take the screen. */
export function runBot(bot: Bot, opts: { show?: boolean } = {}) {
  const threadId = botThread(bot, Boolean(opts.show))
  if (opts.show) useApp.getState().setView('chat')
  useBots.getState().markRan(bot.id)
  void sendPrompt(bot.task.trim() || 'Do your task now.', [], { threadId })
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
export async function sendPrompt(text: string, attachments: Attachment[] = [], opts: { threadId?: string; provider?: ProviderId; effort?: EffortMode } = {}) {
  const typed = text.trim()
  const shown = typed || (attachments.some((a) => a.image) ? 'What’s in this image?' : attachments.length ? 'Take a look at these files.' : '')
  if (!shown) return
  const settings = useApp.getState().settings
  if (!settings) return
  const store = useThreads.getState()
  const target = opts.threadId ?? store.activeId
  const threadId =
    target && store.threads[target] ? target : store.create({ workspace: settings.workspace, mode: settings.workMode, private: useApp.getState().privateMode })
  const thread = useThreads.getState().threads[threadId]
  const bot = thread.botId ? useBots.getState().bots[thread.botId] : undefined
  const provider = opts.provider ?? (bot && bot.provider !== 'auto' ? bot.provider : settings.defaultProvider)
  const { runId } = useThreads.getState().addTurn(threadId, shown, attachments)
  const prompt = shown + attachmentContext(attachments, thread.workspace ?? settings.workspace)
  const prev = [...thread.messages].reverse().find((m) => m.role === 'assistant' && m.plan)?.plan
  try {
    await window.worky.agent.run({
      runId,
      threadId,
      prompt,
      provider,
      effort: opts.effort ?? settings.effort,
      autonomy: settings.autonomy,
      workMode: settings.workMode,
      cwd: thread.workspace,
      sessions: thread.sessions,
      lastProvider: provider === 'auto' ? thread.lastProvider : undefined,
      lastPlan: prev ? { category: prev.category, effort: prev.effort, browserTools: prev.browserTools, computerUse: prev.computerUse } : undefined,
      allowRules: thread.allowRules,
      history: historyFor(thread.messages),
      images: attachments.filter((a) => a.image).map((a) => a.path),
      botInstructions: bot?.instructions || undefined,
      private: thread.private || undefined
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

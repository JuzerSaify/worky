import type { Attachment, EffortLevel, HistoryEntry } from '@shared/types'
import { useApp } from '@/store/app'
import { useBots, type Bot } from '@/store/bots'
import { useThreads, type Message } from '@/store/threads'

/** The chat so far for the agent: recent turns first to fit, oldest first in order. */
export function historyFor(messages: Message[], budget = 48_000): HistoryEntry[] {
  const out: HistoryEntry[] = []
  let used = 0
  for (const m of [...messages].reverse()) {
    const attached = m.attachments?.length ? `\n(Attached: ${m.attachments.map((a) => a.path).join(', ')})` : ''
    // What the person added mid-task belongs to that turn, so a follow-up still knows it.
    const added = m.parts?.flatMap((p) => (p.kind === 'steer' ? [p.text] : [])) ?? []
    const steered = added.length ? `(While this was being done, the user added: ${added.map((a) => `“${a}”`).join('; ')})\n` : ''
    const text = steered + m.text.trim() + attached
    if (!text && !m.changes?.length) continue
    const clipped = text.length > 6000 ? `${text.slice(0, 4200)}\n…\n${text.slice(-1500)}` : text
    used += clipped.length
    if (used > budget && out.length) break
    out.push({
      role: m.role,
      text: clipped,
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
export async function sendPrompt(text: string, attachments: Attachment[] = [], opts: { threadId?: string; effort?: EffortLevel; voice?: boolean } = {}) {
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
  const { runId } = useThreads.getState().addTurn(threadId, shown, attachments)
  const prompt = shown + attachmentContext(attachments, thread.workspace ?? settings.workspace)
  const prev = [...thread.messages].reverse().find((m) => m.role === 'assistant' && m.plan)?.plan
  // A follow-up in a Live chat goes on in Live: Worky steps aside and the bar shows the work.
  if (thread.live) void window.worky.live.open({ fromApp: true, quiet: true })
  try {
    await window.worky.agent.run({
      runId,
      threadId,
      prompt,
      effort: opts.effort ?? settings.effort,
      voice: opts.voice || undefined,
      autonomy: settings.autonomy,
      workMode: settings.workMode,
      cwd: thread.workspace,
      lastPlan: prev ? { category: prev.category, effort: prev.effort, browserTools: prev.browserTools, computerUse: prev.computerUse } : undefined,
      allowRules: thread.allowRules,
      history: historyFor(thread.messages),
      images: attachments.filter((a) => a.image).map((a) => a.path),
      botInstructions: bot?.instructions || undefined,
      fromBot: bot ? true : undefined,
      private: thread.private || undefined,
      // A Live chat goes on in Live: Worky steps aside and works on the screen again.
      live: thread.live || undefined
    })
  } catch (err) {
    useThreads.getState().apply({ type: 'error', runId, message: String(err) })
    useThreads.getState().apply({ type: 'done', runId, status: 'error', durationMs: 0 })
  }
}

/**
 * Start a Live session with its first request (from the Live bar or the Live page): a chat of its
 * own, where each request is a turn. Worky steps aside and starts on the screen at once.
 */
export async function startLive(text: string, opts: { voice?: boolean } = {}): Promise<void> {
  const words = text.trim()
  const settings = useApp.getState().settings
  if (!words || !settings) return
  // The session's chat is kept for later, without taking over the chat that's open in Worky.
  const threadId = useThreads.getState().create({ workspace: null, mode: settings.workMode, live: true, open: false })
  const { runId } = useThreads.getState().addTurn(threadId, words)
  try {
    await window.worky.agent.run({
      runId,
      threadId,
      prompt: words,
      effort: settings.effort,
      voice: opts.voice || undefined,
      autonomy: settings.autonomy,
      workMode: settings.workMode,
      cwd: null,
      history: [],
      live: true
    })
  } catch (err) {
    useThreads.getState().apply({ type: 'error', runId, message: String(err) })
    useThreads.getState().apply({ type: 'done', runId, status: 'error', durationMs: 0 })
  }
}

/**
 * Add to the task running in this chat without stopping it: the agent takes it in before its
 * next step. False when nothing is running there (the caller then queues it instead).
 */
export async function steerRun(threadId: string, text: string): Promise<boolean> {
  const words = text.trim()
  if (!words) return false
  try {
    return await window.worky.agent.steer(threadId, words)
  } catch {
    return false
  }
}

/** Ask again, replacing the last reply; optionally thinking harder this time. */
export function retryLast(threadId: string, opts: { effort?: EffortLevel; keep?: boolean } = {}) {
  const thread = useThreads.getState().threads[threadId]
  const lastUser = [...(thread?.messages ?? [])].reverse().find((m) => m.role === 'user')
  if (!lastUser) return
  if (!opts.keep) useThreads.getState().truncateFrom(threadId, lastUser.id)
  void sendPrompt(lastUser.text, lastUser.attachments, { threadId, effort: opts.effort })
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

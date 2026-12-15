import { titleFromPrompt } from '@shared/composer'
import { useApp } from '@/store/app'
import { agentOf, useThreads } from '@/store/threads'
import { BOT_HUES, BOT_LOOKS, useBots } from '@/store/bots'

/** A chat as Markdown, for "Export". */
export function chatMarkdown(threadId: string): { name: string; text: string } | null {
  const t = useThreads.getState().threads[threadId]
  if (!t) return null
  const lines = [`# ${t.title}`, '', `_${new Date(t.createdAt).toLocaleString()}${t.workspace ? ` · ${t.workspace}` : ''}_`, '']
  for (const m of t.messages) {
    if (m.role === 'user') {
      lines.push('## You', '', m.text)
    } else {
      const who = 'Worky'
      lines.push(`## ${who}`, '', m.text || (m.error ? `_${m.error}_` : '_No reply_'))
      if (m.changes?.length) lines.push('', `Changed: ${m.changes.map((c) => `\`${c.path}\``).join(', ')}`)
    }
    lines.push('')
  }
  return { name: `${t.title.replace(/[\\/:*?"<>|]+/g, ' ').slice(0, 80).trim() || 'chat'}.md`, text: lines.join('\n') }
}

export async function exportChat(threadId: string): Promise<void> {
  const md = chatMarkdown(threadId)
  if (!md) return
  const saved = await window.worky.artifact.save(md.name, md.text)
  if (saved) useApp.getState().toast({ title: 'Chat exported', description: saved, tone: 'success' })
}

/**
 * Turns a chat into a bot: the chat becomes the bot's ongoing chat, its first request becomes the
 * bot's task, and its agent and project carry over. The editor opens so it can get a name and a
 * schedule. Returns the bot's id.
 */
export function makeBotFromChat(threadId: string): string | null {
  const t = useThreads.getState().threads[threadId]
  if (!t || t.botId || t.private) return null
  const bots = useBots.getState()
  const n = Object.keys(bots.bots).length
  const first = t.messages.find((m) => m.role === 'user')?.text.trim() ?? ''
  const id = bots.add({
    name: t.title.trim().slice(0, 40) || 'New bot',
    look: BOT_LOOKS[n % BOT_LOOKS.length],
    hue: BOT_HUES[n % BOT_HUES.length],
    about: '',
    instructions: '',
    provider: agentOf(t) ?? 'auto',
    workspace: t.workspace,
    schedule: 'off',
    time: '09:00',
    day: 1,
    task: first,
    pinned: false
  })
  useBots.getState().edit(id, { threadId })
  useThreads.getState().attachBot(threadId, id)
  useApp.getState().setBotDialog({ id })
  return id
}

/**
 * Saves the request behind a reply as a workflow: a bot whose task is that request, ready to
 * run again with one click or on a schedule. The chat stays as it is; the bot gets its own.
 */
export function saveAsWorkflow(threadId: string, messageId: string): string | null {
  const t = useThreads.getState().threads[threadId]
  if (!t || t.private) return null
  const at = t.messages.findIndex((m) => m.id === messageId)
  const request = t.messages
    .slice(0, at < 0 ? t.messages.length : at)
    .reverse()
    .find((m) => m.role === 'user')
    ?.text.trim()
  if (!request) return null
  const bots = useBots.getState()
  const n = Object.keys(bots.bots).length
  const name = titleFromPrompt(request).slice(0, 40) || 'New workflow'
  const id = bots.add({
    name,
    look: BOT_LOOKS[n % BOT_LOOKS.length],
    hue: BOT_HUES[n % BOT_HUES.length],
    about: 'Saved from a chat that worked.',
    instructions: '',
    provider: agentOf(t) ?? 'auto',
    workspace: t.workspace,
    schedule: 'off',
    time: '09:00',
    day: 1,
    task: request,
    pinned: true
  })
  useApp.getState().setBotDialog({ id })
  return id
}

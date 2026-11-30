import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'

export function startNewTask() {
  useThreads.getState().setActive(null)
  requestAnimationFrame(() => document.getElementById('worky-composer')?.focus())
}

/** Sends a prompt through the Worky super-agent, creating a task if none is open. */
export async function sendPrompt(text: string) {
  const prompt = text.trim()
  if (!prompt) return
  const settings = useApp.getState().settings
  if (!settings) return
  const store = useThreads.getState()
  const threadId =
    store.activeId && store.threads[store.activeId] ? store.activeId : store.create({ workspace: settings.workspace, mode: settings.workMode })
  const thread = useThreads.getState().threads[threadId]
  const { runId } = useThreads.getState().addTurn(threadId, prompt)
  try {
    await window.worky.agent.run({
      runId,
      threadId,
      prompt,
      provider: settings.defaultProvider,
      effort: settings.effort,
      autonomy: settings.autonomy,
      workMode: settings.workMode,
      cwd: thread.workspace ?? settings.workspace,
      sessions: thread.sessions,
      lastProvider: settings.defaultProvider === 'auto' ? thread.lastProvider : undefined,
      allowRules: thread.allowRules
    })
  } catch (err) {
    useThreads.getState().apply({ type: 'error', runId, message: String(err) })
    useThreads.getState().apply({ type: 'done', runId, status: 'error', durationMs: 0 })
  }
}

export function retryLast(threadId: string) {
  const thread = useThreads.getState().threads[threadId]
  const lastUser = [...(thread?.messages ?? [])].reverse().find((m) => m.role === 'user')
  if (lastUser) void sendPrompt(lastUser.text)
}

export function cancelRun(runId: string | undefined) {
  if (runId) void window.worky.agent.cancel(runId)
}

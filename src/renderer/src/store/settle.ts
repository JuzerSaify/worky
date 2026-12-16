import type { Message, Thread } from './thread-types'

/**
 * A chat as it should look after a restart: nothing still running (the run is gone), no approval
 * still waiting, and no step still turning; older versions left some of those in stopped chats.
 */
export function settleAfterRestart(t: Thread): Thread {
  // Messages saved by older versions may have no parts at all.
  const stale = (m: Message) => m.status === 'running' || (m.parts ?? []).some((p) => (p.kind === 'tool' && p.tool.status === 'running') || (p.kind === 'approval' && p.state === 'pending'))
  if (!t.liveState && !(t.messages ?? []).some(stale)) return t
  return {
    ...t,
    liveState: undefined,
    messages: t.messages.map((m) =>
      !stale(m)
        ? m
        : {
            ...m,
            status: m.status === 'running' ? 'canceled' : m.status,
            parts: (m.parts ?? []).map((p) =>
              p.kind === 'approval' && p.state === 'pending'
                ? { ...p, state: 'expired' }
                : p.kind === 'tool' && p.tool.status === 'running'
                  ? { ...p, tool: { ...p.tool, status: 'error', output: 'Stopped when Worky closed.', endedAt: p.tool.endedAt ?? p.tool.startedAt } }
                  : p
            )
          }
    )
  }
}

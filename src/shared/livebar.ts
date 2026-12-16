import type { AgentEvent } from './types'

/** What the Live bar shows: where the session is, the request, Worky's answer and its step. */
export interface LiveView {
  /** ready: open with no session yet; working on a request; waiting for the next; ended. */
  phase: 'ready' | 'working' | 'waiting' | 'ended'
  /** The latest request, as typed or heard. */
  request: string
  /** Worky's reply to it so far (the caption). */
  caption: string
  /** The step it's on ("Clicked Save"). */
  step: string
  /** Steps taken on this request. */
  steps: number
  /** Something the session wants said that isn't the answer ("Live ended after 10 minutes…"). */
  note?: string
  error?: string
  /** A question that needs the person's OK before Worky goes on. */
  approval?: { id: string; title: string; detail?: string }
  /** The session's chat. */
  threadId?: string
}

export const LIVE_IDLE: LiveView = { phase: 'ready', request: '', caption: '', step: '', steps: 0 }

/** Keep the end of a long answer: the bar shows its last lines. */
function clip(text: string): string {
  return text.length > 1200 ? '…' + text.slice(-1200) : text
}

/** The bar's view after one of the session's events. */
export function foldLive(v: LiveView, e: AgentEvent): LiveView {
  switch (e.type) {
    case 'turn':
      return { ...v, phase: 'working', request: e.text, caption: '', step: '', steps: 0, note: undefined, error: undefined, approval: undefined, threadId: e.threadId }
    case 'live':
      if (e.state === 'ended') return { ...v, phase: 'ended', step: '', approval: undefined }
      return { ...v, phase: e.state, ...(e.state === 'waiting' ? { step: '' } : {}) }
    case 'text':
      return { ...v, caption: clip(v.caption + e.delta) }
    case 'retract':
      return { ...v, caption: '' }
    case 'tool':
      if (e.status === 'running') return { ...v, step: e.title || e.name, steps: v.steps + 1 }
      return v
    case 'approval':
      return { ...v, approval: { id: e.request.id, title: e.request.title, detail: e.request.detail || undefined } }
    case 'approval-resolved':
      return v.approval?.id === e.id ? { ...v, approval: undefined } : v
    case 'error':
      return { ...v, error: e.message }
    case 'notice':
      return { ...v, note: e.message }
    default:
      return v
  }
}

/** The last paragraph of the answer: what the caption shows while Worky works. */
export function captionOf(text: string): string {
  const parts = text
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
  return (parts.at(-1) ?? '')
    .split('\n')
    .map((line) => line.replace(/^\s*(?:#{1,6}\s+|>\s?|[-*+]\s+)/, ''))
    .join(' ')
    .replace(/\*\*|__|`+/g, '')
    .replace(/(^|[\s(])[*_](?=\S)|(?<=\S)[*_](?=$|[\s).,!?:;])/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim()
}

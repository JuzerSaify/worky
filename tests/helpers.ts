import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import type { AgentEvent, ProviderId } from '@shared/types'
import { ADAPTERS } from '../src/main/providers/adapters'

export interface Replay {
  events: AgentEvent[]
  text: string
  thinking: string
  sessions: string[]
  tools: Map<string, Extract<AgentEvent, { type: 'tool' }>>
  errors: string[]
  usage?: Extract<AgentEvent, { type: 'usage' }>
  hadOutput: boolean
}

/** Replay a recorded session through a provider's parser, the way the runner does. */
export function replay(provider: ProviderId, fixture: string): Replay {
  const raw = readFileSync(join(__dirname, 'fixtures', provider, fixture), 'utf8')
  const events: AgentEvent[] = []
  const parser = ADAPTERS[provider].parser('run-test', (e) => events.push(e))
  for (const line of raw.split('\n')) if (line.trim()) parser.line(line)
  parser.end()

  const tools = new Map<string, Extract<AgentEvent, { type: 'tool' }>>()
  for (const e of events) {
    if (e.type !== 'tool') continue
    const prev = tools.get(e.toolId)
    tools.set(e.toolId, { ...prev, ...e, title: e.title || prev?.title, input: e.input ?? prev?.input })
  }
  return {
    events,
    text: events.flatMap((e) => (e.type === 'text' ? [e.delta] : [])).join(''),
    thinking: events.flatMap((e) => (e.type === 'thinking' ? [e.delta] : [])).join(''),
    sessions: [...new Set(events.flatMap((e) => (e.type === 'session' ? [e.sessionId] : [])))],
    tools,
    errors: events.flatMap((e) => (e.type === 'error' ? [e.message] : [])),
    usage: [...events].reverse().find((e): e is Extract<AgentEvent, { type: 'usage' }> => e.type === 'usage'),
    hadOutput: parser.hadOutput()
  }
}

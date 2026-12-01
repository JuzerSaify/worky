import type { ProviderId } from '@shared/types'

/**
 * Failure classification and usage-limit cooldowns.
 *
 * Agent CLIs report problems as free text (stderr, an error event, a result message). Worky
 * turns that text into a kind it can act on: a usage limit pauses the agent and routes work
 * elsewhere, a sign-in or install problem gets a one-line fix. No Electron imports here, so the
 * logic is unit-tested directly.
 */

export type FailureKind = 'limit' | 'auth' | 'network' | 'missing' | 'unknown'

const PATTERNS: Array<[FailureKind, RegExp]> = [
  // Usage limits first: their messages often mention logging in or plans too.
  [
    'limit',
    /usage limit|rate[- ]?limit|quota|too many requests|\b429\b|limit (has been |was )?reached|reached (your|the) [\w -]*limit|hit (your|the) [\w -]*limit|exceeded (your|the)|credit balance|out of credits|insufficient credits|resource[_ ]exhausted/i
  ],
  [
    'auth',
    /not (logged|signed) in|log ?in (is )?required|please (log|sign) ?in|unauthori[sz]ed|\b401\b|invalid (api )?key|authentication (is )?(required|failed)|expired (token|session|credentials)|(token|session|credentials) (has )?expired|no credentials|run [`'"]?[\w-]+ (auth )?login/i
  ],
  ['network', /ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network (error|is unreachable)|getaddrinfo|socket hang up|unable to connect|could not resolve host/i],
  ['missing', /ENOENT|not found on PATH|command not found|is not recognized as an internal or external command/i]
]

/**
 * The agent couldn't find the session Worky asked it to resume: the chat moved to another folder
 * (Claude Code and OpenCode keep sessions per project), the agent's history was cleared, or the
 * session expired. The run should start a fresh session with the chat as context instead.
 */
export function isStaleSession(text: string): boolean {
  return /no (conversation|session|saved session|rollout|thread)s?\b[^\n]{0,60}\bfound|(session|conversation|thread)\b[^\n]{0,40}\b(not found|does not exist|doesn't exist|no longer exists)|could not (find|load|resume) (the )?(session|conversation|thread)|unknown (session|conversation)|failed to (resume|load) (session|conversation|thread)|invalid session id/i.test(text)
}

export function classifyFailure(text: string): FailureKind {
  for (const [kind, rx] of PATTERNS) if (rx.test(text)) return kind
  return 'unknown'
}

const MINUTE = 60_000
const HOUR = 60 * MINUTE
export const DEFAULT_COOLDOWN = 30 * MINUTE
const MAX_COOLDOWN = 24 * HOUR

/**
 * Work out when a usage limit resets from the CLI's own words, e.g. "try again in 2 hours 10
 * minutes", "resets in 45m", "resets at 3pm", "available again at 17:30". Falls back to a
 * 30-minute cooldown when the message names no time.
 */
export function parseReset(text: string, now = Date.now()): number {
  const rel = text.match(/(?:in|after)\s+((?:\d+\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b(?:\s*(?:,|and)\s*|\s+)?)+)/i)
  if (rel) {
    let ms = 0
    for (const [, n, unit] of rel[1].matchAll(/(\d+)\s*(days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b/gi)) {
      const v = Number(n)
      const u = unit.toLowerCase()
      ms += u.startsWith('d') ? v * 24 * HOUR : u.startsWith('h') ? v * HOUR : u.startsWith('m') ? v * MINUTE : v * 1000
    }
    if (ms > 0) return now + Math.min(ms, MAX_COOLDOWN)
  }
  const abs = text.match(/(?:at|resets?|until)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/i)
  if (abs && (abs[2] || abs[3])) {
    let h = Number(abs[1]) % 24
    const m = Number(abs[2] ?? 0)
    const ap = abs[3]?.toLowerCase()
    if (ap === 'pm' && h < 12) h += 12
    if (ap === 'am' && h === 12) h = 0
    const d = new Date(now)
    d.setHours(h, m, 0, 0)
    if (d.getTime() <= now) d.setDate(d.getDate() + 1)
    return Math.min(d.getTime(), now + MAX_COOLDOWN)
  }
  return now + DEFAULT_COOLDOWN
}

interface Cooldown {
  until: number
  reason: string
}

const cooldowns = new Map<ProviderId, Cooldown>()
const listeners = new Set<() => void>()

export function markLimited(id: ProviderId, message: string, now = Date.now()): number {
  const until = parseReset(message, now)
  cooldowns.set(id, { until, reason: message.split('\n')[0].slice(0, 200) })
  listeners.forEach((fn) => fn())
  return until
}

export function clearLimit(id: ProviderId) {
  if (cooldowns.delete(id)) listeners.forEach((fn) => fn())
}

export function limitFor(id: ProviderId, now = Date.now()): Cooldown | undefined {
  const c = cooldowns.get(id)
  if (!c) return undefined
  if (c.until <= now) {
    cooldowns.delete(id)
    return undefined
  }
  return c
}

export function onLimitsChanged(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

/** "3:40 PM" for today, "Tue 9:00 AM" beyond it. */
export function formatReset(until: number, now = Date.now()): string {
  const d = new Date(until)
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  return new Date(now).toDateString() === d.toDateString() ? time : `${d.toLocaleDateString([], { weekday: 'short' })} ${time}`
}

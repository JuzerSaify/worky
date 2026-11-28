import { describe, expect, it } from 'vitest'
import { DEFAULT_COOLDOWN, classifyFailure, clearLimit, limitFor, markLimited, parseReset } from '../src/main/agent/limits'

const NOW = new Date(2026, 10, 28, 10, 0, 0).getTime() // 28 Nov 2026, 10:00 local
const MIN = 60_000

describe('classifyFailure', () => {
  it.each([
    ['Claude usage limit reached. Your limit will reset at 3pm.', 'limit'],
    ["You've hit your usage limit. Try again in 2 hours 10 minutes.", 'limit'],
    ['Error: 429 Too Many Requests', 'limit'],
    ['RESOURCE_EXHAUSTED: quota exceeded for this project', 'limit'],
    ['Error: Not logged in. Please run claude login', 'auth'],
    ['401 Unauthorized', 'auth'],
    ['Your session has expired, run `codex login`', 'auth'],
    ['getaddrinfo ENOTFOUND api.example.com', 'network'],
    ["'agy' is not recognized as an internal or external command", 'missing'],
    ['Something unexpected happened', 'unknown']
  ])('%s → %s', (text, kind) => {
    expect(classifyFailure(text)).toBe(kind)
  })
})

describe('parseReset', () => {
  it('reads relative times', () => {
    expect(parseReset('Try again in 2 hours 10 minutes.', NOW)).toBe(NOW + 130 * MIN)
    expect(parseReset('Limit resets in 45m', NOW)).toBe(NOW + 45 * MIN)
    expect(parseReset('retry after 90 seconds', NOW)).toBe(NOW + 90_000)
  })

  it('reads clock times, rolling over to tomorrow when already past', () => {
    expect(new Date(parseReset('Your limit will reset at 3pm.', NOW)).getHours()).toBe(15)
    const morning = new Date(parseReset('resets at 9:30 am', NOW))
    expect([morning.getDate(), morning.getHours(), morning.getMinutes()]).toEqual([29, 9, 30])
    expect(new Date(parseReset('available again at 17:30', NOW)).getHours()).toBe(17)
  })

  it('falls back to a default cooldown and caps long waits at a day', () => {
    expect(parseReset('usage limit reached', NOW)).toBe(NOW + DEFAULT_COOLDOWN)
    expect(parseReset('try again in 9 days', NOW)).toBe(NOW + 24 * 60 * MIN)
  })
})

describe('cooldowns', () => {
  it('pauses an agent until its reset time, then releases it', () => {
    const until = markLimited('codex', 'Try again in 20 minutes', NOW)
    expect(until).toBe(NOW + 20 * MIN)
    expect(limitFor('codex', NOW + 10 * MIN)?.until).toBe(until)
    expect(limitFor('codex', NOW + 21 * MIN)).toBeUndefined()
    markLimited('claude', 'usage limit', NOW)
    clearLimit('claude')
    expect(limitFor('claude', NOW)).toBeUndefined()
  })
})

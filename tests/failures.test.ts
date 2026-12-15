import { describe, expect, it } from 'vitest'
import { describeFailure, guessFailure } from '@shared/failures'
import { isUnresponsive, nextLook } from '@shared/screen'

describe('failure reasons', () => {
  it('uses the code when the run gives one', () => {
    expect(describeFailure('balance', 'DeepSeek 402').actions).toContain('topup')
    expect(describeFailure('no_key', '').actions).toEqual(['settings'])
  })

  it('reads older errors that have no code', () => {
    expect(guessFailure('Your DeepSeek balance is empty. Top up at platform.deepseek.com. (402)')).toBe('balance')
    expect(guessFailure('DeepSeek didn’t accept the API key. Check it in Settings → Agent.')).toBe('auth')
    expect(guessFailure('Couldn’t reach DeepSeek: fetch failed')).toBe('network')
    expect(guessFailure('DeepSeek answered 503.')).toBe('server')
    expect(guessFailure('DeepSeek is rate limiting requests right now.')).toBe('rate')
    expect(guessFailure('Something odd')).toBe('unknown')
  })
})

describe('slow and hung apps', () => {
  const at = (title: string) => ({ windows: [], active: { title, app: 'x', active: true }, elements: [], at: 0 })
  it('spots a window that is not responding', () => {
    expect(isUnresponsive(at('Untitled - Notepad (Not Responding)'))).toBe(true)
    expect(isUnresponsive(at('Untitled - Notepad'))).toBe(false)
    expect(isUnresponsive(null)).toBe(false)
  })

  it('looks again a couple of times before calling it no change', () => {
    expect(nextLook(0, { hung: false, quiet: true })).toBe(600)
    expect(nextLook(1, { hung: false, quiet: true })).toBe(1200)
    expect(nextLook(2, { hung: false, quiet: true })).toBeNull()
    expect(nextLook(0, { hung: false, quiet: false })).toBeNull()
    expect(nextLook(3, { hung: true, quiet: true })).toBe(2000)
    expect(nextLook(4, { hung: true, quiet: true })).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { formatBalance, keyHintOf, looksLikeDeepSeekKey, parseBalance } from '@shared/balance'

describe('DeepSeek balance', () => {
  it('reads DeepSeek’s balance answer', () => {
    const b = parseBalance({ is_available: true, balance_infos: [{ currency: 'CNY', total_balance: '110.00', granted_balance: '10.00', topped_up_balance: '100.00' }] })
    expect(b).toEqual({ available: true, amounts: [{ currency: 'CNY', total: 110 }] })
    expect(formatBalance(b!)).toBe('¥110.00')
  })

  it('shows several currencies and says when there is no credit', () => {
    expect(formatBalance({ available: true, amounts: [{ currency: 'USD', total: 4.2 }, { currency: 'CNY', total: 3 }] })).toBe('$4.20 and ¥3.00')
    expect(formatBalance({ available: false, amounts: [{ currency: 'USD', total: 0 }] })).toBe('no credit')
  })

  it('ignores answers it doesn’t understand', () => {
    expect(parseBalance(null)).toBeNull()
    expect(parseBalance({ balance_infos: [] })).toBeNull()
    expect(parseBalance({ is_available: false, balance_infos: [{ currency: 'USD', total_balance: 'n/a' }] })).toEqual({ available: false, amounts: [] })
  })
})

describe('spotting a copied key', () => {
  it('recognises DeepSeek keys and nothing else', () => {
    expect(looksLikeDeepSeekKey('sk-0123456789abcdef0123456789abcdef')).toBe(true)
    expect(looksLikeDeepSeekKey('  sk-0123456789abcdef0123456789abcdef\n')).toBe(true)
    expect(looksLikeDeepSeekKey('sk-short')).toBe(false)
    expect(looksLikeDeepSeekKey('my password is sk-0123456789abcdef0123456789abcdef')).toBe(false)
    expect(looksLikeDeepSeekKey('ghp_0123456789abcdef0123456789abcdef')).toBe(false)
  })

  it('shows a hint, never the key', () => {
    expect(keyHintOf('sk-0123456789abcdef0123456789abcdef')).toBe('sk-…cdef')
  })
})

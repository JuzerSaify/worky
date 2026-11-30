import { describe, expect, it } from 'vitest'
import { blockedBy, looksLikeCheckout, normalizeSite, riskOf } from '../src/main/browser/guard'

describe('browser guardrails', () => {
  it('flags clicks that buy, send or delete', () => {
    expect(riskOf('Place your order')).toBe('purchase')
    expect(riskOf('Buy now')).toBe('purchase')
    expect(riskOf('Proceed to checkout')).toBe('purchase')
    expect(riskOf('Pay $24.99')).toBe('purchase')
    expect(riskOf('Send')).toBe('send')
    expect(riskOf('Post reply')).toBe('send')
    expect(riskOf('Delete repository')).toBe('delete')
    expect(riskOf('Cancel subscription')).toBe('delete')
  })

  it('leaves ordinary clicks alone', () => {
    for (const label of ['Search', 'Next', 'Sign in', 'Add to cart', 'PayPal', 'Payment methods help', 'Submit', 'Sender details', 'Cancel']) {
      expect(riskOf(label), label).toBeNull()
    }
    expect(riskOf('Buy now ' + 'x'.repeat(100))).toBeNull() // a whole card, not a button
  })

  it('spots checkout pages', () => {
    expect(looksLikeCheckout('https://shop.example.com/checkout/step-2')).toBe(true)
    expect(looksLikeCheckout('https://example.com/x', 'Payment — Example')).toBe(true)
    expect(looksLikeCheckout('https://example.com/search?q=shoes', 'Shoes')).toBe(false)
  })

  it('blocks a site and its subdomains, however the entry was typed', () => {
    expect(normalizeSite('https://www.Facebook.com/home')).toBe('facebook.com')
    expect(normalizeSite('*.reddit.com')).toBe('reddit.com')
    const list = ['facebook.com', 'https://reddit.com/']
    expect(blockedBy('https://m.facebook.com/x', list)).toBe('facebook.com')
    expect(blockedBy('https://www.reddit.com/r/all', list)).toBe('reddit.com')
    expect(blockedBy('https://notfacebook.com/', list)).toBeNull()
    expect(blockedBy('https://facebook.com.evil.io/', list)).toBeNull()
    expect(blockedBy('about:blank', list)).toBeNull()
  })
})

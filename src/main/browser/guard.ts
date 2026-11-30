/**
 * Browser guardrails for agent actions: sites the user blocked, and clicks that spend money,
 * send something on the user's behalf or delete things. Those pause for the user's OK,
 * whichever agent is driving the browser.
 */

export type Risk = 'purchase' | 'send' | 'delete'

const RISKS: Array<[Risk, RegExp]> = [
  [
    'purchase',
    /\b(buy( now| it now)?|purchase|pay( now)?|place (my |your |the )?order|complete (my |your |the )?(order|purchase|payment|booking)|confirm (and pay|order|purchase|payment|booking)|proceed to (checkout|payment)|checkout|check out|subscribe|start (my |your )?(free )?trial|upgrade now|donate|book now|reserve now|rent now)\b/i
  ],
  ['send', /\b(send( message| email| now| invite)?|post( now| reply| comment)?|publish|tweet|reply|submit (application|review|comment|feedback)|share now)\b/i],
  ['delete', /\b(delete|remove (account|all|permanently)|close (my )?account|deactivate|cancel (my )?(subscription|membership|order|plan)|unsubscribe|transfer (money|funds)?|withdraw)\b/i]
]

export const RISK_TITLE: Record<Risk, string> = {
  purchase: 'Make a purchase',
  send: 'Send on your behalf',
  delete: 'Delete or cancel something'
}

/** What a click on an element with this label would do, if it's a step the user should OK. */
export function riskOf(label: string): Risk | null {
  const text = label.replace(/\s+/g, ' ').trim()
  // Long labels are containers (a whole card or menu), not a button: too vague to judge.
  if (!text || text.length > 80) return null
  for (const [risk, rx] of RISKS) if (rx.test(text)) return risk
  return null
}

/** Pages where pressing Enter in a form likely completes a payment. */
export function looksLikeCheckout(url: string, title = ''): boolean {
  return /\b(checkout|payment|billing|place-?order|purchase)\b/i.test(url) || /\b(checkout|payment|place (your )?order)\b/i.test(title)
}

/** "https://www.Example.com/x" or "*.example.com" → "example.com". */
export function normalizeSite(entry: string): string {
  return entry
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^\*\./, '')
    .replace(/^www\./, '')
}

export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return ''
  }
}

/** The blocked-sites entry that covers a URL (the site or any subdomain), if any. */
export function blockedBy(url: string, sites: string[]): string | null {
  const host = hostOf(url).replace(/^www\./, '')
  if (!host) return null
  for (const raw of sites) {
    const site = normalizeSite(raw)
    if (site && (host === site || host.endsWith('.' + site))) return site
  }
  return null
}

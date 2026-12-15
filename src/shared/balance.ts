/** A DeepSeek account's balance (GET /user/balance), as Worky shows it during setup. */
export interface Balance {
  /** DeepSeek's own word on whether the balance covers API calls. */
  available: boolean
  /** One entry per currency the account holds, e.g. "¥110.00" or "$4.20". */
  amounts: Array<{ currency: string; total: number }>
}

export function parseBalance(json: unknown): Balance | null {
  const j = json as { is_available?: unknown; balance_infos?: unknown }
  if (!j || typeof j !== 'object' || typeof j.is_available !== 'boolean') return null
  const infos = Array.isArray(j.balance_infos) ? j.balance_infos : []
  const amounts = infos
    .map((b: any) => ({ currency: String(b?.currency ?? '').toUpperCase(), total: Number.parseFloat(String(b?.total_balance ?? '')) }))
    .filter((b) => b.currency && Number.isFinite(b.total))
  return { available: j.is_available, amounts }
}

const SYMBOL: Record<string, string> = { USD: '$', CNY: '¥' }

/** "$4.20", "¥110.00", or "$4.20 and ¥3.00"; "no credit" when there is none. */
export function formatBalance(b: Balance): string {
  const shown = b.amounts.filter((a) => a.total > 0)
  if (!shown.length) return 'no credit'
  return shown.map((a) => `${SYMBOL[a.currency] ?? `${a.currency} `}${a.total.toFixed(2)}`).join(' and ')
}

/** Whether text is a DeepSeek API key ("sk-" and 20+ letters or digits), e.g. on the clipboard. */
export function looksLikeDeepSeekKey(text: string): boolean {
  return /^sk-[A-Za-z0-9]{20,100}$/.test(text.trim())
}

/** "sk-…a1b2": enough to recognise a key without showing it. */
export function keyHintOf(key: string): string {
  const k = key.trim()
  return k.length > 10 ? `${k.slice(0, 3)}…${k.slice(-4)}` : '…'
}

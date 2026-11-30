import { create } from 'zustand'
import type { UsageSnapshot } from '@shared/usage'

interface UsageStore {
  snap: UsageSnapshot | null
  refreshing: boolean
  apply(s: UsageSnapshot): void
  refresh(): Promise<void>
}

export const useUsage = create<UsageStore>((set) => ({
  snap: null,
  refreshing: false,
  apply: (snap) => set({ snap }),
  async refresh() {
    set({ refreshing: true })
    try {
      set({ snap: await window.worky.usage.refresh() })
    } finally {
      set({ refreshing: false })
    }
  }
}))

let subscribed = false
/** Load once and follow updates: every run adds to the ledger and may report new limits. */
export function followUsage() {
  if (subscribed) return
  subscribed = true
  void window.worky.usage.get().then((s) => useUsage.getState().apply(s))
  window.worky.usage.onChange((s) => useUsage.getState().apply(s))
}

import { create } from 'zustand'
import type { MemorySnapshot } from '@shared/memory'

interface MemoryStore {
  snap: MemorySnapshot | null
  apply(s: MemorySnapshot): void
}

export const useMemory = create<MemoryStore>((set) => ({
  snap: null,
  apply: (snap) => set({ snap })
}))

let subscribed = false
/** Load once and follow changes: agents save memories while they work. */
export function followMemory() {
  if (subscribed) return
  subscribed = true
  void window.worky.memory.list().then((s) => useMemory.getState().apply(s))
  window.worky.memory.onChange((s) => useMemory.getState().apply(s))
}

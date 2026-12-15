import { create } from 'zustand'
import type { ComputerActivity, ComputerState } from '@shared/types'

/** Live computer use: who is driving and what they did, for the Screen tab and the chat header. */
interface ComputerStore {
  state: ComputerState
  steps: ComputerActivity[]
  setState(s: ComputerState): void
  add(a: ComputerActivity): void
  clear(): void
}

export const useComputer = create<ComputerStore>((set) => ({
  state: { active: false, hotkey: '', steps: 0 },
  steps: [],
  setState: (state) => set({ state }),
  add: (a) => set((s) => ({ steps: [...s.steps, a].slice(-80) })),
  clear: () => set({ steps: [] })
}))

/**
 * Share screen: Worky reads the screen itself, as text through accessibility (DeepSeek doesn't
 * see pictures), so this starts a request about the screen in the composer, ready to finish.
 */
export async function shareScreen(prompt = 'Read my screen and '): Promise<void> {
  window.dispatchEvent(new CustomEvent('worky:attach', { detail: { attachments: [], text: prompt } }))
}

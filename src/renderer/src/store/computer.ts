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

/** Share screen: a screenshot of the user's screen goes into the composer, ready to ask about. */
export async function shareScreen(prompt?: string): Promise<void> {
  const attachment = await window.worky.computer.capture()
  window.dispatchEvent(new CustomEvent('worky:attach', { detail: { attachments: [attachment], text: prompt } }))
}

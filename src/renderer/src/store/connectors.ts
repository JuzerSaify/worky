import { create } from 'zustand'
import { CONNECTORS, type ConnectorDef, type ConnectorsSnapshot, type ConnectorState } from '@shared/connectors'

interface ConnectorsStore {
  states: Record<string, ConnectorState>
  custom: ConnectorDef[]
  loaded: boolean
  load(): Promise<void>
  apply(s: ConnectorsSnapshot): void
}

export const useConnectors = create<ConnectorsStore>((set) => ({
  states: {},
  custom: [],
  loaded: false,
  async load() {
    const s = await window.worky.connectors.list()
    set({ states: s.states, custom: s.custom, loaded: true })
  },
  apply(s) {
    set({ states: s.states, custom: s.custom, loaded: true })
  }
}))

let subscribed = false
/** Load once and follow changes from the main process (sign-ins finish while the app is in the background). */
export function followConnectors() {
  if (subscribed) return
  subscribed = true
  void useConnectors.getState().load()
  window.worky.connectors.onChange((s) => useConnectors.getState().apply(s))
}

export const allConnectors = (custom: ConnectorDef[]) => [...CONNECTORS, ...custom]

export function connectedCount(states: Record<string, ConnectorState>): number {
  return Object.values(states).filter((s) => s.status === 'connected' || s.status === 'expired').length
}

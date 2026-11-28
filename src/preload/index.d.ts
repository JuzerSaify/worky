import type { WorkyApi } from './index'

declare global {
  interface Window {
    worky: WorkyApi
  }
}

export {}

import { useEffect, useState } from 'react'

/** Layout rules that keep the chat readable at any window size. */
export const SIDEBAR_WIDTH = 268
/** The sidebar can be dragged between these widths. */
export const SIDEBAR_MIN = 220
export const SIDEBAR_MAX = 400
export const clampSidebar = (w: number) => Math.round(Math.min(SIDEBAR_MAX, Math.max(SIDEBAR_MIN, w)))
export const MIN_CHAT = 520
export const MIN_PANEL = 360

export function useWindowWidth(): number {
  const [w, setW] = useState(() => window.innerWidth)
  useEffect(() => {
    let frame = 0
    const onResize = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => setW(window.innerWidth))
    }
    window.addEventListener('resize', onResize)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', onResize)
    }
  }, [])
  return w
}

/**
 * How wide the workspace panel can be (`sidebarWidth` is 0 while the sidebar is folded): the user's width, shrunk so the chat keeps MIN_CHAT.
 * `overlay` when even a minimum panel wouldn't fit beside the chat; it then floats over it.
 */
export function panelLayout(windowWidth: number, sidebarWidth: number, wanted: number): { width: number; overlay: boolean } {
  const room = windowWidth - sidebarWidth - MIN_CHAT
  if (room < MIN_PANEL) return { width: Math.min(wanted, windowWidth - 56), overlay: true }
  return { width: Math.max(MIN_PANEL, Math.min(wanted, room)), overlay: false }
}

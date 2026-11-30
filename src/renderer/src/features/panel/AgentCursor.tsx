import { useEffect, useRef, useState } from 'react'
import { Keyboard, ChevronsDown } from '@/components/icons'
import type { CursorCommand } from '@shared/types'
import { cn } from '@/lib/utils'

interface CursorState {
  x: number
  y: number
  visible: boolean
  label: string
  mode: 'idle' | 'typing' | 'scrolling'
  ripple: number
}

/**
 * The agent's on-screen cursor. Main announces every pointer action before dispatching it,
 * so the cursor glides to the target, pulses on click, and shows typing / scrolling states.
 */
export function AgentCursor({ width, height }: { width: number; height: number }) {
  const [s, setS] = useState<CursorState>({ x: width / 2, y: height / 2, visible: false, label: 'Worky', mode: 'idle', ripple: 0 })
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const bump = () => {
      if (hideTimer.current) clearTimeout(hideTimer.current)
      hideTimer.current = setTimeout(() => setS((p) => ({ ...p, visible: false, mode: 'idle' })), 5000)
    }
    return window.worky.browser.onCursor((c: CursorCommand) => {
      setS((p) => {
        const label = c.label ?? p.label
        switch (c.action) {
          case 'move':
            return { ...p, x: c.x ?? p.x, y: c.y ?? p.y, visible: true, label, mode: 'idle' }
          case 'click':
            return { ...p, x: c.x ?? p.x, y: c.y ?? p.y, visible: true, label, mode: 'idle', ripple: p.ripple + 1 }
          case 'type':
            return { ...p, visible: true, label, mode: 'typing' }
          case 'scroll':
            return { ...p, visible: true, label, mode: 'scrolling', x: p.visible ? p.x : width / 2, y: p.visible ? p.y : height / 2 }
          case 'hide':
            return { ...p, visible: false, mode: 'idle' }
        }
      })
      bump()
    })
  }, [width, height])

  return (
    <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
      {s.ripple > 0 && (
        <span
          key={s.ripple}
          className="cursor-ripple absolute size-11 rounded-full border-2 border-brand bg-brand/15"
          style={{ left: s.x, top: s.y }}
        />
      )}
      <div
        className={cn('absolute left-0 top-0 transition-[transform,opacity] duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]', s.visible ? 'opacity-100' : 'opacity-0')}
        style={{ transform: `translate(${s.x}px, ${s.y}px)` }}
      >
        <svg width="22" height="22" viewBox="0 0 24 24" className="-ml-[3px] -mt-[2px] drop-shadow-[0_2px_4px_rgba(0,0,0,0.25)]">
          <path
            d="M4.2 2.9 19.6 9.3c.8.33.76 1.47-.06 1.75l-6.1 2.06a1 1 0 0 0-.62.6l-2.1 6.1c-.28.82-1.43.86-1.76.06L2.9 4.2c-.31-.77.53-1.6 1.3-1.3Z"
            fill="var(--brand)"
            stroke="white"
            strokeWidth="1.6"
            strokeLinejoin="round"
          />
        </svg>
        <div className={cn('-mt-1 flex w-max items-center gap-1 rounded-full bg-brand px-2 py-0.5 text-[11px] font-semibold text-brand-foreground shadow-md', s.x > width - 140 ? '-translate-x-full' : 'ml-4')}>
          {s.mode === 'typing' && <Keyboard className="size-3 animate-pulse" />}
          {s.mode === 'scrolling' && <ChevronsDown className="size-3 animate-bounce" />}
          {s.label}
        </div>
      </div>
    </div>
  )
}

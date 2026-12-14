import { useEffect, useId, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * Worky, the mascot: a small floating bot with a screen for a face. It looks at your pointer,
 * blinks, breathes, and shows what the agents are doing (thinking, working, waiting on you,
 * done, stuck), so the app feels alive without a single spinner.
 *
 * Everything that moves every frame (eye tracking) is written straight to the SVG through refs
 * with a spring, so the mascot never re-renders React while it animates.
 */

export type MascotMood = 'idle' | 'hello' | 'thinking' | 'working' | 'waiting' | 'happy' | 'sad' | 'sleepy'

/** The antenna light: the one place the mascot uses colour, and it always means something. */
const MOOD_LIGHT: Record<MascotMood, string> = {
  idle: '#6EE7B7',
  hello: '#6EE7B7',
  thinking: '#93B4FF',
  working: '#93B4FF',
  waiting: '#FBBF5A',
  happy: '#6EE7B7',
  sad: '#FB8A8A',
  sleepy: '#A1A7B3'
}

const MOOD_LABEL: Record<MascotMood, string> = {
  idle: 'Worky is here',
  hello: 'Worky says hi',
  thinking: 'Worky is thinking',
  working: 'Worky is working',
  waiting: 'Worky is waiting for you',
  happy: 'Worky is happy: the task is done',
  sad: 'Worky hit a problem',
  sleepy: 'Worky is resting'
}

// One pointer listener for every mascot on screen.
const pointer = { x: -1, y: -1, at: 0 }
let listening = 0
function onMove(e: PointerEvent) {
  pointer.x = e.clientX
  pointer.y = e.clientY
  pointer.at = performance.now()
}

const reduced = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

export interface MascotProps {
  size?: number
  mood?: MascotMood
  /** Eyes follow the pointer. */
  track?: boolean
  /** Hover and click reactions. */
  interactive?: boolean
  onPoke?: () => void
  className?: string
}

export function Mascot({ size = 96, mood = 'idle', track = true, interactive = true, onPoke, className }: MascotProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, '')
  const root = useRef<SVGSVGElement>(null)
  const eyes = useRef<SVGGElement>(null)
  const lids = useRef<SVGGElement>(null)
  const [poked, setPoked] = useState(false)
  const [hover, setHover] = useState(false)
  const shown: MascotMood = poked ? 'happy' : hover && (mood === 'idle' || mood === 'sleepy') ? 'hello' : mood

  // Eye tracking: a damped spring toward where the pointer is (or a glance around when it rests).
  useEffect(() => {
    if (!track) return
    if (listening++ === 0) window.addEventListener('pointermove', onMove, { passive: true })
    let raf = 0
    const pos = { x: 0, y: 0 }
    const vel = { x: 0, y: 0 }
    let glance = { x: 0, y: 0, until: 0 }
    const still = reduced()
    const tick = () => {
      const el = root.current
      const g = eyes.current
      if (el && g) {
        const r = el.getBoundingClientRect()
        const now = performance.now()
        let tx = 0
        let ty = 0
        const m = el.dataset.mood as MascotMood
        if (m === 'thinking') {
          tx = 3.2
          ty = -3.2
        } else if (m === 'sleepy' || m === 'sad') {
          tx = 0
          ty = m === 'sad' ? 1.5 : 0
        } else if (pointer.at && now - pointer.at < 5000) {
          const dx = pointer.x - (r.left + r.width / 2)
          const dy = pointer.y - (r.top + r.height * 0.48)
          const d = Math.hypot(dx, dy) || 1
          const reach = Math.min(1, d / 260)
          tx = (dx / d) * 4.2 * reach
          ty = (dy / d) * 3.2 * reach
        } else {
          if (now > glance.until) glance = { x: (Math.random() - 0.5) * 6, y: (Math.random() - 0.5) * 3.5, until: now + 1400 + Math.random() * 2600 }
          tx = glance.x
          ty = glance.y
        }
        if (still) {
          pos.x = tx
          pos.y = ty
        } else {
          vel.x = (vel.x + (tx - pos.x) * 0.09) * 0.74
          vel.y = (vel.y + (ty - pos.y) * 0.09) * 0.74
          pos.x += vel.x
          pos.y += vel.y
        }
        g.setAttribute('transform', `translate(${pos.x.toFixed(2)} ${pos.y.toFixed(2)})`)
      }
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      if (--listening === 0) window.removeEventListener('pointermove', onMove)
    }
  }, [track])

  // Blinks at a natural, irregular pace (sometimes twice).
  useEffect(() => {
    if (reduced()) return
    let timer: ReturnType<typeof setTimeout>
    const blink = (twice: boolean) => {
      const g = lids.current
      if (!g) return
      g.classList.add('is-blink')
      setTimeout(() => {
        g.classList.remove('is-blink')
        if (twice) setTimeout(() => blink(false), 160)
      }, 130)
    }
    const schedule = () => {
      timer = setTimeout(() => {
        blink(Math.random() < 0.22)
        schedule()
      }, 2200 + Math.random() * 3800)
    }
    schedule()
    return () => clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!poked) return
    const t = setTimeout(() => setPoked(false), 1300)
    return () => clearTimeout(t)
  }, [poked])

  const light = MOOD_LIGHT[shown]
  const eye = '#E6FFF5'
  return (
    <svg
      ref={root}
      data-mood={shown}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={MOOD_LABEL[shown]}
      className={cn('mascot shrink-0 select-none', interactive && 'cursor-pointer', hover && interactive && 'is-hover', poked && 'is-poke', className)}
      onPointerEnter={() => interactive && setHover(true)}
      onPointerLeave={() => setHover(false)}
      onClick={() => {
        if (!interactive) return
        setPoked(true)
        onPoke?.()
      }}
    >
      <defs>
        <linearGradient id={`b${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#30333a" />
          <stop offset="1" stopColor="#141519" />
        </linearGradient>
        <linearGradient id={`f${uid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#07080a" />
          <stop offset="1" stopColor="#101216" />
        </linearGradient>
        <filter id={`g${uid}`} x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="2.2" result="b" />
          <feMerge>
            <feMergeNode in="b" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <ellipse className="mascot-shadow" cx="60" cy="111" rx="25" ry="4.2" fill="currentColor" opacity="0.13" />

      <g className="mascot-body">
        {/* Antenna */}
        <g className="mascot-antenna">
          <path d="M60 25 V14" stroke="#24262c" strokeWidth="3.2" strokeLinecap="round" />
          <circle className="mascot-light-glow" cx="60" cy="10.5" r="8.5" fill={light} opacity="0.28" />
          <circle cx="60" cy="10.5" r="4.6" fill={light} style={{ transition: 'fill 400ms' }} />
        </g>

        {/* Ears */}
        <rect x="13" y="52" width="10" height="22" rx="5" fill="#1d1f24" />
        <rect x="97" y="52" width="10" height="22" rx="5" fill="#1d1f24" />

        {/* Head */}
        <g className="mascot-head">
          <rect x="19" y="24" width="82" height="74" rx="31" fill={`url(#b${uid})`} />
          <rect className="mascot-rim" x="19.5" y="24.5" width="81" height="73" rx="30.5" fill="none" stroke="#fff" strokeOpacity="0.06" />
          <path d="M33 33 C 42 27, 58 26, 68 27" stroke="#fff" strokeOpacity="0.16" strokeWidth="3" strokeLinecap="round" fill="none" />
          <rect x="29" y="38" width="62" height="46" rx="21" fill={`url(#f${uid})`} />
          <rect x="29.5" y="38.5" width="61" height="45" rx="20.5" fill="none" stroke="#fff" strokeOpacity="0.05" />

          {/* Cheeks */}
          <g className="mascot-cheeks" opacity={shown === 'happy' || shown === 'hello' ? 0.55 : 0}>
            <ellipse cx="38.5" cy="71" rx="4.5" ry="2.6" fill="#FF8FA8" />
            <ellipse cx="81.5" cy="71" rx="4.5" ry="2.6" fill="#FF8FA8" />
          </g>

          {/* Eyes: the group moves (tracking), the inner group blinks */}
          <g ref={eyes} filter={`url(#g${uid})`}>
            <g ref={lids} className="mascot-lids">
              <Eyes mood={shown} color={eye} />
            </g>
          </g>

          <Mouth mood={shown} color={eye} />
        </g>

        {shown === 'thinking' && (
          <g className="mascot-dots" fill="currentColor">
            <circle cx="96" cy="20" r="2.4" />
            <circle cx="104" cy="14" r="2.9" />
            <circle cx="113" cy="7" r="3.4" />
          </g>
        )}
        {shown === 'sleepy' && (
          <text className="mascot-zz" x="94" y="22" fontSize="13" fontWeight="700" fill="currentColor" fontFamily="inherit">
            z
          </text>
        )}
        {shown === 'waiting' && (
          <text className="mascot-ask" x="98" y="26" fontSize="18" fontWeight="700" fill="#FBBF5A" fontFamily="inherit">
            ?
          </text>
        )}
      </g>
    </svg>
  )
}

function Eyes({ mood, color }: { mood: MascotMood; color: string }) {
  const L = 48
  const R = 72
  const Y = 59
  if (mood === 'happy' || mood === 'hello')
    return (
      <g stroke={color} strokeWidth="3.6" strokeLinecap="round" fill="none">
        <path d={`M${L - 6} ${Y + 2} Q ${L} ${Y - 6} ${L + 6} ${Y + 2}`} />
        {mood === 'hello' ? (
          <rect x={R - 5.5} y={Y - 8} width="11" height="16" rx="5.5" fill={color} stroke="none" />
        ) : (
          <path d={`M${R - 6} ${Y + 2} Q ${R} ${Y - 6} ${R + 6} ${Y + 2}`} />
        )}
      </g>
    )
  if (mood === 'sleepy')
    return (
      <g stroke={color} strokeWidth="3.2" strokeLinecap="round" fill="none" opacity="0.85">
        <path d={`M${L - 6} ${Y + 1} Q ${L} ${Y + 4} ${L + 6} ${Y + 1}`} />
        <path d={`M${R - 6} ${Y + 1} Q ${R} ${Y + 4} ${R + 6} ${Y + 1}`} />
      </g>
    )
  const h = mood === 'working' ? 12 : mood === 'sad' ? 11 : mood === 'waiting' ? 17 : 16
  const y = Y - h / 2 + (mood === 'sad' ? 2 : 0)
  return (
    <g fill={color}>
      <rect x={L - 5.5} y={y} width="11" height={h} rx="5.5" />
      <rect x={R - 5.5} y={y} width="11" height={h} rx="5.5" />
      {mood === 'sad' && (
        <g stroke={color} strokeWidth="2.4" strokeLinecap="round">
          <path d={`M${L - 7} ${Y - 9} L ${L + 5} ${Y - 12}`} />
          <path d={`M${R + 7} ${Y - 9} L ${R - 5} ${Y - 12}`} />
        </g>
      )}
      {mood === 'waiting' && <path d={`M${R - 7} ${Y - 14} Q ${R} ${Y - 18} ${R + 7} ${Y - 13}`} stroke={color} strokeWidth="2.4" strokeLinecap="round" fill="none" />}
      {/* Catchlights */}
      <circle cx={L + 2} cy={y + 4} r="1.6" fill="#07080a" opacity="0.35" />
      <circle cx={R + 2} cy={y + 4} r="1.6" fill="#07080a" opacity="0.35" />
    </g>
  )
}

function Mouth({ mood, color }: { mood: MascotMood; color: string }) {
  const common = { stroke: color, strokeWidth: 2.6, strokeLinecap: 'round' as const, fill: 'none', style: { transition: 'd 300ms' } }
  switch (mood) {
    case 'happy':
    case 'hello':
      return <path d="M53 72 Q 60 80.5 67 72 Z" fill={color} stroke={color} strokeWidth="1.5" strokeLinejoin="round" />
    case 'working':
      return <path d="M56 74.5 H 64" {...common} />
    case 'thinking':
      return <circle cx="63.5" cy="74.5" r="2.3" fill={color} />
    case 'sleepy':
      return <ellipse cx="60" cy="75" rx="2.2" ry="1.8" fill={color} opacity="0.8" />
    case 'waiting':
      return <path d="M55 75 Q 59 73.5 65 74" {...common} />
    case 'sad':
      return <path d="M54 77 Q 60 72 66 77" {...common} />
    default:
      return <path d="M54 72.5 Q 60 77.5 66 72.5" {...common} />
  }
}

/** A speech bubble beside the mascot; new text types itself out. */
export function MascotBubble({ text, className }: { text: string; className?: string }) {
  const [shown, setShown] = useState(text)
  useEffect(() => {
    if (reduced()) return setShown(text)
    let i = 0
    setShown('')
    const id = setInterval(() => {
      i += Math.max(1, Math.round(text.length / 60))
      setShown(text.slice(0, i))
      if (i >= text.length) clearInterval(id)
    }, 16)
    return () => clearInterval(id)
  }, [text])
  return (
    <div className={cn('mascot-bubble relative rounded-2xl border bg-card px-3.5 py-2 text-[13.5px] leading-snug shadow-sm', className)} aria-live="polite">
      <span className="invisible block" aria-hidden>
        {text}
      </span>
      <span className="absolute inset-0 px-3.5 py-2">{shown}</span>
    </div>
  )
}

import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { cn } from '@/lib/utils'

/**
 * Worky, the mascot: a drop of ink with two eyes. One flat shape in the brand's ink (it inverts in
 * dark mode), no gradients, no face screen, no emoji. Its personality is all motion: it breathes,
 * leans toward your pointer with a little depth (eyes move more than the body), blinks, squashes
 * and stretches when it hops, and uses two small hands to wave, type, cheer and think. The only
 * colour is a status dot that says what the agents are doing.
 *
 * Every frame runs through one spring rig that writes straight to the SVG, so React never
 * re-renders while it moves. Bots use the same character in their own colour and body shape.
 */

export type MascotMood = 'idle' | 'hello' | 'thinking' | 'working' | 'waiting' | 'happy' | 'sad' | 'sleepy'
export type MascotLook = 'pebble' | 'block' | 'capsule' | 'dome'
export const MASCOT_LOOKS: MascotLook[] = ['pebble', 'block', 'capsule', 'dome']

const STATUS: Record<MascotMood, string> = {
  idle: '#34D399',
  hello: '#34D399',
  thinking: '#60A5FA',
  working: '#60A5FA',
  waiting: '#F59E0B',
  happy: '#34D399',
  sad: '#F87171',
  sleepy: '#A3A3A3'
}

const LABEL: Record<MascotMood, string> = {
  idle: 'Worky is here',
  hello: 'Worky says hi',
  thinking: 'Worky is thinking',
  working: 'Worky is working',
  waiting: 'Worky is waiting for you',
  happy: 'Worky is happy: the task is done',
  sad: 'Worky hit a problem',
  sleepy: 'Worky is resting'
}

/** Each body shape and where its face sits on it. Bottom of every body is y = 100. */
interface Shape {
  body: string
  eyeY: number
  eyeDX: number
  eyeW: number
  eyeH: number
  mouthY: number
  dot: [number, number]
  shine: string
}
/** Moods worth a status dot: something is happening, or something needs you. */
const NEWS = new Set<MascotMood>(['working', 'thinking', 'waiting', 'sad'])

const SHAPES: Record<MascotLook, Shape> = {
  pebble: {
    body: 'M60 30C82 30 95 50 95 72C95 91 80 100 60 100C40 100 25 91 25 72C25 50 38 30 60 30Z',
    eyeY: 64,
    eyeDX: 12,
    eyeW: 9,
    eyeH: 14,
    mouthY: 81,
    dot: [85, 41],
    shine: 'M37 52C39 45 44 39 51 36'
  },
  block: {
    body: 'M48 34H72C86 34 94 42 94 56V80C94 93 86 100 72 100H48C34 100 26 93 26 80V56C26 42 34 34 48 34Z',
    eyeY: 64,
    eyeDX: 13,
    eyeW: 9,
    eyeH: 13,
    mouthY: 81,
    dot: [88, 40],
    shine: 'M33 53C33 46 37 41 44 40'
  },
  capsule: {
    body: 'M60 24C76 24 88 36 88 52V72C88 88 76 100 60 100C44 100 32 88 32 72V52C32 36 44 24 60 24Z',
    eyeY: 59,
    eyeDX: 10.5,
    eyeW: 8,
    eyeH: 13,
    mouthY: 76,
    dot: [82, 33],
    shine: 'M39 46C40 38 45 32 52 30'
  },
  dome: {
    body: 'M26 92V68C26 47 41 32 60 32C79 32 94 47 94 68V92C94 97 91 100 86 100H34C29 100 26 97 26 92Z',
    eyeY: 65,
    eyeDX: 13,
    eyeW: 9.5,
    eyeH: 12,
    mouthY: 82,
    dot: [86, 43],
    shine: 'M33 60C34 51 40 43 48 39'
  }
}

type Hands = 'none' | 'wave' | 'cheer' | 'type' | 'chin' | 'raise' | 'low'
type Gaze = 'follow' | 'scan' | [number, number]

/** What each mood looks like: eyes, mouth, posture, breathing and hands. */
interface Pose {
  open: number
  arc: number
  scale: number
  worry: number
  squint: number
  mouth: number
  curve: number
  mw: number
  mo: number
  tilt: number
  amp: number
  speed: number
  hands: Hands
  gaze: Gaze
}
const POSES: Record<MascotMood, Pose> = {
  idle: { open: 1, arc: 0, scale: 1, worry: 0, squint: 0, mouth: 0, curve: 0.6, mw: 4, mo: 0, tilt: 0, amp: 2.2, speed: 1.7, hands: 'none', gaze: 'follow' },
  hello: { open: 1, arc: 1, scale: 1, worry: 0, squint: 0, mouth: 1, curve: 1, mw: 5.5, mo: 0.55, tilt: -4, amp: 2.4, speed: 2.2, hands: 'wave', gaze: 'follow' },
  thinking: { open: 0.95, arc: 0, scale: 0.94, worry: 0, squint: 0.5, mouth: 1, curve: -0.15, mw: 2.6, mo: 0, tilt: 7, amp: 1.5, speed: 1.3, hands: 'chin', gaze: [5, -4] },
  working: { open: 0.66, arc: 0, scale: 1, worry: 0, squint: 0, mouth: 0, curve: 0, mw: 3, mo: 0, tilt: 0, amp: 1.1, speed: 3.4, hands: 'type', gaze: 'scan' },
  waiting: { open: 1.1, arc: 0, scale: 1.08, worry: 0, squint: 0, mouth: 1, curve: 0, mw: 2.2, mo: 0.55, tilt: -3, amp: 2.6, speed: 2.6, hands: 'raise', gaze: 'follow' },
  happy: { open: 1, arc: 1, scale: 1, worry: 0, squint: 0, mouth: 1, curve: 1, mw: 6.5, mo: 1, tilt: 0, amp: 3, speed: 3, hands: 'cheer', gaze: 'follow' },
  sad: { open: 0.78, arc: 0, scale: 0.94, worry: 1, squint: 0, mouth: 1, curve: -0.9, mw: 4.5, mo: 0, tilt: -6, amp: 1.1, speed: 1, hands: 'low', gaze: [0, 3] },
  sleepy: { open: 0.1, arc: 0, scale: 1, worry: 0, squint: 0, mouth: 1, curve: 0, mw: 1.8, mo: 0.7, tilt: 9, amp: 1.5, speed: 0.75, hands: 'none', gaze: [0, 2] }
}

// One pointer listener for every mascot on screen.
const pointer = { x: -1, y: -1, at: 0 }
let listening = 0
function onMove(e: PointerEvent) {
  pointer.x = e.clientX
  pointer.y = e.clientY
  pointer.at = performance.now()
}

const reducedMotion = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches

/** A damped spring on one number. */
class Spring {
  v = 0
  constructor(
    public x: number,
    private k = 170,
    private c = 18
  ) {}
  to(target: number, dt: number) {
    const a = this.k * (target - this.x) - this.c * this.v
    this.v += a * dt
    this.x += this.v * dt
    return this.x
  }
  snap(target: number) {
    this.x = target
    this.v = 0
    return target
  }
}

const f = (n: number) => n.toFixed(2)

export interface MascotProps {
  size?: number
  mood?: MascotMood
  look?: MascotLook
  /** A bot's colour (hue 0–360); the default is Worky's ink. */
  hue?: number
  /** Follows the pointer with its eyes and body. */
  track?: boolean
  /** Hover and click reactions. */
  interactive?: boolean
  /** Draw one still frame: for avatars in lists. */
  still?: boolean
  onPoke?: () => void
  className?: string
}

export function Mascot({ size = 96, mood = 'idle', look = 'pebble', hue, track = true, interactive = true, still = false, onPoke, className }: MascotProps) {
  const root = useRef<SVGSVGElement>(null)
  const char = useRef<SVGGElement>(null)
  const shadow = useRef<SVGEllipseElement>(null)
  const face = useRef<SVGGElement>(null)
  const shine = useRef<SVGPathElement>(null)
  const eyeL = useRef<SVGRectElement>(null)
  const eyeR = useRef<SVGRectElement>(null)
  const arcs = useRef<SVGGElement>(null)
  const arcL = useRef<SVGPathElement>(null)
  const arcR = useRef<SVGPathElement>(null)
  const eyes = useRef<SVGGElement>(null)
  const mouth = useRef<SVGPathElement>(null)
  const handL = useRef<SVGCircleElement>(null)
  const handR = useRef<SVGCircleElement>(null)
  const pokes = useRef<number[]>([])
  const impulse = useRef<{ hop: number; squash: number; spin: number; surprise: number }>({ hop: 0, squash: 0, spin: 0, surprise: 0 })
  const pressed = useRef(false)
  const [hover, setHover] = useState(false)
  const [poked, setPoked] = useState(false)

  const shown: MascotMood = poked ? 'happy' : hover && (mood === 'idle' || mood === 'sleepy') ? 'hello' : mood
  const moodRef = useRef(shown)
  moodRef.current = shown
  const shape = SHAPES[look]
  const detail = size >= 40
  /** Below 40px it's an avatar: cropped to the body, no shadow, no hands. */
  const compact = !detail
  /** Hands only where there's room to read them as hands; on a 58px tile they're stray dots. */
  const hands = size >= 72

  // A small hop whenever the mood changes, so the change reads.
  useEffect(() => {
    impulse.current.hop -= 55
  }, [shown])

  useEffect(() => {
    if (!poked) return
    const t = setTimeout(() => setPoked(false), 1300)
    return () => clearTimeout(t)
  }, [poked])

  useLayoutEffect(() => {
    const el = root.current
    if (!el) return
    const calm = still || reducedMotion()
    const s = {
      lx: new Spring(0, 120, 16),
      ly: new Spring(0, 120, 16),
      tilt: new Spring(0, 90, 12),
      shift: new Spring(0, 90, 14),
      hop: new Spring(0, 260, 13),
      squash: new Spring(0, 300, 14),
      spin: new Spring(0, 60, 9),
      scale: new Spring(1, 220, 16),
      open: new Spring(1, 260, 22),
      arc: new Spring(0, 200, 20),
      worry: new Spring(0, 160, 18),
      squint: new Spring(0, 160, 18),
      mouth: new Spring(0, 180, 20),
      curve: new Spring(0.6, 180, 20),
      mw: new Spring(4, 180, 20),
      mo: new Spring(0, 200, 20),
      hlx: new Spring(18, 200, 18),
      hly: new Spring(84, 200, 18),
      hls: new Spring(0, 260, 20),
      hrx: new Spring(102, 200, 18),
      hry: new Spring(84, 200, 18),
      hrs: new Spring(0, 260, 20)
    }
    let glance = { x: 0, y: 0, until: 0 }
    let nextBlink = performance.now() + 1500 + Math.random() * 2500
    let blinkAt = -1
    let doubleBlink = false
    let nextIdle = performance.now() + 9000 + Math.random() * 6000
    let last = performance.now()
    const t0 = last
    let raf = 0
    let visible = true

    const frame = (now: number, snap: boolean) => {
      const dt = Math.min(1 / 30, Math.max(0.001, (now - last) / 1000))
      last = now
      const t = (now - t0) / 1000
      const m = moodRef.current
      const p = POSES[m]
      const go = (sp: Spring, target: number) => (snap ? sp.snap(target) : sp.to(target, dt))
      const r = el.getBoundingClientRect()
      const imp = impulse.current

      // Where to look.
      let tx = 0
      let ty = 0
      let near = 0
      const fresh = track && pointer.at > 0 && now - pointer.at < 4500
      if (Array.isArray(p.gaze)) {
        ;[tx, ty] = p.gaze
      } else if (p.gaze === 'scan') {
        tx = Math.sin(t * 2.1) * 4.5
        ty = 1.5
      } else if (fresh) {
        const dx = pointer.x - (r.left + r.width / 2)
        const dy = pointer.y - (r.top + r.height * 0.55)
        const d = Math.hypot(dx, dy) || 1
        const reach = Math.min(1, d / (r.width * 2.2 + 120))
        tx = (dx / d) * 5.5 * reach
        ty = (dy / d) * 3.8 * reach
        near = Math.max(0, 1 - d / (r.width * 1.6 + 60))
      } else if (!snap) {
        if (now > glance.until) glance = { x: (Math.random() - 0.5) * 8, y: (Math.random() - 0.5) * 4, until: now + 1200 + Math.random() * 2800 }
        tx = glance.x
        ty = glance.y
      }
      const lx = go(s.lx, tx)
      const ly = go(s.ly, ty)

      // Idle life: now and then a hop, a stretch or a long look around.
      if (!snap && m === 'idle' && !fresh && now > nextIdle) {
        const pick = Math.random()
        if (pick < 0.35) imp.hop -= 70
        else if (pick < 0.65) imp.squash += 3.5
        else glance = { x: (Math.random() < 0.5 ? -1 : 1) * 6, y: -2, until: now + 1600 }
        nextIdle = now + 9000 + Math.random() * 7000
      }

      // Impulses: pokes and mood changes push the springs, which then settle by themselves.
      if (imp.hop) {
        s.hop.v += imp.hop
        imp.hop = 0
      }
      if (imp.squash) {
        s.squash.v += imp.squash
        imp.squash = 0
      }
      if (imp.spin) {
        s.spin.x -= imp.spin
        imp.spin = 0
      }
      const hop = go(s.hop, 0)
      const press = pressed.current ? -0.12 : 0
      const sq = go(s.squash, press)
      const spin = go(s.spin, 0)
      if (Math.abs(spin) < 0.05 && Math.abs(s.spin.v) < 0.05) s.spin.snap(0)

      // Breathing and posture.
      const bob = calm ? 0 : Math.sin(t * p.speed * Math.PI) * p.amp
      const breathe = calm ? 0 : Math.sin(t * p.speed * Math.PI + Math.PI / 2) * 0.012
      const stretch = Math.max(-0.14, Math.min(0.14, -s.hop.v * 0.0011))
      const sy = 1 + breathe + stretch + sq
      const sx = 1 - (sy - 1) * 0.65
      const tilt = go(s.tilt, p.tilt + lx * 1.1)
      const shift = go(s.shift, lx * 0.45)
      const y = bob + hop
      char.current?.setAttribute(
        'transform',
        `translate(${f(shift)} ${f(y)}) rotate(${f(tilt)} 60 100) rotate(${f(spin)} 60 66) translate(60 100) scale(${f(sx)} ${f(sy)}) translate(-60 -100)`
      )
      const lift = Math.max(0, -y)
      shadow.current?.setAttribute('transform', `translate(60 108) scale(${f(1 - lift * 0.014)} 1) translate(-60 -108)`)
      shadow.current?.setAttribute('opacity', f(0.14 - lift * 0.004))

      // Depth: the face moves more than the body, the shine moves the other way.
      face.current?.setAttribute('transform', `translate(${f(lx * 0.55)} ${f(ly * 0.55)})`)
      eyes.current?.setAttribute('transform', `translate(${f(lx * 0.45)} ${f(ly * 0.45)})`)
      shine.current?.setAttribute('transform', `translate(${f(-lx * 0.3)} ${f(-ly * 0.3)})`)

      // Blinks, irregular and sometimes twice.
      let blink = 1
      if (!calm) {
        if (blinkAt < 0 && now > nextBlink && m !== 'sleepy') {
          blinkAt = now
          doubleBlink = Math.random() < 0.2
        }
        if (blinkAt >= 0) {
          const k = (now - blinkAt) / 140
          blink = k < 0.5 ? 1 - k * 1.84 : k < 1 ? 0.08 + (k - 0.5) * 1.84 : 1
          if (k >= 1) {
            blinkAt = doubleBlink ? now + 70 : -1
            if (doubleBlink) doubleBlink = false
            else nextBlink = now + 2200 + Math.random() * 3800
          }
        }
      }

      // Eyes.
      if (imp.surprise > now) blink = Math.max(blink, 1)
      const surprise = imp.surprise > now ? 0.3 : 0
      const scale = go(s.scale, p.scale + near * 0.06 + surprise)
      const open = go(s.open, p.open)
      const arc = go(s.arc, p.arc)
      const worry = go(s.worry, p.worry)
      const squint = go(s.squint, p.squint)
      const w = shape.eyeW * scale
      const h = Math.max(1.6, shape.eyeH * open * blink * scale)
      const placeEye = (node: SVGRectElement | null, cx: number, hh: number, rot: number) => {
        if (!node) return
        node.setAttribute('x', f(cx - w / 2))
        node.setAttribute('y', f(shape.eyeY - hh / 2))
        node.setAttribute('width', f(w))
        node.setAttribute('height', f(hh))
        node.setAttribute('rx', f(Math.min(w, hh) / 2))
        node.setAttribute('transform', `rotate(${f(rot)} ${f(cx)} ${shape.eyeY})`)
        node.setAttribute('opacity', f(1 - arc))
      }
      const L = 60 - shape.eyeDX
      const R = 60 + shape.eyeDX
      placeEye(eyeL.current, L, Math.max(1.6, h * (1 - squint)), worry * 14)
      placeEye(eyeR.current, R, h, -worry * 14)
      arcs.current?.setAttribute('opacity', f(arc))
      const arcPath = (cx: number) => `M${f(cx - w * 0.72)} ${f(shape.eyeY + 2.5)}Q${f(cx)} ${f(shape.eyeY - 6 * scale)} ${f(cx + w * 0.72)} ${f(shape.eyeY + 2.5)}`
      arcL.current?.setAttribute('d', arcPath(L))
      arcR.current?.setAttribute('d', arcPath(R))

      // Mouth: one path that morphs between a smile, a line, an "o" and a frown.
      const mOp = go(s.mouth, p.mouth)
      const c = go(s.curve, p.curve)
      const mw = go(s.mw, p.mw)
      const mo = go(s.mo, p.mo)
      const my = shape.mouthY
      mouth.current?.setAttribute('d', `M${f(60 - mw)} ${my}Q60 ${f(my + c * 4)} ${f(60 + mw)} ${my}Q60 ${f(my + c * 4 + mo * 7.5)} ${f(60 - mw)} ${my}Z`)
      mouth.current?.setAttribute('opacity', f(Math.max(0, Math.min(1, mOp))))

      // Hands: hidden at rest, they pop out for gestures.
      if (hands) {
        let L1: [number, number, number] = [18, 86, 0]
        let R1: [number, number, number] = [102, 86, 0]
        switch (p.hands) {
          case 'wave':
            L1 = [19, 88, 1]
            R1 = [101 + Math.sin(t * 9) * 4, 54 + Math.cos(t * 9) * 1.5, 1]
            break
          case 'cheer': {
            const b = Math.abs(Math.sin(t * 6)) * 5
            L1 = [20, 50 - b, 1]
            R1 = [100, 50 - b, 1]
            break
          }
          case 'type':
            L1 = [47, 99 - Math.max(0, Math.sin(t * 15)) * 3.5, 1]
            R1 = [73, 99 - Math.max(0, Math.sin(t * 15 + Math.PI)) * 3.5, 1]
            break
          case 'chin':
            // A hand on its side, tapping while it thinks (inside the body it read as a stray ring).
            R1 = [96, 82 + Math.sin(t * 3.2) * 1.6, 1]
            break
          case 'raise':
            R1 = [101, 58 + Math.sin(t * 4.5) * 1.8, 1]
            break
          case 'low':
            L1 = [22, 95, 0.9]
            R1 = [98, 95, 0.9]
            break
        }
        const placeHand = (node: SVGCircleElement | null, x: number, yy: number, sc: number) => {
          if (!node) return
          node.setAttribute('cx', f(x))
          node.setAttribute('cy', f(yy))
          node.setAttribute('r', f(Math.max(0, 5.4 * sc)))
        }
        placeHand(handL.current, go(s.hlx, L1[0]), go(s.hly, L1[1]), Math.max(0, go(s.hls, L1[2])))
        placeHand(handR.current, go(s.hrx, R1[0]), go(s.hry, R1[1]), Math.max(0, go(s.hrs, R1[2])))
      }
    }

    const loop = (now: number) => {
      if (!visible) {
        raf = 0
        return
      }
      frame(now, false)
      raf = requestAnimationFrame(loop)
    }

    frame(performance.now(), true)
    if (calm) {
      // Still: one frame now, and again when the mood changes (the effect below re-runs).
      return
    }
    if (track && listening++ === 0) window.addEventListener('pointermove', onMove, { passive: true })
    const io = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting
      if (visible && !raf) {
        last = performance.now()
        raf = requestAnimationFrame(loop)
      }
    })
    io.observe(el)
    raf = requestAnimationFrame(loop)
    return () => {
      cancelAnimationFrame(raf)
      io.disconnect()
      if (track && --listening === 0) window.removeEventListener('pointermove', onMove)
    }
    // A still mascot redraws when its mood changes; a moving one reads the mood from a ref.
  }, [track, still, look, detail, hands, shape, still ? shown : null])

  const poke = () => {
    if (!interactive) return
    const now = performance.now()
    pokes.current = [...pokes.current.filter((p) => now - p < 2000), now]
    impulse.current.hop -= 120
    impulse.current.surprise = now + 260
    // Four quick pokes: a spin.
    if (pokes.current.length >= 4) {
      impulse.current.spin += 360
      pokes.current = []
    }
    setPoked(true)
    onPoke?.()
  }

  const [dx, dy] = shape.dot
  const hued = hue !== undefined
  return (
    <svg
      ref={root}
      data-mood={shown}
      width={size}
      height={size}
      viewBox={compact ? '19 19 82 82' : '0 0 120 120'}
      role="img"
      aria-label={LABEL[shown]}
      style={hued ? ({ '--bot-h': hue } as React.CSSProperties) : undefined}
      className={cn('mascot shrink-0 overflow-visible select-none', hued && 'mascot-hued', interactive && 'cursor-pointer', className)}
      onPointerEnter={() => interactive && setHover(true)}
      onPointerLeave={() => {
        setHover(false)
        pressed.current = false
      }}
      onPointerDown={() => {
        if (interactive) pressed.current = true
      }}
      onPointerUp={() => {
        pressed.current = false
      }}
      onClick={poke}
    >
      {!compact && <ellipse ref={shadow} cx="60" cy="108" rx="25" ry="3.6" fill="currentColor" opacity="0.14" />}
      <g ref={char}>
        <path d={shape.body} fill="var(--m-body)" />
        <path ref={shine} d={shape.shine} stroke="var(--m-eye)" strokeOpacity="0.16" strokeWidth="3.2" strokeLinecap="round" fill="none" />
        <g ref={face}>
          <g ref={eyes} fill="var(--m-eye)">
            <rect ref={eyeL} />
            <rect ref={eyeR} />
            <g ref={arcs} stroke="var(--m-eye)" strokeWidth="3.4" strokeLinecap="round" fill="none" opacity="0">
              <path ref={arcL} />
              <path ref={arcR} />
            </g>
          </g>
          <path ref={mouth} fill="var(--m-eye)" stroke="var(--m-eye)" strokeWidth="2.4" strokeLinejoin="round" opacity="0" />
        </g>
        {/* Status: the only colour, and it always means something. */}
        {NEWS.has(shown) && (
          <g className="m-status">
            {NEWS.has(shown) && shown !== 'sad' && detail && <circle className="m-ring" cx={dx} cy={dy} r="4.6" fill="none" stroke={STATUS[shown]} strokeWidth="2" />}
            <circle cx={dx} cy={dy} r={compact ? 6 : 4.6} fill={STATUS[shown]} stroke="var(--m-eye)" strokeWidth="2.2" style={{ transition: 'fill 400ms' }} />
          </g>
        )}
        {hands && (
          <>
            <circle ref={handL} r="0" fill="var(--m-body)" stroke="var(--m-eye)" strokeWidth="2.2" />
            <circle ref={handR} r="0" fill="var(--m-body)" stroke="var(--m-eye)" strokeWidth="2.2" />
          </>
        )}
      </g>

      {detail && shown === 'thinking' && (
        <g className="m-dots" fill="currentColor">
          <circle cx="95" cy="24" r="2.2" />
          <circle cx="103" cy="17" r="2.8" />
          <circle cx="112" cy="9" r="3.4" />
        </g>
      )}
      {detail && shown === 'sleepy' && (
        <g className="m-zz" fill="currentColor" fontFamily="inherit" fontWeight="700">
          <text x="92" y="28" fontSize="12">
            z
          </text>
          <text x="101" y="17" fontSize="9">
            z
          </text>
        </g>
      )}
      {detail && shown === 'happy' && (
        <g className="m-sparks" fill="currentColor">
          <path d="M18 34l1.6 4.4L24 40l-4.4 1.6L18 46l-1.6-4.4L12 40l4.4-1.6z" />
          <path d="M101 22l1.2 3.3 3.3 1.2-3.3 1.2-1.2 3.3-1.2-3.3-3.3-1.2 3.3-1.2z" />
          <path d="M108 52l1 2.6 2.6 1-2.6 1-1 2.6-1-2.6-2.6-1 2.6-1z" />
        </g>
      )}
    </svg>
  )
}

/** A speech bubble beside the mascot; new text types itself out. */
export function MascotBubble({ text, className }: { text: string; className?: string }) {
  const [shown, setShown] = useState(text)
  useEffect(() => {
    if (reducedMotion()) return setShown(text)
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

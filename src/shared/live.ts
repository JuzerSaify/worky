import { DESKTOP_RISK } from './computer'
import type { ScreenElement, ScreenState } from './screen'

/**
 * The pure parts of live computer use, kept free of Electron so they are unit-tested: when an app
 * has finished reacting, finding a control again after the screen changed, telling the user's own
 * mouse and keyboard from Worky's, Esc twice to stop, and which clicks pause before they happen.
 */

/** A cheap fingerprint of what the screen shows: the windows, and every control's role, name, value and state. */
export function screenSignature(s: ScreenState | null): string {
  if (!s) return ''
  const wins = s.windows.map((w) => `${w.active ? '*' : ''}${w.title}`).join('|')
  const els = s.elements ? s.elements.map((e) => `${e.role}:${e.name}:${e.value ?? ''}:${e.enabled ? 1 : 0}${e.focused ? 'f' : ''}`).join('\n') : 'none'
  return `${wins}\n${els}`
}

export interface SettleState {
  /** ms since the action. */
  elapsed: number
  /** The screen differs from before the action. */
  changed: boolean
  /** Two reads in a row came back the same. */
  stable: boolean
  /** The app says it isn't responding. */
  hung: boolean
  /** How long to wait for a first reaction before calling it "no change". */
  quietMs: number
}

/**
 * How long until the next look after an action, or null to report now. Worky reports as soon as
 * the app has reacted and settled, instead of sleeping a fixed time: a fast app answers in a few
 * hundred ms, a slow one still gets its time, a hung one up to 8 s.
 */
export function nextPoll(s: SettleState): number | null {
  if (s.hung) return s.elapsed < 8_000 ? 500 : null
  if (!s.changed) return s.elapsed < s.quietMs ? 90 : null
  if (s.stable) return null
  // Still changing (a dialog drawing in, a list filling): a little longer, then report anyway.
  return s.elapsed < s.quietMs + 2_500 ? 90 : null
}

/**
 * Live: whether a request deserves a short think before its first step. One quick action ("scroll
 * down", "click Save") goes at once; a request with several parts, or a goal to work out, gets a
 * plan first, so the first moves are the right ones instead of corrections.
 */
export function wantsPlan(request: string): boolean {
  // The request's own words: the screen that comes with it starts after a blank line.
  const words = request.split(/\n\s*\n/)[0].trim()
  const count = words.split(/\s+/).filter(Boolean).length
  if (count >= 14) return true
  return count >= 5 && /\b(then|after that|afterwards|and also|each|every|all (the|my|of)|until|unless|if|compare|find out|figure out|organi[sz]e|clean up|set up)\b|[,;]/i.test(words)
}

/**
 * A control by its name, for a click or fill that names its target instead of giving an id: one
 * exact match (case and spacing aside), else the one exact match that can be used, else the only
 * control whose name contains it. Several equally good matches come back to choose from.
 */
export function pickByName<T extends ScreenElement>(elements: T[], wanted: string): { el?: T; several?: T[] } {
  const norm = (s: string) => s.replace(/[\s\u00a0]+/g, ' ').replace(/[.…:]+$/, '').trim().toLowerCase()
  const w = norm(wanted)
  if (!w) return {}
  const usable = (e: T) => e.enabled !== false && e.width > 0 && e.height > 0
  const exact = elements.filter((e) => norm(e.name) === w)
  if (exact.length === 1) return { el: exact[0] }
  if (exact.length > 1) {
    const ok = exact.filter(usable)
    return ok.length === 1 ? { el: ok[0] } : { several: ok.length ? ok : exact }
  }
  const part = elements.filter((e) => e.name && norm(e.name).includes(w) && usable(e))
  if (part.length === 1) return { el: part[0] }
  return part.length ? { several: part } : {}
}

/** How long Worky waits for a first reaction, by action. */
export const QUIET_MS = { click: 1_100, fill: 700, type: 600, key: 800, scroll: 600, open: 4_500, focus: 900, wait: 0 } as const

/**
 * Find a control again after the screen changed under its id: the same role and name, or the same
 * name if only one control has it. Null when it's gone or ambiguous.
 */
export function refind<T extends ScreenElement>(lost: Pick<ScreenElement, 'role' | 'name'>, elements: T[] | null): T | null {
  if (!elements || !lost.name.trim()) return null
  const name = lost.name.trim().toLowerCase()
  const same = elements.filter((e) => e.role === lost.role && e.name.trim().toLowerCase() === name)
  if (same.length === 1) return same[0]
  const named = elements.filter((e) => e.name.trim().toLowerCase() === name)
  return named.length === 1 ? named[0] : null
}

/** Whether a field now holds what Worky put in it (apps may trim, reformat or mask it). */
export function valueTook(value: string | undefined, wanted: string): boolean {
  const v = (value ?? '').replace(/\s+/g, ' ').trim().toLowerCase()
  const w = wanted.replace(/\s+/g, ' ').trim().toLowerCase()
  if (!w) return v === ''
  if (v.includes(w)) return true
  // A masked password field shows dots of the same length.
  return /^[•*●]+$/.test(v) && v.length === w.length
}

// ── the user's own input wins ──

export interface Presence {
  /** Where the cursor is now, and where Worky last put it. */
  cursor: { x: number; y: number }
  expected: { x: number; y: number } | null
  /** Seconds since the last input from anyone (the OS doesn't tell whose). */
  idleSeconds: number
  /** ms since Worky last sent input of its own. */
  sinceOwnInput: number
}

/**
 * Whether the person is using the mouse or keyboard right now. The mouse: the cursor isn't where
 * Worky left it. The keyboard: there was input in the last second while Worky sent none.
 */
export function userIsActive(p: Presence): boolean {
  if (p.expected && Math.hypot(p.cursor.x - p.expected.x, p.cursor.y - p.expected.y) > 12) return true
  return p.idleSeconds < 1 && p.sinceOwnInput > 1_500
}

/** Esc twice within this window stops the task. */
export const ESC_WINDOW_MS = 1_500

/** Tracks Esc presses: the first arms, a second within the window stops. */
export function escPress(lastAt: number | null, now: number): { stop: boolean; armedAt: number | null } {
  if (lastAt !== null && now - lastAt <= ESC_WINDOW_MS) return { stop: true, armedAt: null }
  return { stop: false, armedAt: now }
}

// ── clicks that pause first ──

const PAY = /\b(buy|purchase|pay|place order|checkout|check out|transfer|confirm payment|subscribe)\b/i

/**
 * What a click would do that can't be undone: 'pay' needs an explicit yes on screen; 'send' and
 * 'delete' (and the like) pause a few seconds with Stop; null for anything else.
 */
export function riskOf(label: string | undefined): 'pay' | 'irreversible' | null {
  if (!label) return null
  if (PAY.test(label)) return 'pay'
  return DESKTOP_RISK.test(label) ? 'irreversible' : null
}

const COMPOSER = /\b(message|reply|compose|chat|comment|post|tweet|write something|say something)\b/i
const TYPABLE = /^(edit|document|text|textbox|textarea|text area|entry|combobox|combo box|pane|group|custom)$/i

/**
 * Enter in a message box sends the message: a chat, a reply, a comment. That pauses like a Send
 * button does. `focused` is the control with keyboard focus.
 */
export function sendsOnEnter(keys: string[], focused: { role?: string; name?: string } | null | undefined): boolean {
  const k = keys.map((x) => x.toLowerCase())
  if (!k.includes('enter') && !k.includes('return')) return false
  if (k.some((x) => x === 'shift' || x === 'alt')) return false // a new line, not a send
  if (!focused || !TYPABLE.test(String(focused.role ?? '').trim())) return false
  return COMPOSER.test(String(focused.name ?? ''))
}

/** How long the on-screen pause lasts before a send or delete goes ahead. */
export const RISK_PAUSE_MS = 4_000

// ── the live view between steps ──

/** Changes the watcher saw since the last step, newest last, without repeats, capped. */
export function mergeChanges(seen: string[], next: string[], max = 12): string[] {
  const out = [...seen]
  for (const line of next) if (!out.includes(line)) out.push(line)
  return out.slice(-max)
}

/** Whether a window shows too little through accessibility to work from (a game, a canvas, a remote desktop). */
export function needsFrame(s: ScreenState): boolean {
  if (!s.elements) return true
  const named = s.elements.filter((e) => e.name.trim() || (e.value ?? '').trim())
  return named.length < 3
}

/** Mouse speed: how long the cursor glides to its target before acting, in ms. */
export const MOUSE_GLIDE_MS = { instant: 0, fast: 140, normal: 320, slow: 650 } as const
export type MouseSpeed = keyof typeof MOUSE_GLIDE_MS

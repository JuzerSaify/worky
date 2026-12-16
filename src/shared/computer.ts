// Computer use: pure helpers shared by the main process, the router and tests.

/**
 * Requests that need the user's own desktop rather than a web page or the project's files:
 * opening an app, looking at the screen, clicking around in a native program.
 */
const COMPUTER_RX: RegExp[] = [
  /\b(computer use|use my (computer|pc|mac|laptop|desktop|screen)|control my (computer|pc|mac|laptop|desktop|screen|mouse))\b/i,
  /\b(on|at|from|of) my (screen|desktop|display|monitor)\b/i,
  /\b(look at|see|read|check|what('s| is)( on)?|describe|explain) (my|the) (screen|desktop|display)\b/i,
  /\b(what('s| is) on (my )?screen|screen ?shot of my (screen|desktop))\b/i,
  /\b(desktop|native) (app|application|program|window)\b/i,
  // Apps that only exist on the desktop: being "in" one is a desktop task.
  /\b(in|using|with|open|launch|start|switch to|close) (the )?(notepad|calculator|ms paint|paint app|file explorer|windows explorer|finder|system settings|system preferences|control panel|task manager|settings app|terminal app|activity monitor)\b/i,
  // Other apps: only when the request is to open or drive the app itself.
  /\b(open|launch|start|switch to|close|go to) (the |my )?(word|microsoft word|excel|microsoft excel|powerpoint|outlook|microsoft teams|teams app|slack app|discord app|spotify app|spotify|vlc|photoshop|figma app|vs ?code|mail app|calendar app|notes app|keynote|pages app|numbers app|xcode|steam|obs)\b/i,
  /\b(click|double[- ]click|right[- ]click|drag) (on |the )?(.{1,40} )?(icon|button|menu|window|taskbar|dock|start menu|tray|desktop)\b/i,
  /\b(in|on) (the )?(taskbar|dock|start menu|system tray|menu bar)\b/i
]

export function wantsComputer(prompt: string): boolean {
  const p = prompt.trim()
  if (!p) return false
  return COMPUTER_RX.some((rx) => rx.test(p))
}

/** A key name an agent may send, normalised: "Ctrl+Shift+S" → ['ctrl','shift','s']. */
export function parseKeys(combo: string): string[] {
  return combo
    .split(/\s*\+\s*|\s+(?=\S)/)
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean)
    .map((k) => KEY_ALIASES[k] ?? k)
}

const KEY_ALIASES: Record<string, string> = {
  control: 'ctrl',
  ctl: 'ctrl',
  cmd: 'meta',
  command: 'meta',
  super: 'meta',
  win: 'meta',
  windows: 'meta',
  option: 'alt',
  opt: 'alt',
  return: 'enter',
  escape: 'esc',
  del: 'delete',
  bksp: 'backspace',
  pgup: 'pageup',
  'page_up': 'pageup',
  'page up': 'pageup',
  pgdn: 'pagedown',
  'page_down': 'pagedown',
  arrowup: 'up',
  arrowdown: 'down',
  arrowleft: 'left',
  arrowright: 'right',
  spacebar: 'space',
  ins: 'insert'
}

/** Windows virtual-key codes for the keys agents use. */
export function windowsVk(key: string): { vk: number; extended: boolean } | null {
  const k = key.toLowerCase()
  const named: Record<string, [number, boolean?]> = {
    ctrl: [0x11],
    shift: [0x10],
    alt: [0x12],
    meta: [0x5b, true],
    enter: [0x0d],
    tab: [0x09],
    esc: [0x1b],
    space: [0x20],
    backspace: [0x08],
    delete: [0x2e, true],
    insert: [0x2d, true],
    home: [0x24, true],
    end: [0x23, true],
    pageup: [0x21, true],
    pagedown: [0x22, true],
    up: [0x26, true],
    down: [0x28, true],
    left: [0x25, true],
    right: [0x27, true],
    capslock: [0x14],
    printscreen: [0x2c, true],
    menu: [0x5d, true],
    volumeup: [0xaf],
    volumedown: [0xae],
    volumemute: [0xad],
    playpause: [0xb3],
    ',': [0xbc],
    '.': [0xbe],
    '/': [0xbf],
    ';': [0xba],
    "'": [0xde],
    '[': [0xdb],
    ']': [0xdd],
    '\\': [0xdc],
    '-': [0xbd],
    '=': [0xbb],
    '`': [0xc0]
  }
  if (named[k]) return { vk: named[k][0], extended: Boolean(named[k][1]) }
  const f = /^f([1-9]|1[0-9]|2[0-4])$/.exec(k)
  if (f) return { vk: 0x6f + Number(f[1]), extended: false }
  if (/^[a-z]$/.test(k)) return { vk: k.toUpperCase().charCodeAt(0), extended: false }
  if (/^[0-9]$/.test(k)) return { vk: k.charCodeAt(0), extended: false }
  return null
}

/** xdotool key names. */
export function xdotoolKey(key: string): string {
  const map: Record<string, string> = {
    ctrl: 'ctrl',
    shift: 'shift',
    alt: 'alt',
    meta: 'super',
    enter: 'Return',
    tab: 'Tab',
    esc: 'Escape',
    space: 'space',
    backspace: 'BackSpace',
    delete: 'Delete',
    insert: 'Insert',
    home: 'Home',
    end: 'End',
    pageup: 'Prior',
    pagedown: 'Next',
    up: 'Up',
    down: 'Down',
    left: 'Left',
    right: 'Right',
    capslock: 'Caps_Lock',
    printscreen: 'Print',
    menu: 'Menu'
  }
  if (map[key]) return map[key]
  if (/^f\d{1,2}$/.test(key)) return key.toUpperCase()
  return key
}

/** macOS virtual key codes for non-character keys (System Events "key code"). */
export const MAC_KEY_CODES: Record<string, number> = {
  enter: 36,
  tab: 48,
  space: 49,
  backspace: 51,
  esc: 53,
  delete: 117,
  home: 115,
  end: 119,
  pageup: 116,
  pagedown: 121,
  left: 123,
  right: 124,
  down: 125,
  up: 126,
  f1: 122,
  f2: 120,
  f3: 99,
  f4: 118,
  f5: 96,
  f6: 97,
  f7: 98,
  f8: 100,
  f9: 101,
  f10: 109,
  f11: 103,
  f12: 111
}

export const MODIFIERS = new Set(['ctrl', 'shift', 'alt', 'meta'])

/**
 * Map a point in a screenshot back to the display, in DIPs. The screenshot is the display
 * scaled down to fit, so this is one scale per axis plus the display's origin.
 */
export function shotToDisplay(
  point: { x: number; y: number },
  shot: { width: number; height: number },
  bounds: { x: number; y: number; width: number; height: number }
): { x: number; y: number } {
  const x = Math.max(0, Math.min(shot.width - 1, point.x))
  const y = Math.max(0, Math.min(shot.height - 1, point.y))
  return {
    x: Math.round(bounds.x + (x * bounds.width) / shot.width),
    y: Math.round(bounds.y + (y * bounds.height) / shot.height)
  }
}

/** The smallest control that contains a point (DIPs): what a click there lands on, when accessibility knows. */
export function elementAt<T extends { x: number; y: number; width: number; height: number }>(elements: Iterable<T>, p: { x: number; y: number }): T | undefined {
  let best: T | undefined
  for (const e of elements) {
    if (!(e.width > 0 && e.height > 0)) continue
    if (p.x < e.x || p.y < e.y || p.x > e.x + e.width || p.y > e.y + e.height) continue
    if (!best || e.width * e.height < best.width * best.height) best = e
  }
  return best
}

/** The screenshot size for a display: longest edge at most `max`, aspect kept, never upscaled. */
export function shotSize(display: { width: number; height: number }, max = 1280): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(display.width, display.height))
  return { width: Math.round(display.width * scale), height: Math.round(display.height * scale) }
}

/**
 * How different two small greyscale thumbnails are, 0–100 (mean absolute difference as a share
 * of full scale). Under ~0.4 the screen hasn't visibly changed.
 */
export function frameDifference(a: Uint8Array | null, b: Uint8Array | null): number {
  if (!a || !b || a.length !== b.length || a.length === 0) return 100
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i])
  return (sum / a.length / 255) * 100
}

/** BGRA bitmap → greyscale bytes. */
export function toGrey(bgra: Uint8Array): Uint8Array {
  const out = new Uint8Array(Math.floor(bgra.length / 4))
  for (let i = 0, j = 0; j < out.length; i += 4, j++) out[j] = (bgra[i] * 29 + bgra[i + 1] * 150 + bgra[i + 2] * 77) >> 8
  return out
}

/** Labels that mean a click spends money, sends something or deletes it (desktop apps). */
export const DESKTOP_RISK = /\b(buy|purchase|pay|place order|checkout|send|post|publish|delete|remove|erase|format|uninstall|empty (the )?(trash|recycle bin)|shut ?down|restart|log ?off|sign ?out|transfer|wipe|reset)\b/i

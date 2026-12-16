/**
 * Screen understanding without screenshots: what the agent knows about the user's screen comes
 * from the accessibility tree (the same data screen readers use). Pure functions only: stable
 * element ids across looks, a diff of what changed after each action, search and rendering.
 */

export interface ScreenElement {
  role: string
  name: string
  value?: string
  x: number
  y: number
  width: number
  height: number
  enabled: boolean
  focused?: boolean
}

export interface ScreenWindow {
  title: string
  app: string
  active?: boolean
}

/** One look at the screen: the windows, and the elements of the active one, each with an id. */
export interface ScreenState {
  windows: ScreenWindow[]
  active?: ScreenWindow
  /** null when this window (or platform) doesn't expose its elements. */
  elements: Array<ScreenElement & { id: number }> | null
  at: number
}

/** Roles that hold readable text rather than something to act on. */
const TEXT_ROLES = new Set(['text', 'statictext', 'label', 'heading', 'paragraph', 'image', 'titlebar'])

export function isTextRole(role: string): boolean {
  return TEXT_ROLES.has(role.toLowerCase().replace(/[^a-z]/g, ''))
}

/** "AXButton" / "push button" / "Button" → "button". */
export function normalRole(role: string): string {
  const r = role.replace(/^AX/, '').replace(/[\s_-]+/g, '').toLowerCase()
  const map: Record<string, string> = {
    pushbutton: 'button',
    togglebutton: 'button',
    splitbutton: 'button',
    menubutton: 'button',
    popupbutton: 'combobox',
    textfield: 'field',
    textarea: 'field',
    edit: 'field',
    entry: 'field',
    passwordtext: 'field',
    securetextfield: 'field',
    searchfield: 'field',
    combobox: 'combobox',
    checkbox: 'checkbox',
    radiobutton: 'radio',
    hyperlink: 'link',
    link: 'link',
    menuitem: 'menuitem',
    menubaritem: 'menuitem',
    tabitem: 'tab',
    tab: 'tab',
    pagetab: 'tab',
    listitem: 'listitem',
    row: 'row',
    treeitem: 'treeitem',
    tableitem: 'cell',
    dataitem: 'cell',
    cell: 'cell',
    tablecell: 'cell',
    slider: 'slider',
    document: 'document',
    webarea: 'document',
    statictext: 'text',
    text: 'text',
    label: 'text',
    heading: 'heading',
    image: 'image'
  }
  return map[r] ?? r
}

/** A key that names the same element across looks, even after small layout shifts. */
export function elementKey(e: Pick<ScreenElement, 'role' | 'name' | 'x' | 'y'>): string {
  return `${normalRole(e.role)}|${e.name.trim().toLowerCase()}|${Math.round(e.x / 24)}|${Math.round(e.y / 24)}`
}

/**
 * Give elements ids that stay the same while the element stays: matched by key first, then by
 * role and name (it moved), otherwise a fresh id. `ids` is the registry, updated in place.
 */
export function assignIds(elements: ScreenElement[], ids: { byKey: Map<string, number>; next: number }): Array<ScreenElement & { id: number }> {
  const used = new Set<number>()
  const byName = new Map<string, number[]>()
  for (const [k, id] of ids.byKey) {
    const nk = k.split('|').slice(0, 2).join('|')
    const list = byName.get(nk) ?? []
    list.push(id)
    byName.set(nk, list)
  }
  const out: Array<ScreenElement & { id: number }> = []
  const nextKeys = new Map<string, number>()
  for (const e of elements) {
    const key = elementKey(e)
    let id = ids.byKey.get(key)
    if (id === undefined || used.has(id)) {
      const nk = key.split('|').slice(0, 2).join('|')
      id = byName.get(nk)?.find((i) => !used.has(i))
    }
    if (id === undefined || used.has(id)) id = ids.next++
    used.add(id)
    nextKeys.set(key, id)
    out.push({ ...e, id })
  }
  ids.byKey = nextKeys
  return out
}

function label(e: ScreenElement & { id: number }): string {
  const name = e.name.trim() || (e.value ? '' : '(no name)')
  return `[${e.id}] ${normalRole(e.role)}${name ? ` "${clip(name, 70)}"` : ''}`
}

function clip(s: string, n: number): string {
  const t = s.replace(/\s+/g, ' ').trim()
  return t.length > n ? `${t.slice(0, n - 1)}…` : t
}

/** What changed between two looks, in a few short lines (empty when nothing did). */
export function diffScreens(before: ScreenState | null, after: ScreenState): string[] {
  if (!before) return []
  const lines: string[] = []
  const b = before.active
  const a = after.active
  if (a && (!b || a.title !== b.title || a.app !== b.app)) {
    lines.push(b && b.app === a.app ? `Window title is now "${a.title}" (was "${b.title}").` : `Now in front: "${a.title}"${a.app ? ` (${a.app})` : ''}.`)
  }
  // A renamed active window ("Untitled" → "*Untitled") was neither opened nor closed.
  const renamed = a && b && a.app === b.app && a.title !== b.title ? new Set([a.title, b.title]) : new Set<string>()
  const bt = new Set(before.windows.map((w) => w.title))
  const opened = after.windows.filter((w) => !bt.has(w.title) && !renamed.has(w.title)).map((w) => `"${w.title}"`)
  const at = new Set(after.windows.map((w) => w.title))
  const closed = before.windows.filter((w) => !at.has(w.title) && !renamed.has(w.title)).map((w) => `"${w.title}"`)
  if (opened.length) lines.push(`Opened: ${opened.slice(0, 4).join(', ')}${opened.length > 4 ? ` and ${opened.length - 4} more` : ''}.`)
  if (closed.length) lines.push(`Closed: ${closed.slice(0, 4).join(', ')}${closed.length > 4 ? ` and ${closed.length - 4} more` : ''}.`)
  if (before.elements && !after.elements) {
    const was = before.active?.title || before.elements.find((e) => /dialog|window/.test(normalRole(e.role)))?.name
    lines.push(`${was ? `"${was}"` : 'The window you were working in'} closed or no longer shows its controls.`)
    return lines
  }
  if (!before.elements && after.elements) {
    lines.push(`A window with ${after.elements.length} readable elements is now in front.`)
    return lines
  }
  if (!before.elements || !after.elements) return lines
  const prev = new Map(before.elements.map((e) => [e.id, e]))
  const next = new Map(after.elements.map((e) => [e.id, e]))
  const appeared = after.elements.filter((e) => !prev.has(e.id) && (e.name.trim() || e.value))
  const gone = before.elements.filter((e) => !next.has(e.id) && e.name.trim())
  const changed: string[] = []
  for (const e of after.elements) {
    const p = prev.get(e.id)
    if (!p) continue
    if ((p.value ?? '') !== (e.value ?? '')) changed.push(`${label(e)} value is now "${clip(e.value ?? '', 80)}"`)
    else if (p.enabled !== e.enabled) changed.push(`${label(e)} is now ${e.enabled ? 'enabled' : 'disabled'}`)
  }
  const focus = after.elements.find((e) => e.focused)
  const prevFocus = before.elements.find((e) => e.focused)
  if (focus && focus.id !== prevFocus?.id) changed.push(`Focus is on ${label(focus)}`)
  if (changed.length) lines.push(...changed.slice(0, 8), ...(changed.length > 8 ? [`…and ${changed.length - 8} more changes.`] : []))
  if (appeared.length) {
    const names = appeared.slice(0, 12).map(label)
    lines.push(`Appeared (${appeared.length}): ${names.join(', ')}${appeared.length > 12 ? ', …' : ''}`)
  }
  if (gone.length) lines.push(`Gone (${gone.length}): ${gone.slice(0, 8).map(label).join(', ')}${gone.length > 8 ? ', …' : ''}`)
  return lines
}

/** Elements that match a description ("save button", "search", "File menu"), best first. */
export function findElements(elements: Array<ScreenElement & { id: number }>, query: string, max = 8): Array<ScreenElement & { id: number }> {
  const q = query.toLowerCase().trim()
  if (!q) return []
  const words = q.split(/\s+/).filter(Boolean)
  const scored = elements
    .map((e) => {
      const name = e.name.toLowerCase()
      const value = (e.value ?? '').toLowerCase()
      const role = normalRole(e.role)
      let score = 0
      if (name === q) score += 100
      else if (name.startsWith(q)) score += 60
      else if (name.includes(q)) score += 40
      if (value.includes(q)) score += 25
      for (const w of words) {
        if (role === w || (w === 'button' && role === 'button') || (w === 'field' && role === 'field') || (w === 'box' && (role === 'field' || role === 'combobox'))) score += 15
        else if (name.includes(w)) score += 10
        else if (value.includes(w)) score += 5
      }
      if (!e.enabled) score -= 5
      if (isTextRole(e.role)) score -= 3
      return { e, score }
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
  return scored.slice(0, max).map((s) => s.e)
}

/** One element as a line the agent reads. */
export function elementLine(e: ScreenElement & { id: number }, valueMax = 80): string {
  const flags = [e.focused ? 'focused' : '', e.enabled ? '' : 'disabled'].filter(Boolean)
  return `${label(e)}${e.value ? ` = "${clip(e.value, valueMax)}"` : ''}${flags.length ? ` (${flags.join(', ')})` : ''}`
}

/**
 * The screen as text: the windows, then the active window's controls (things to act on) and a
 * short excerpt of its visible text. `max` caps the controls listed.
 */
export function renderScreen(s: ScreenState, max = 140): string {
  const lines: string[] = []
  if (s.active) lines.push(`Active window: "${s.active.title}"${s.active.app ? ` (${s.active.app})` : ''}`)
  const others = s.windows.filter((w) => !w.active)
  if (others.length) lines.push(`Other windows: ${others.slice(0, 14).map((w) => `"${clip(w.title, 50)}"`).join(', ')}${others.length > 14 ? ', …' : ''}`)
  if (s.elements === null) {
    lines.push(
      '',
      "This window doesn't expose its controls to Worky. Work from the picture of the screen if you have one (click by x and y), the keyboard (computer_key, computer_type), computer_open and computer_focus, or tell the user what you need them to do."
    )
    return lines.join('\n')
  }
  const controls = s.elements.filter((e) => !isTextRole(e.role))
  const texts = s.elements.filter((e) => isTextRole(e.role) && e.name.trim())
  lines.push('', `Controls (${controls.length}${controls.length > max ? `, first ${max}` : ''}):`)
  if (!controls.length) lines.push('  (none)')
  for (const e of controls.slice(0, max)) lines.push(`  ${elementLine(e)}`)
  if (texts.length) {
    let budget = 1500
    const shown: string[] = []
    for (const t of texts) {
      const piece = clip(t.name, 160)
      if (budget - piece.length < 0) break
      budget -= piece.length
      shown.push(piece)
    }
    lines.push('', `Text on screen: ${shown.join(' · ')}${shown.length < texts.length ? ' · … (computer_read for all of it)' : ''}`)
  }
  return lines.join('\n')
}

/** All readable text of the window, in reading order (top to bottom, left to right). */
export function readScreen(s: ScreenState, max = 12_000): string {
  if (!s.elements) return ''
  const items = [...s.elements]
    .filter((e) => e.name.trim() || e.value)
    .sort((a, b) => (Math.abs(a.y - b.y) < 8 ? a.x - b.x : a.y - b.y))
  const seen = new Set<string>()
  const out: string[] = []
  let size = 0
  for (const e of items) {
    const parts = [e.name.trim(), e.value && e.value !== e.name ? e.value : ''].filter(Boolean)
    const text = isTextRole(e.role) ? parts.join(' ') : `[${e.id}] ${normalRole(e.role)}: ${parts.join(' = ')}`
    if (seen.has(text)) continue
    seen.add(text)
    if (size + text.length > max) {
      out.push('…')
      break
    }
    size += text.length
    out.push(text)
  }
  return out.join('\n')
}

/** Whether the screen shows `text` anywhere (window titles, names, values). */
export function screenHas(s: ScreenState, text: string): boolean {
  const q = text.toLowerCase().trim()
  if (!q) return false
  if (s.windows.some((w) => w.title.toLowerCase().includes(q))) return true
  return Boolean(s.elements?.some((e) => e.name.toLowerCase().includes(q) || (e.value ?? '').toLowerCase().includes(q)))
}

/** Whether the window in front is hung: Windows adds "(Not Responding)" to its title, macOS shows the spinning wheel and some apps say so. */
export function isUnresponsive(state: ScreenState | null): boolean {
  const title = state?.active?.title ?? ''
  return /\((?:not responding|keine rückmeldung|ne répond pas|no responde|non risponde)\)/i.test(title) || /\bnot responding\b/i.test(title)
}

/** How long to wait before looking again after an action, and whether to look again at all. */
export function nextLook(attempt: number, state: { hung: boolean; quiet: boolean }): number | null {
  if (state.hung) return attempt < 4 ? 2_000 : null // a hung app gets up to ~8 s to come back
  if (state.quiet) return attempt < 2 ? [600, 1_200][attempt] : null // a slow app gets two more looks
  return null
}

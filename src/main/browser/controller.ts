import { webContents, type BrowserWindow, type WebContents } from 'electron'
import type { CursorCommand } from '@shared/types'
import { PAGE_RUNTIME } from './runtime'
import { blockedBy, hostOf, looksLikeCheckout, RISK_TITLE, riskOf } from './guard'

/**
 * Drives the agent browser (a <webview> in the workspace panel). Every pointer action is
 * announced to the renderer first so the agent cursor glides to the target, then a real input
 * event is dispatched with sendInputEvent — exactly like a person using the page.
 */

export interface ToolResult {
  content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>
  isError?: boolean
}

/** Settings and the approval card, supplied by the app. */
export interface BrowserGuard {
  blockedSites(): string[]
  confirmEnabled(): boolean
  confirm(runId: string, request: { title: string; detail: string; reason?: string }): Promise<'allowed' | 'denied' | 'expired'>
  /** Hand the browser to the person and wait until they continue or stop. */
  handoff(runId: string, request: { title: string; detail: string }): Promise<'allowed' | 'denied' | 'expired'>
}

export interface ToolDef {
  name: string
  description: string
  inputSchema: Record<string, unknown>
  /** MCP tool annotations: read-only tools can run without an approval prompt in every agent. */
  annotations?: { title?: string; readOnlyHint?: boolean; destructiveHint?: boolean; idempotentHint?: boolean; openWorldHint?: boolean }
}

const READ_ONLY = new Set(['browser_search', 'browser_snapshot', 'browser_read', 'browser_find', 'browser_screenshot', 'browser_wait_for', 'worky_open_file', 'worky_notify', 'worky_approve'])

/** Annotations for every browser tool: reads are read-only; actions act on the open web, never destructively by themselves. */
export function annotate(tools: ToolDef[]): ToolDef[] {
  return tools.map((t) => ({
    ...t,
    annotations: t.annotations ?? (READ_ONLY.has(t.name) ? { readOnlyHint: true, openWorldHint: true } : { readOnlyHint: false, destructiveHint: false, openWorldHint: true })
  }))
}

const target = {
  id: { type: 'number', description: 'Element id from the latest snapshot (ids stay stable while the page is open)' },
  text: { type: 'string', description: 'Visible text or accessible label of the element' },
  selector: { type: 'string', description: 'CSS selector (last resort)' }
}

export const BROWSER_TOOLS: ToolDef[] = [
  {
    name: 'browser_search',
    description:
      'Search the web and get the top results (title, URL, snippet) in one step. Use this instead of navigating to a search engine. Follow up with browser_navigate + browser_read on the best result.',
    inputSchema: {
      type: 'object',
      properties: { query: { type: 'string' }, limit: { type: 'number', description: 'Max results (default 8)' } },
      required: ['query']
    }
  },
  {
    name: 'browser_navigate',
    description:
      'Open a URL (or bare domain) in the Worky browser the user is watching. Returns the page title, outline and the interactive elements with ids.',
    inputSchema: { type: 'object', properties: { url: { type: 'string' } }, required: ['url'] }
  },
  {
    name: 'browser_snapshot',
    description:
      'Describe the current page: URL, outline, open dialogs and every interactive element as "[id] role \\"label\\" value=… [state]". Use the ids with click/type/fill_form. Cheaper than a screenshot.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'browser_read',
    description:
      'Read the page content as clean Markdown (headings, paragraphs, lists, links, tables), skipping navigation chrome. Use this to extract information. Optionally scope it with a CSS selector.',
    inputSchema: {
      type: 'object',
      properties: { selector: { type: 'string' }, max_chars: { type: 'number', description: 'Default 12000' } }
    }
  },
  {
    name: 'browser_find',
    description: 'Find text on the page. Returns each match with surrounding context and the id of the nearest clickable element, and scrolls to the first match.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] }
  },
  {
    name: 'browser_click',
    description: 'Click an element (real mouse click, shown to the user). Reports what changed afterwards (navigation, dialogs) with a fresh snapshot.',
    inputSchema: {
      type: 'object',
      properties: { ...target, double: { type: 'boolean' }, right: { type: 'boolean', description: 'Right-click' } }
    }
  },
  {
    name: 'browser_type',
    description: 'Type into an input, textarea or editable element. Clears it first unless clear=false. Set submit=true to press Enter afterwards.',
    inputSchema: {
      type: 'object',
      properties: { ...target, label: { type: 'string', description: 'Field label, e.g. "Email"' }, value: { type: 'string', description: 'Text to type' }, clear: { type: 'boolean' }, submit: { type: 'boolean' } },
      required: ['value']
    }
  },
  {
    name: 'browser_fill_form',
    description:
      'Fill several form fields in one call. Each field is located by id, label or selector. Text inputs are typed, checkboxes/radios accept true/false, selects accept the option text. Optionally submit.',
    inputSchema: {
      type: 'object',
      properties: {
        fields: {
          type: 'array',
          items: {
            type: 'object',
            properties: { id: { type: 'number' }, label: { type: 'string' }, selector: { type: 'string' }, value: { type: ['string', 'boolean', 'number'] } },
            required: ['value']
          }
        },
        submit: { type: 'boolean', description: 'Press Enter in the last field when done' }
      },
      required: ['fields']
    }
  },
  {
    name: 'browser_select_option',
    description: 'Choose an option in a <select> dropdown by its visible text or value.',
    inputSchema: { type: 'object', properties: { ...target, label: { type: 'string' }, option: { type: 'string' } }, required: ['option'] }
  },
  {
    name: 'browser_hover',
    description: 'Move the mouse over an element to reveal menus or tooltips. Returns a fresh snapshot.',
    inputSchema: { type: 'object', properties: { ...target } }
  },
  {
    name: 'browser_press',
    description: 'Press a key or shortcut on the focused element, e.g. "Enter", "Tab", "Escape", "ArrowDown", "Control+A".',
    inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] }
  },
  {
    name: 'browser_scroll',
    description: 'Scroll the page: direction up/down by about one screen, top/bottom, or to a specific element id.',
    inputSchema: { type: 'object', properties: { direction: { type: 'string', enum: ['up', 'down', 'top', 'bottom'] }, id: { type: 'number' } } }
  },
  {
    name: 'browser_wait_for',
    description: 'Wait until text or a selector appears (or disappears with gone=true). Use after actions that load content asynchronously.',
    inputSchema: {
      type: 'object',
      properties: { text: { type: 'string' }, selector: { type: 'string' }, gone: { type: 'boolean' }, timeout_ms: { type: 'number', description: 'Default 10000, max 30000' } }
    }
  },
  {
    name: 'browser_screenshot',
    description: 'Capture the visible page as PNG. With annotate=true, element ids are drawn on the image so you can click what you see.',
    inputSchema: { type: 'object', properties: { annotate: { type: 'boolean' } } }
  },
  {
    name: 'browser_back',
    description: 'Go back to the previous page.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'browser_forward',
    description: 'Go forward again after browser_back.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'browser_reload',
    description: 'Reload the current page (after a stuck load, or to see fresh content).',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'browser_ask_user',
    description:
      "Hand the browser to the user for a step only they should do, then wait until they say they're done: signing in, a captcha or 2-factor code, entering payment or personal details, or a choice that's theirs to make. Say exactly what to do, e.g. \"Sign in to Amazon, then press Continue\". Returns a fresh snapshot once they continue. Never type passwords or card numbers yourself unless the user gave them to you for this.",
    inputSchema: {
      type: 'object',
      properties: { message: { type: 'string', description: 'What the user should do, in one or two short sentences' } },
      required: ['message']
    }
  }
]

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

interface Snapshot {
  url: string
  title: string
  scroll: string
  total: number
  shown: number
  lines: string[]
  headings: string[]
  dialog: string | null
  consent: string | null
}

export class BrowserController {
  private wcId: number | null = null
  private waiters: Array<() => void> = []
  private guard: BrowserGuard | null = null
  /** A navigation the webview refused (blocked site) since the last action, reported back to the agent. */
  private blockedNote: string | null = null

  constructor(private getWindow: () => BrowserWindow | null) {}

  setGuard(guard: BrowserGuard) {
    this.guard = guard
  }

  noteBlocked(site: string) {
    this.blockedNote = site
  }

  /**
   * Pause a risky step for the user's OK. Returns null to go ahead, or the text to send back
   * to the agent when the user said no.
   */
  private async confirmStep(runId: string, title: string, detail: string, reason?: string): Promise<string | null> {
    if (!this.guard?.confirmEnabled() || !runId) return null
    this.setActive(null)
    const outcome = await this.guard.confirm(runId, { title, detail, reason })
    if (outcome === 'allowed') return null
    return outcome === 'expired'
      ? `Stopped before this step: the user did not confirm it (${detail}). Do not try another way to do it; tell them it is ready for them to finish.`
      : `The user declined this step (${detail}). Do not try another way to do it; tell them what is ready and let them finish it themselves.`
  }

  private blockedText(site: string): ToolResult {
    return {
      content: [{ type: 'text', text: `Blocked: ${site} is on the user's blocked sites list (Settings → Browser). Don't try to reach it another way; tell the user if the task needs it.` }],
      isError: true
    }
  }

  attach(id: number) {
    this.wcId = id
    const w = this.waiters
    this.waiters = []
    w.forEach((fn) => fn())
  }

  private send(channel: string, payload?: unknown) {
    const win = this.getWindow()
    if (win && !win.isDestroyed()) win.webContents.send(channel, payload)
  }

  cursor(cmd: CursorCommand) {
    this.send('browser:cursor', cmd)
  }

  setActive(label: string | null) {
    this.send('browser:activity', label)
  }

  private async contents(): Promise<WebContents> {
    const existing = this.wcId != null ? webContents.fromId(this.wcId) : undefined
    if (existing && !existing.isDestroyed()) return existing
    this.send('browser:reveal')
    await Promise.race([new Promise<void>((r) => this.waiters.push(r)), sleep(8000)])
    const wc = this.wcId != null ? webContents.fromId(this.wcId) : undefined
    if (!wc || wc.isDestroyed()) throw new Error('The Worky browser is not available. Ask the user to open the Browser tab in the workspace panel.')
    return wc
  }

  private async waitForLoad(wc: WebContents, timeout = 15000) {
    if (!wc.isLoading()) return
    await Promise.race([new Promise<void>((r) => wc.once('did-stop-loading', () => r())), sleep(timeout)])
  }

  /** Run a function from the page runtime (installed on demand, idempotent). */
  private async page<T = any>(wc: WebContents, expr: string): Promise<T> {
    return wc.executeJavaScript(`(${PAGE_RUNTIME})(), (${expr})`, true)
  }

  private async snapshot(wc: WebContents, compact = false): Promise<string> {
    const s = await this.page<Snapshot>(wc, `window.__worky.snapshot(${compact ? 60 : 150})`)
    const out = [`URL: ${s.url}`, `Title: ${s.title}`, `Scroll: ${s.scroll}px`]
    if (s.dialog) out.push(`Open dialog: "${s.dialog}" — interact with it first.`)
    const wall = await wc
      .executeJavaScript(
        `(() => { const v = (e) => e && e.offsetParent !== null; if ([...document.querySelectorAll('input[type=password]')].some(v)) return 'password'; const t = (document.body && document.body.innerText || '').slice(0, 4000); return /verify (that )?you('| a)re (a )?human|captcha|unusual traffic|are you a robot/i.test(t) ? 'captcha' : '' })()`,
        true
      )
      .catch(() => '')
    if (wall === 'password') out.push('This page asks for a sign-in. Use browser_ask_user so the user signs in themselves (their session then stays in the Worky browser); never type a password you were not given.')
    if (wall === 'captcha') out.push('This page shows a human check (captcha). Use browser_ask_user so the user can solve it, then continue.')
    if (s.consent) out.push(`Tip: a cookie/consent banner is showing; element [${s.consent}] dismisses it.`)
    if (s.headings.length) out.push('', 'Outline:', ...s.headings.map((h) => '  ' + h))
    out.push('', `Interactive elements (${s.shown} of ${s.total}):`, ...s.lines)
    if (s.total > s.shown) out.push(`… ${s.total - s.shown} more — scroll or use browser_find.`)
    return out.join('\n')
  }

  private async locate(wc: WebContents, q: { id?: number; selector?: string; text?: string; label?: string }) {
    const hit = await this.page<{ x: number; y: number; occluded: string | null; label: string; tag: string; id: string } | null>(
      wc,
      `window.__worky.point(${JSON.stringify(q)})`
    )
    if (!hit) {
      const what = q.id != null ? `element [${q.id}]` : q.label ? `a field labelled "${q.label}"` : q.selector ? `selector "${q.selector}"` : `"${q.text}"`
      throw new Error(`Could not find ${what}. Call browser_snapshot or browser_find to see what's on the page.`)
    }
    await sleep(60)
    return hit
  }

  private async pointerClick(wc: WebContents, x: number, y: number, label: string, opts: { double?: boolean; right?: boolean; fast?: boolean } = {}) {
    this.cursor({ action: 'move', x, y, label })
    await sleep(opts.fast ? 280 : 480)
    this.cursor({ action: 'click', x, y, label })
    const button = opts.right ? 'right' : 'left'
    wc.sendInputEvent({ type: 'mouseMove', x, y })
    wc.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 1 })
    wc.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 1 })
    if (opts.double) {
      await sleep(60)
      wc.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 2 })
      wc.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 2 })
    }
  }

  private async settle(wc: WebContents) {
    await sleep(400)
    await this.waitForLoad(wc, 10000)
  }

  /** Summarise what an action changed, followed by a compact snapshot. */
  private async after(wc: WebContents, before: { url: string; title: string }, lead: string): Promise<string> {
    const url = wc.getURL()
    const title = wc.getTitle()
    const changes: string[] = []
    if (url !== before.url) changes.push(`navigated to ${url}`)
    else if (title !== before.title) changes.push(`title is now "${title}"`)
    if (this.blockedNote) {
      changes.push(`a navigation to ${this.blockedNote} was blocked by the user's settings`)
      this.blockedNote = null
    }
    const head = changes.length ? `${lead} — ${changes.join(', ')}.` : `${lead}.`
    return head + '\n\n' + (await this.snapshot(wc, true))
  }

  private async typeInto(wc: WebContents, q: Record<string, unknown>, value: string, label: string, clear: boolean, fast = false) {
    const hit = await this.locate(wc, q)
    await this.pointerClick(wc, hit.x, hit.y, label, { fast })
    await sleep(100)
    await this.page(wc, `window.__worky.focus(${JSON.stringify(hit.id)}, ${clear})`)
    if (clear) {
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' })
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'Backspace' })
    }
    this.cursor({ action: 'type', label })
    await wc.insertText(value)
    return hit
  }

  async call(name: string, args: any, label: string, runId = ''): Promise<ToolResult> {
    const text = (t: string): ToolResult => ({ content: [{ type: 'text', text: t }] })
    const wc = await this.contents()
    this.blockedNote = null
    const site = () => hostOf(wc.getURL()).replace(/^www\./, '') || 'this page'
    // Pressing Enter to submit on a checkout page may complete a payment.
    const submitCheck = () =>
      looksLikeCheckout(wc.getURL(), wc.getTitle()) ? this.confirmStep(runId, 'Submit a payment form', `Submit the form on ${site()}`) : Promise.resolve(null)
    this.send('browser:reveal') // bring the Browser tab into view so the user can watch
    this.setActive(label)
    const before = { url: wc.getURL(), title: wc.getTitle() }
    try {
      switch (name) {
        case 'browser_search': {
          const query = String(args.query ?? '').trim()
          if (!query) throw new Error('query is required')
          this.cursor({ action: 'hide' })
          await loadUrl(wc, 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(query))
          await this.waitForLoad(wc)
          const limit = Math.min(Math.max(Number(args.limit) || 8, 1), 15)
          const results = await this.page<Array<{ title: string; url: string; snippet: string }>>(wc, `window.__worky.searchResults(${limit})`)
          if (!results.length) return text(`No results parsed for "${query}". Current page:\n\n` + (await this.snapshot(wc, true)))
          return text(
            `Top results for "${query}":\n\n` +
              results.map((r, i) => `${i + 1}. ${r.title}\n   ${r.url}${r.snippet ? `\n   ${r.snippet}` : ''}`).join('\n\n')
          )
        }
        case 'browser_navigate': {
          const url = normalizeUrl(String(args.url ?? ''))
          const blocked = blockedBy(url, this.guard?.blockedSites() ?? [])
          if (blocked) return this.blockedText(blocked)
          this.cursor({ action: 'hide' })
          await loadUrl(wc, url)
          await this.waitForLoad(wc)
          await sleep(250)
          return text(await this.snapshot(wc, true))
        }
        case 'browser_snapshot': {
          const snap = await this.snapshot(wc)
          const body = await this.page<string>(wc, 'window.__worky.text(2500)')
          return text(snap + '\n\nVisible text (start):\n' + body)
        }
        case 'browser_read': {
          const max = Math.min(Math.max(Number(args.max_chars) || 12000, 500), 40000)
          const md = await this.page<string | null>(wc, `window.__worky.markdown(${JSON.stringify(args.selector ?? null)}, ${max})`)
          if (md == null) throw new Error(`No element matches selector "${args.selector}".`)
          return text(`# ${wc.getTitle()}\n${wc.getURL()}\n\n${md}`)
        }
        case 'browser_find': {
          const res = await this.page<{ count: number; matches: string[] }>(wc, `window.__worky.find(${JSON.stringify(String(args.text ?? ''))})`)
          if (!res.count) return text(`"${args.text}" was not found on this page.`)
          return text(`${res.count} match${res.count === 1 ? '' : 'es'} for "${args.text}" (scrolled to the first):\n\n${res.matches.join('\n')}`)
        }
        case 'browser_click': {
          const hit = await this.locate(wc, { id: args.id, selector: args.selector, text: args.text })
          const risk = riskOf(hit.label)
          if (risk) {
            // Point at the button first, so the user sees exactly what the agent wants to press.
            this.cursor({ action: 'move', x: hit.x, y: hit.y, label })
            const refusal = await this.confirmStep(runId, RISK_TITLE[risk], `Click “${hit.label.trim()}” on ${site()}`)
            if (refusal) return text(refusal)
            this.setActive(label)
          }
          if (hit.occluded) {
            // Something (an overlay, sticky header…) covers the target: click it programmatically.
            this.cursor({ action: 'move', x: hit.x, y: hit.y, label })
            await sleep(450)
            this.cursor({ action: 'click', x: hit.x, y: hit.y, label })
            await this.page(wc, `window.__worky.jsClick(${JSON.stringify(hit.id)})`)
          } else {
            await this.pointerClick(wc, hit.x, hit.y, label, { double: Boolean(args.double), right: Boolean(args.right) })
          }
          await this.settle(wc)
          const note = hit.occluded ? ` (it was covered by ${hit.occluded}, so it was clicked directly)` : ''
          return text(await this.after(wc, before, `Clicked ${hit.tag} "${hit.label}"${note}`))
        }
        case 'browser_type': {
          const value = String(args.value ?? args.text ?? '')
          const q = { id: args.id, selector: args.selector, label: args.label }
          if (q.id == null && !q.selector && !q.label) {
            this.cursor({ action: 'type', label })
            await wc.insertText(value)
          } else {
            await this.typeInto(wc, q, value, label, args.clear !== false)
          }
          if (args.submit) {
            const refusal = await submitCheck()
            if (refusal) return text(`Typed ${value.length} characters but did not submit. ${refusal}`)
            await sleep(100)
            pressKey(wc, 'Enter')
            await this.settle(wc)
            return text(await this.after(wc, before, `Typed ${value.length} characters and pressed Enter`))
          }
          return text(`Typed ${value.length} characters.`)
        }
        case 'browser_fill_form': {
          const fields: any[] = Array.isArray(args.fields) ? args.fields : []
          if (!fields.length) throw new Error('fields must be a non-empty array')
          const report: string[] = []
          for (const f of fields) {
            const q = { id: f.id, selector: f.selector, label: f.label }
            const kind = await this.page<string | null>(wc, `window.__worky.kind(${JSON.stringify(q)})`)
            const name = f.label ?? (f.id != null ? `[${f.id}]` : f.selector)
            if (!kind) {
              report.push(`✗ ${name}: not found`)
              continue
            }
            if (kind === 'checkbox' || kind === 'radio' || kind === 'select') {
              const hit = await this.locate(wc, q)
              this.cursor({ action: 'move', x: hit.x, y: hit.y, label })
              await sleep(260)
              this.cursor({ action: 'click', x: hit.x, y: hit.y, label })
              const r = await this.page<string>(wc, `window.__worky.setValue(${JSON.stringify(hit.id)}, ${JSON.stringify(f.value)})`)
              report.push(`✓ ${name}: ${r}`)
            } else {
              await this.typeInto(wc, q, String(f.value ?? ''), label, true, true)
              report.push(`✓ ${name}: typed`)
            }
          }
          if (args.submit) {
            const refusal = await submitCheck()
            if (refusal) return text(`Filled ${plural(fields.length, 'field')} but did not submit. ${refusal}\n${report.join('\n')}`)
            await sleep(120)
            pressKey(wc, 'Enter')
            await this.settle(wc)
            return text(await this.after(wc, before, `Filled ${plural(fields.length, 'field')} and submitted\n${report.join('\n')}\n`))
          }
          return text(`Filled ${plural(fields.length, 'field')}:\n${report.join('\n')}`)
        }
        case 'browser_select_option': {
          const hit = await this.locate(wc, { id: args.id, selector: args.selector, text: args.text, label: args.label })
          this.cursor({ action: 'move', x: hit.x, y: hit.y, label })
          await sleep(380)
          this.cursor({ action: 'click', x: hit.x, y: hit.y, label })
          const r = await this.page<string>(wc, `window.__worky.setValue(${JSON.stringify(hit.id)}, ${JSON.stringify(String(args.option ?? ''))})`)
          return text(r)
        }
        case 'browser_hover': {
          const hit = await this.locate(wc, { id: args.id, selector: args.selector, text: args.text })
          this.cursor({ action: 'move', x: hit.x, y: hit.y, label })
          await sleep(450)
          wc.sendInputEvent({ type: 'mouseMove', x: hit.x, y: hit.y })
          await sleep(350)
          return text(`Hovering over ${hit.tag} "${hit.label}".\n\n` + (await this.snapshot(wc, true)))
        }
        case 'browser_press': {
          const key = String(args.key ?? 'Enter')
          if (/^enter$/i.test(key)) {
            const refusal = await submitCheck()
            if (refusal) return text(refusal)
          }
          pressKey(wc, key)
          await this.settle(wc)
          return text(await this.after(wc, before, `Pressed ${args.key}`))
        }
        case 'browser_scroll': {
          this.cursor({ action: 'scroll', label })
          const pos = await this.page<string>(wc, `window.__worky.scroll(${JSON.stringify(args.direction ?? 'down')}, ${args.id != null ? Number(args.id) : 'null'})`)
          return text(`Scrolled. Position ${pos}px.\n\n` + (await this.snapshot(wc, true)))
        }
        case 'browser_wait_for': {
          const timeout = Math.min(Math.max(Number(args.timeout_ms) || 10000, 250), 30000)
          const cond = JSON.stringify({ text: args.text ?? null, selector: args.selector ?? null, gone: Boolean(args.gone) })
          const start = Date.now()
          while (Date.now() - start < timeout) {
            if (await this.page<boolean>(wc, `window.__worky.check(${cond})`)) {
              return text(`Condition met after ${Date.now() - start}ms.\n\n` + (await this.snapshot(wc, true)))
            }
            await sleep(250)
          }
          return { content: [{ type: 'text', text: `Timed out after ${timeout}ms waiting for ${args.gone ? 'removal of ' : ''}${args.text ?? args.selector}.` }], isError: true }
        }
        case 'browser_screenshot': {
          if (args.annotate) await this.page(wc, 'window.__worky.annotate(true)')
          await sleep(args.annotate ? 120 : 0)
          let img = await wc.capturePage()
          if (args.annotate) await this.page(wc, 'window.__worky.annotate(false)')
          if (img.getSize().width > 1280) img = img.resize({ width: 1280 })
          return {
            content: [
              { type: 'image', data: img.toPNG().toString('base64'), mimeType: 'image/png' },
              { type: 'text', text: `Screenshot of ${wc.getURL()}${args.annotate ? ' (labels show element ids)' : ''}` }
            ]
          }
        }
        case 'browser_back': {
          if (!wc.navigationHistory.canGoBack()) return text('There is no previous page.')
          wc.navigationHistory.goBack()
          await this.settle(wc)
          return text(await this.snapshot(wc, true))
        }
        case 'browser_forward': {
          if (!wc.navigationHistory.canGoForward()) return text('There is no next page.')
          wc.navigationHistory.goForward()
          await this.settle(wc)
          return text(await this.snapshot(wc, true))
        }
        case 'browser_reload': {
          this.cursor({ action: 'hide' })
          wc.reload()
          await this.settle(wc)
          return text(await this.snapshot(wc, true))
        }
        case 'browser_ask_user': {
          const message = String(args.message ?? '').trim() || 'Finish this step in the browser, then press Continue.'
          if (!this.guard || !runId) return text('The user can’t be asked right now. Tell them in your reply what they need to do in the browser.')
          this.cursor({ action: 'hide' })
          this.setActive(null)
          const outcome = await this.guard.handoff(runId, { title: `Your turn in the browser · ${site()}`, detail: message })
          if (outcome === 'allowed') return text(`The user finished: "${message}". The page now:\n\n` + (await this.snapshot(wc, true)))
          return text(
            outcome === 'expired'
              ? `The user didn't come back to the browser ("${message}"). Stop here and tell them what's left for them to do.`
              : `The user stopped here instead of doing "${message}". Don't try to get around it; summarise what's done and what's left.`
          )
        }
        default:
          return { content: [{ type: 'text', text: `Unknown tool ${name}` }], isError: true }
      }
    } catch (err: any) {
      return { content: [{ type: 'text', text: String(err?.message ?? err) }], isError: true }
    } finally {
      setTimeout(() => this.setActive(null), 2500)
    }
  }
}

async function loadUrl(wc: WebContents, url: string) {
  try {
    await wc.loadURL(url)
  } catch (err: any) {
    // Redirects and in-page navigations reject with ERR_ABORTED even though the page loads.
    if (!String(err?.message ?? err).includes('ERR_ABORTED')) throw err
  }
}

export function normalizeUrl(input: string): string {
  const v = input.trim()
  if (!v) return 'about:blank'
  if (/^(https?|file|about|data):/i.test(v)) return v
  if (/^localhost(:\d+)?(\/|$)/i.test(v) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?/.test(v)) return 'http://' + v
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(v)) return 'https://' + v
  return 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(v)
}

const KEY_ALIASES: Record<string, string> = {
  enter: 'Enter',
  return: 'Enter',
  tab: 'Tab',
  escape: 'Escape',
  esc: 'Escape',
  backspace: 'Backspace',
  delete: 'Delete',
  space: 'Space',
  arrowdown: 'Down',
  arrowup: 'Up',
  arrowleft: 'Left',
  arrowright: 'Right',
  down: 'Down',
  up: 'Up',
  left: 'Left',
  right: 'Right',
  pagedown: 'PageDown',
  pageup: 'PageUp',
  home: 'Home',
  end: 'End'
}

function pressKey(wc: WebContents, combo: string) {
  const parts = combo.split('+').map((p) => p.trim())
  const keyRaw = parts.pop() ?? 'Enter'
  const modifiers = parts.map((m) => m.toLowerCase()).map((m) => (m === 'ctrl' ? 'control' : m === 'cmd' || m === 'command' ? 'meta' : m)) as Array<
    'shift' | 'control' | 'alt' | 'meta'
  >
  const keyCode = KEY_ALIASES[keyRaw.toLowerCase()] ?? keyRaw
  wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers })
  if (keyCode.length === 1 && modifiers.length === 0) wc.sendInputEvent({ type: 'char', keyCode, modifiers })
  if (keyCode === 'Enter' && modifiers.length === 0) wc.sendInputEvent({ type: 'char', keyCode: '\r' })
  wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers })
}

import { webContents, type BrowserWindow, type WebContents } from 'electron'
import type { CursorCommand } from '@shared/types'

/**
 * Drives the agent browser (a <webview> inside the Agent panel). Every pointer action is
 * announced to the renderer first so the agent cursor can glide to the target, then the
 * real input event is dispatched with sendInputEvent — exactly like a person using the page.
 */

export interface ToolResult {
  content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }>
  isError?: boolean
}

export interface ToolDef {
  name: string
  description: string
  inputSchema: Record<string, unknown>
}

export const BROWSER_TOOLS: ToolDef[] = [
  {
    name: 'browser_navigate',
    description:
      'Open a URL in the Worky browser panel (the user watches live). Accepts a full URL, a bare domain, or search words. Returns the page title, URL and a fresh snapshot of numbered interactive elements.',
    inputSchema: {
      type: 'object',
      properties: { url: { type: 'string', description: 'URL, domain or search query' } },
      required: ['url']
    }
  },
  {
    name: 'browser_snapshot',
    description:
      'Read the current page: URL, title, visible text and a numbered list of interactive elements. Use the numbers as `id` for browser_click and browser_type.',
    inputSchema: { type: 'object', properties: { full_text: { type: 'boolean', description: 'Return up to 20k characters of page text instead of 6k' } } }
  },
  {
    name: 'browser_click',
    description: 'Click an element. Prefer `id` from the latest snapshot; `text` (visible label) or a CSS `selector` also work.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'Element id from browser_snapshot' },
        text: { type: 'string', description: 'Visible text of the element to click' },
        selector: { type: 'string', description: 'CSS selector' }
      }
    }
  },
  {
    name: 'browser_type',
    description: 'Type text into an input, textarea or editable element. Optionally clear it first and press Enter to submit.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'Element id from browser_snapshot' },
        selector: { type: 'string', description: 'CSS selector' },
        text: { type: 'string', description: 'Text to type' },
        clear: { type: 'boolean', description: 'Clear existing value first (default true)' },
        submit: { type: 'boolean', description: 'Press Enter after typing' }
      },
      required: ['text']
    }
  },
  {
    name: 'browser_press',
    description: 'Press a key or shortcut on the focused element, e.g. "Enter", "Tab", "Escape", "ArrowDown", "Control+A".',
    inputSchema: { type: 'object', properties: { key: { type: 'string' } }, required: ['key'] }
  },
  {
    name: 'browser_scroll',
    description: 'Scroll the page up or down by roughly one screen (or `amount` pixels).',
    inputSchema: {
      type: 'object',
      properties: { direction: { type: 'string', enum: ['up', 'down'] }, amount: { type: 'number' } },
      required: ['direction']
    }
  },
  {
    name: 'browser_screenshot',
    description: 'Capture a PNG screenshot of the visible page. Use when visual layout matters; snapshots are cheaper.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'browser_back',
    description: 'Go back to the previous page.',
    inputSchema: { type: 'object', properties: {} }
  }
]

const SNAPSHOT_JS = (fullText: boolean) => `(() => {
  const MAX = 160;
  document.querySelectorAll('[data-worky-id]').forEach(e => e.removeAttribute('data-worky-id'));
  const sel = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=radio],[role=switch],[role=option],[role=combobox],[role=textbox],[role=searchbox],[contenteditable=""],[contenteditable=true],[onclick]';
  const visible = el => { const r = el.getBoundingClientRect(); if (r.width < 2 || r.height < 2) return false; const s = getComputedStyle(el); return s.visibility !== 'hidden' && s.display !== 'none' && Number(s.opacity) > 0.05; };
  const all = [...document.querySelectorAll(sel)].filter(visible);
  const inView = el => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; };
  const ordered = [...all.filter(inView), ...all.filter(e => !inView(e))].slice(0, MAX);
  const lines = [];
  ordered.forEach((el, i) => {
    const id = i + 1;
    el.setAttribute('data-worky-id', String(id));
    const tag = el.tagName.toLowerCase();
    const role = el.getAttribute('role') || (tag === 'a' ? 'link' : tag === 'input' ? 'input:' + (el.type || 'text') : tag);
    const label = (el.getAttribute('aria-label') || el.innerText || el.value || el.placeholder || el.title || el.getAttribute('alt') || el.name || '').trim().replace(/\\s+/g, ' ').slice(0, 80);
    const href = tag === 'a' ? ' → ' + (el.getAttribute('href') || '').slice(0, 90) : '';
    const state = (el.disabled ? ' [disabled]' : '') + (el.checked ? ' [checked]' : '') + (inView(el) ? '' : ' (below)');
    lines.push('[' + id + '] ' + role + ' "' + label + '"' + href + state);
  });
  const text = (document.body ? document.body.innerText : '').replace(/[ \\t]+/g, ' ').replace(/\\n{3,}/g, '\\n\\n').trim();
  const limit = ${fullText ? 20000 : 6000};
  return {
    url: location.href, title: document.title,
    scroll: Math.round(scrollY) + '/' + Math.max(0, document.documentElement.scrollHeight - innerHeight),
    elements: lines, total: all.length,
    text: text.length > limit ? text.slice(0, limit) + '\\n… (truncated)' : text
  };
})()`

const LOCATE_JS = (q: { id?: number; selector?: string; text?: string }) => `((q) => {
  let el = null;
  if (q.id != null) el = document.querySelector('[data-worky-id="' + q.id + '"]');
  if (!el && q.selector) { try { el = document.querySelector(q.selector); } catch (e) {} }
  if (!el && q.text) {
    const t = q.text.toLowerCase().trim();
    const pool = [...document.querySelectorAll('a,button,[role=button],input[type=submit],input[type=button],label,summary,[role=link],[role=tab],[role=menuitem],[role=option],li,span,div')];
    el = pool.find(e => (e.innerText || e.value || e.getAttribute('aria-label') || '').toLowerCase().trim() === t)
      || pool.find(e => e.children.length < 4 && (e.innerText || e.value || e.getAttribute('aria-label') || '').toLowerCase().includes(t));
  }
  if (!el) return null;
  el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'instant' });
  const r = el.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(r.height / 2, 20)), tag: el.tagName.toLowerCase(),
    label: (el.innerText || el.value || el.getAttribute('aria-label') || el.placeholder || '').trim().replace(/\\s+/g, ' ').slice(0, 60) };
})(${JSON.stringify(q)})`

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

export class BrowserController {
  private wcId: number | null = null
  private waiters: Array<() => void> = []

  constructor(private getWindow: () => BrowserWindow | null) {}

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
    if (!wc || wc.isDestroyed()) throw new Error('The Worky browser panel is not available. Ask the user to open the Browser tab in the Agent panel.')
    return wc
  }

  private async waitForLoad(wc: WebContents, timeout = 15000) {
    if (!wc.isLoading()) return
    await Promise.race([new Promise<void>((r) => wc.once('did-stop-loading', () => r())), sleep(timeout)])
  }

  private async snapshot(wc: WebContents, fullText = false, compact = false): Promise<string> {
    const s = await wc.executeJavaScript(SNAPSHOT_JS(fullText), true)
    const elements: string[] = compact ? s.elements.slice(0, 70) : s.elements
    const more = s.total > elements.length ? `\n… ${s.total - elements.length} more elements (call browser_snapshot or scroll)` : ''
    const text = compact ? String(s.text).slice(0, 1800) : s.text
    return [
      `URL: ${s.url}`,
      `Title: ${s.title}`,
      `Scroll: ${s.scroll}px`,
      '',
      `Interactive elements (${s.total}):`,
      elements.join('\n') + more,
      '',
      'Page text:',
      text
    ].join('\n')
  }

  private async locate(wc: WebContents, q: { id?: number; selector?: string; text?: string }) {
    const hit = await wc.executeJavaScript(LOCATE_JS(q), true)
    if (!hit) {
      const what = q.id != null ? `element [${q.id}]` : q.selector ? `selector "${q.selector}"` : `text "${q.text}"`
      throw new Error(`Could not find ${what}. Take a fresh browser_snapshot — ids change after the page updates.`)
    }
    await sleep(80) // let scrollIntoView settle
    return hit as { x: number; y: number; tag: string; label: string }
  }

  private async pointerClick(wc: WebContents, x: number, y: number, label: string) {
    this.cursor({ action: 'move', x, y, label })
    await sleep(520)
    this.cursor({ action: 'click', x, y, label })
    wc.sendInputEvent({ type: 'mouseMove', x, y })
    wc.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
    await sleep(40)
    wc.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
  }

  private async settle(wc: WebContents) {
    await sleep(450)
    await this.waitForLoad(wc, 10000)
  }

  async call(name: string, args: any, label: string): Promise<ToolResult> {
    const text = (t: string): ToolResult => ({ content: [{ type: 'text', text: t }] })
    const wc = await this.contents()
    this.send('browser:reveal') // bring the Browser tab into view so the user can watch
    this.setActive(label)
    try {
      switch (name) {
        case 'browser_navigate': {
          const url = normalizeUrl(String(args.url ?? ''))
          this.cursor({ action: 'hide' })
          try {
            await wc.loadURL(url)
          } catch (err: any) {
            if (!String(err?.message ?? err).includes('ERR_ABORTED')) throw err
          }
          await this.waitForLoad(wc)
          await sleep(300)
          return text(await this.snapshot(wc, false, true))
        }
        case 'browser_snapshot':
          return text(await this.snapshot(wc, Boolean(args.full_text)))
        case 'browser_click': {
          const hit = await this.locate(wc, { id: args.id, selector: args.selector, text: args.text })
          await this.pointerClick(wc, hit.x, hit.y, label)
          await this.settle(wc)
          return text(`Clicked ${hit.tag} "${hit.label}".\n\n` + (await this.snapshot(wc, false, true)))
        }
        case 'browser_type': {
          const q = { id: args.id, selector: args.selector }
          if (q.id != null || q.selector) {
            const hit = await this.locate(wc, q)
            await this.pointerClick(wc, hit.x, hit.y, label)
            await sleep(120)
          }
          if (args.clear !== false) {
            await wc.executeJavaScript(
              `(() => { const el = document.activeElement; if (!el) return; if ('value' in el) { el.select ? el.select() : null; } else if (el.isContentEditable) { document.execCommand('selectAll'); } })()`,
              true
            )
            wc.sendInputEvent({ type: 'keyDown', keyCode: 'Backspace' })
            wc.sendInputEvent({ type: 'keyUp', keyCode: 'Backspace' })
          }
          this.cursor({ action: 'type', label })
          const value = String(args.text ?? '')
          await wc.insertText(value)
          if (args.submit) {
            await sleep(120)
            pressKey(wc, 'Enter')
            await this.settle(wc)
            return text(`Typed ${value.length} characters and pressed Enter.\n\n` + (await this.snapshot(wc, false, true)))
          }
          return text(`Typed ${value.length} characters.`)
        }
        case 'browser_press': {
          pressKey(wc, String(args.key ?? 'Enter'))
          await this.settle(wc)
          return text(`Pressed ${args.key}. Now at ${wc.getURL()}`)
        }
        case 'browser_scroll': {
          const down = args.direction !== 'up'
          const amount = Number(args.amount) || 0
          this.cursor({ action: 'scroll', label })
          const pos = await wc.executeJavaScript(
            `(() => { const dy = ${amount ? (down ? amount : -amount) : down ? 'innerHeight * 0.85' : '-innerHeight * 0.85'}; window.scrollBy({ top: dy, behavior: 'smooth' }); return new Promise(r => setTimeout(() => r(Math.round(scrollY) + '/' + Math.max(0, document.documentElement.scrollHeight - innerHeight)), 450)); })()`,
            true
          )
          return text(`Scrolled ${down ? 'down' : 'up'}. Position ${pos}px.`)
        }
        case 'browser_screenshot': {
          let img = await wc.capturePage()
          const size = img.getSize()
          if (size.width > 1280) img = img.resize({ width: 1280 })
          return {
            content: [
              { type: 'image', data: img.toPNG().toString('base64'), mimeType: 'image/png' },
              { type: 'text', text: `Screenshot of ${wc.getURL()}` }
            ]
          }
        }
        case 'browser_back': {
          if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack()
          await this.settle(wc)
          return text(await this.snapshot(wc, false, true))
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

export function normalizeUrl(input: string): string {
  const v = input.trim()
  if (!v) return 'about:blank'
  if (/^(https?|file|about|data):/i.test(v)) return v
  if (/^localhost(:\d+)?(\/|$)/i.test(v) || /^\d{1,3}(\.\d{1,3}){3}(:\d+)?/.test(v)) return 'http://' + v
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(v)) return 'https://' + v
  return 'https://duckduckgo.com/?q=' + encodeURIComponent(v)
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

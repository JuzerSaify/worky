import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import type { Autonomy } from '@shared/types'
import { formatHits, htmlTitle, htmlToText, parseBing, parseDuckDuckGo } from '@shared/web'
import type { ToolSpec } from '../deepseek/api'
import type { PromptResult } from './approvals'
import { isDocument, readDocument, writeDocument, WRITABLE } from './documents'
import { applyEdit } from '@shared/edits'
import { lineDiff } from '@shared/linediff'

/**
 * Worky's own tool pack: files, commands, the web and the plan, run inside Worky. Every tool
 * answers in plain text written for the model: what happened, and on failure what to do next.
 */

export interface NativeContext {
  cwd: string
  autonomy: Autonomy
  /** Ask the person before risky actions (Balanced mode with approvals on). */
  approvals: boolean
  signal: AbortSignal
  approve: (tool: string, input: Record<string, unknown>) => Promise<PromptResult>
  /** Review before apply: each file change waits for the person's Apply, shown as a diff. */
  reviewEdits?: boolean
  /** Files read in this run (so edits can insist on a read first). */
  readFiles: Set<string>
}

export interface ToolOutput {
  text: string
  error?: boolean
  /** Pictures the tool returned, for a model that can see them. */
  images?: Frame[]
}

/** A picture of the screen for the model: low detail to glance at, original to point into. */
export interface Frame {
  /** A data URL. */
  url: string
  detail: 'low' | 'original'
}

const MAX_OUTPUT = 14_000

export function clip(s: string, n = MAX_OUTPUT): string {
  return s.length > n ? `${s.slice(0, n)}\n… (${s.length - n} more characters)` : s
}

const fn = (name: string, description: string, properties: Record<string, unknown>, required: string[] = []): ToolSpec => ({
  type: 'function',
  function: { name, description, parameters: { type: 'object', properties, required } }
})

export const NATIVE_TOOLS: ToolSpec[] = [
  fn(
    'Read',
    'Read a file with line numbers. PDF, Word (.docx) and Excel (.xlsx) files come back as their text, with pages, sheets and tables marked. Paths may be relative to the workspace. Large files: read a window with offset/limit (1-based lines). Always read a file before you edit it, and quote what it actually says rather than what you expect.',
    { file_path: { type: 'string' }, offset: { type: 'integer' }, limit: { type: 'integer' } },
    ['file_path']
  ),
  fn(
    'WriteDocument',
    'Create a Word, Excel or CSV file (the format comes from the extension: .docx, .xlsx, .csv). For .docx give content as Markdown: # headings, - bullets, **bold**, *italic* and | pipe | tables |. For .xlsx and .csv give sheets: [{ name, rows: [[header, ...], [value, ...]] }]; numbers stay numbers, and a cell starting with "=" is a formula (e.g. "=SUM(B2:B9)"). It replaces any file at that path, so pick a new name unless asked to overwrite.',
    {
      file_path: { type: 'string' },
      content: { type: 'string', description: 'For .docx: the document as Markdown' },
      sheets: {
        type: 'array',
        description: 'For .xlsx and .csv: one or more sheets (CSV uses the first)',
        items: { type: 'object', properties: { name: { type: 'string' }, rows: { type: 'array', items: { type: 'array', items: {} } } }, required: ['rows'] }
      }
    },
    ['file_path']
  ),
  fn('LS', 'List a folder (folders end with /, files show their size).', { path: { type: 'string', description: 'Defaults to the workspace' } }),
  fn('Glob', 'Find files by name pattern, e.g. "**/*.tsx" or "src/**/config.*". Skips node_modules, .git and build folders.', { pattern: { type: 'string' } }, ['pattern']),
  fn(
    'Grep',
    'Search file contents with a regular expression (case-insensitive). Returns file:line: text. Use context to see lines around each match.',
    {
      pattern: { type: 'string' },
      path: { type: 'string', description: 'Folder or file to search; defaults to the workspace' },
      glob: { type: 'string', description: 'Only files matching this name pattern, e.g. "*.ts"' },
      context: { type: 'integer', description: 'Lines of context around each match (0–5)' }
    },
    ['pattern']
  ),
  fn('Write', 'Create a file, or replace one completely, with the full content. For changes to an existing file use Edit.', { file_path: { type: 'string' }, content: { type: 'string' } }, ['file_path', 'content']),
  fn(
    'Edit',
    'Change an existing file by replacing exact text. old_string must match the file exactly (whitespace included) and appear once, unless replace_all is true. For several changes to one file, pass edits: [{old_string, new_string}] instead. Read the file first.',
    {
      file_path: { type: 'string' },
      old_string: { type: 'string' },
      new_string: { type: 'string' },
      replace_all: { type: 'boolean' },
      edits: {
        type: 'array',
        items: { type: 'object', properties: { old_string: { type: 'string' }, new_string: { type: 'string' }, replace_all: { type: 'boolean' } }, required: ['old_string', 'new_string'] }
      }
    },
    ['file_path']
  ),
  fn(
    'Bash',
    'Run a shell command in the workspace (PowerShell on Windows, bash elsewhere) and get its output and exit code. Non-interactive only (pass -y style flags). Default timeout 5 minutes. Use it to build, test, run scripts, use git and inspect the system.',
    {
      command: { type: 'string' },
      description: { type: 'string', description: 'One short sentence: why you run it (shown to the user)' },
      timeout_ms: { type: 'integer' }
    },
    ['command']
  ),
  fn(
    'WebSearch',
    'Search the web. Returns titles, URLs and snippets. Snippets can be stale or partial: open the pages you rely on with WebFetch and cite their URLs.',
    { query: { type: 'string' } },
    ['query']
  ),
  fn(
    'WebFetch',
    'Fetch a web page (or a JSON/text URL) and get its readable text, with links as "text (url)". Long pages come in parts: pass offset to read on.',
    { url: { type: 'string' }, offset: { type: 'integer', description: 'Character offset to continue from' } },
    ['url']
  ),
  fn(
    'TodoWrite',
    'Keep a short to-do list for multi-step work (the user sees it live). Send the whole list each time, with exactly one item in_progress while you work. Mark items completed only when they are really done and checked.',
    {
      todos: {
        type: 'array',
        items: {
          type: 'object',
          properties: { content: { type: 'string' }, status: { type: 'string', enum: ['pending', 'in_progress', 'completed'] } },
          required: ['content', 'status']
        }
      }
    },
    ['todos']
  ),
  fn(
    'TaskNote',
    'Save a fact you will need later in this task: a number, a total, a path, an ID, a decision and why. On long tasks older messages are folded away; your notes and plan stay in view to the end. Keep each note short and specific.',
    { note: { type: 'string', description: 'One fact, e.g. "Region 3 total is 1003 (data/part3.txt)"' } },
    ['note']
  )
]

export const NATIVE_NAMES = new Set(NATIVE_TOOLS.map((t) => t.function.name))
const READ_ONLY = new Set(['Read', 'LS', 'Glob', 'Grep', 'WebSearch', 'WebFetch', 'TodoWrite', 'TaskNote'])
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.venv', 'venv', '__pycache__', 'target', '.turbo', '.cache', 'coverage', '.idea', '.vscode'])

/** Commands that only read or build: Balanced mode runs them without asking. */
export const SAFE_COMMAND =
  /^(ls|dir|pwd|cat|type|head|tail|wc|echo|which|where|whoami|date|tree|node -v|node --version|npm -v|python3? --version|git (status|diff|log|show|branch|remote -v|rev-parse|blame)|npm (test|run (test|lint|build|typecheck|check|format:check))|pnpm (test|run (test|lint|build|typecheck|check)|lint|typecheck)|yarn (test|lint|build|typecheck)|bun (test|run (test|lint|build))|npx (tsc|vitest|jest|eslint|prettier --check)|pytest|python3? -m pytest|go (test|build|vet)|cargo (test|build|check|clippy)|tsc( |$)|get-childitem|get-content|select-string)/i

export function isRiskyCommand(command: string): boolean {
  const c = command.trim()
  return !SAFE_COMMAND.test(c) || /[|&;`]|\$\(|>/.test(c)
}

function resolvePath(cwd: string, p: unknown): string {
  const s = String(p ?? '').trim() || '.'
  return isAbsolute(s) ? s : resolve(cwd, s.replace(/^~(?=$|[\\/])/, process.env.HOME ?? process.env.USERPROFILE ?? '~'))
}

function inside(cwd: string, p: string): boolean {
  const rel = relative(cwd, p)
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
}

export function globToRegex(glob: string): RegExp {
  let rx = ''
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === '*' && glob[i + 1] === '*') {
      rx += '.*'
      i++
      if (glob[i + 1] === '/') i++
    } else if (c === '*') rx += '[^/]*'
    else if (c === '?') rx += '[^/]'
    else if (c === '{') {
      const end = glob.indexOf('}', i)
      if (end > i) {
        rx += `(${glob
          .slice(i + 1, end)
          .split(',')
          .map((x) => x.replace(/[.+^$()|[\]\\]/g, '\\$&'))
          .join('|')})`
        i = end
      } else rx += '\\{'
    } else rx += c.replace(/[.+^$()|[\]\\]/g, '\\$&')
  }
  return new RegExp(`^${rx}$`, 'i')
}

function* walk(root: string, limit = 25_000): Generator<string> {
  const stack = [root]
  let seen = 0
  while (stack.length && seen < limit) {
    const dir = stack.pop()!
    let entries: import('node:fs').Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) stack.push(join(dir, e.name))
      } else if (e.isFile()) {
        seen++
        yield join(dir, e.name)
      }
    }
  }
}

const rel = (cwd: string, p: string) => relative(cwd, p).split(sep).join('/') || '.'

function size(n: number): string {
  return n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`
}

export function runCommand(command: string, cwd: string, timeoutMs: number, signal: AbortSignal): Promise<{ text: string; code: number | null }> {
  return new Promise((done) => {
    const win = process.platform === 'win32'
    const child = win
      ? spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${command}`], { cwd, windowsHide: true })
      : spawn(process.env.SHELL || '/bin/bash', ['-lc', command], { cwd, env: { ...process.env, CI: process.env.CI ?? '1', FORCE_COLOR: '0', NO_COLOR: '1' } })
    let out = ''
    const add = (b: Buffer) => {
      if (out.length < 600_000) out += b.toString('utf8')
    }
    child.stdout?.on('data', add)
    child.stderr?.on('data', add)
    child.stdin?.end()
    const kill = () => {
      try {
        if (win && child.pid) spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true })
        else child.kill('SIGTERM')
      } catch {
        /* gone */
      }
    }
    const timer = setTimeout(() => {
      out += `\n[Stopped after ${Math.round(timeoutMs / 1000)}s: the command took too long. For servers and watchers, run them in the background or use a shorter check.]`
      kill()
    }, timeoutMs)
    const onAbort = () => kill()
    signal.addEventListener('abort', onAbort, { once: true })
    child.on('error', (err) => {
      clearTimeout(timer)
      done({ text: `Couldn't run the command: ${err.message}`, code: -1 })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
      // eslint-disable-next-line no-control-regex
      const text = out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '').trim() || '(no output)'
      // Long output: the end (errors, test summaries) matters most.
      const body = text.length > MAX_OUTPUT ? `… (${text.length - MAX_OUTPUT} earlier characters)\n${text.slice(-MAX_OUTPUT)}` : text
      done({ text: code === 0 ? `${body}\n[exit code 0]` : `${body}\n[exit code ${code}]`, code })
    })
  })
}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36'

async function webSearch(query: string, signal: AbortSignal): Promise<ToolOutput> {
  const q = query.trim()
  if (!q) return { text: 'query is required', error: true }
  const timeout = AbortSignal.any([signal, AbortSignal.timeout(15_000)])
  const tries: Array<() => Promise<string>> = [
    async () => {
      const r = await fetch('https://html.duckduckgo.com/html/', { method: 'POST', headers: { 'user-agent': UA, 'content-type': 'application/x-www-form-urlencoded' }, body: `q=${encodeURIComponent(q)}`, signal: timeout })
      if (!r.ok) throw new Error(`DuckDuckGo answered ${r.status}`)
      const hits = parseDuckDuckGo(await r.text())
      if (!hits.length) throw new Error('no results')
      return formatHits(q, hits)
    },
    async () => {
      const r = await fetch(`https://www.bing.com/search?q=${encodeURIComponent(q)}&setlang=en`, { headers: { 'user-agent': UA, 'accept-language': 'en-US,en' }, signal: timeout })
      if (!r.ok) throw new Error(`Bing answered ${r.status}`)
      return formatHits(q, parseBing(await r.text()))
    }
  ]
  const errors: string[] = []
  for (const t of tries) {
    try {
      return { text: await t() }
    } catch (e) {
      if (signal.aborted) throw e
      errors.push((e as Error).message)
    }
  }
  return { text: `The web search failed (${errors.join('; ')}). Try a different query, or open a site you know with WebFetch.`, error: true }
}

const fetchCache = new Map<string, { at: number; title: string; text: string }>()

async function webFetch(url: string, offset: number, signal: AbortSignal): Promise<ToolOutput> {
  let u: URL
  try {
    u = new URL(/^https?:\/\//i.test(url) ? url : `https://${url}`)
  } catch {
    return { text: `Not a valid URL: ${url}`, error: true }
  }
  if (!/^https?:$/.test(u.protocol)) return { text: 'Only http and https URLs can be fetched.', error: true }
  let hit = fetchCache.get(u.toString())
  if (!hit || Date.now() - hit.at > 10 * 60_000) {
    const r = await fetch(u, { headers: { 'user-agent': UA, accept: 'text/html,application/xhtml+xml,application/json,text/plain;q=0.9,*/*;q=0.5', 'accept-language': 'en-US,en;q=0.9' }, redirect: 'follow', signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]) })
    if (!r.ok) return { text: `${u.host} answered ${r.status} ${r.statusText}. The page may need a sign-in or block automated reads; try another source, or the Worky browser if it is available.`, error: true }
    const type = r.headers.get('content-type') ?? ''
    if (/pdf|image|audio|video|zip|octet-stream/.test(type)) return { text: `${u} is ${type.split(';')[0]}, not a page with text. Download it with Bash if you need the file.`, error: true }
    const body = (await r.text()).slice(0, 4_000_000)
    const html = /html|xml/.test(type) || /^\s*</.test(body)
    hit = { at: Date.now(), title: html ? htmlTitle(body) : '', text: html ? htmlToText(body, r.url || u.toString()) : body }
    fetchCache.set(u.toString(), hit)
    if (fetchCache.size > 60) fetchCache.delete(fetchCache.keys().next().value!)
  }
  const chunk = 20_000
  const from = Math.max(0, offset)
  const part = hit.text.slice(from, from + chunk)
  const more = hit.text.length > from + chunk ? `\n\n… ${hit.text.length - from - chunk} more characters. Call WebFetch again with offset=${from + chunk} to read on.` : ''
  return { text: `${hit.title ? `# ${hit.title}\n` : ''}Source: ${u}\n\n${part || '(no readable text)'}${more}` }
}

/**
 * Review before apply: works out what a file change would do, shows it as a diff and waits for
 * the person. Returns the tool's result when the change shouldn't go ahead (it can't apply, or
 * they said no), or nothing to go ahead.
 */
async function reviewChange(ctx: NativeContext, name: string, a: Record<string, any>): Promise<ToolOutput | null> {
  const file = resolvePath(ctx.cwd, a.file_path)
  const existed = existsSync(file)
  let before = ''
  let after = ''
  if (name === 'Edit') {
    if (!existed) return null // the tool itself says there's no such file
    if (isDocument(file)) return null
    before = readFileSync(file, 'utf8')
    after = before
    const edits: Array<{ old_string?: string; new_string?: string; replace_all?: boolean }> = Array.isArray(a.edits) && a.edits.length ? a.edits : [{ old_string: a.old_string, new_string: a.new_string, replace_all: a.replace_all }]
    for (const e of edits) {
      const r = applyEdit(after, String(e.old_string ?? ''), String(e.new_string ?? ''), Boolean(e.replace_all))
      if (r.error) return null // let the tool report the problem, without asking first
      after = r.text
    }
  } else if (name === 'Write') {
    before = existed && statSync(file).size < 2_000_000 && !isDocument(file) ? readFileSync(file, 'utf8') : ''
    after = String(a.content ?? '')
  } else {
    if (!WRITABLE.has(file.slice(file.lastIndexOf('.')).toLowerCase())) return null // the tool explains
    // WriteDocument: what goes in, as text (the Markdown, or the rows as CSV).
    after = typeof a.content === 'string' ? a.content : (Array.isArray(a.sheets) ? a.sheets : []).map((sh: { name?: string; rows?: unknown[][] }) => `# ${sh.name ?? 'Sheet'}\n${(sh.rows ?? []).map((r) => (Array.isArray(r) ? r.join(', ') : '')).join('\n')}`).join('\n\n')
  }
  const d = lineDiff(before, after)
  if (existed && !d.diff && name !== 'WriteDocument') return { text: `${rel(ctx.cwd, file)} already has exactly this content, so nothing was changed.` }
  const answer = await ctx.approve(name, { file_path: file, diff: d.diff, additions: d.additions, deletions: d.deletions, newFile: !existed, truncated: d.truncated })
  if (answer.behavior === 'deny') return { text: `${answer.message} (The change to ${rel(ctx.cwd, file)} was not made.)`, error: true }
  return null
}

/** Numbered lines around where `snippet` now sits in the file, for the Edit result. */
function changedView(text: string, snippet: string): string {
  const firstLine = snippet.split('\n').find((l) => l.trim())?.trim()
  if (!firstLine) return ''
  const lines = text.split(/\r?\n/)
  const at = lines.findIndex((l) => l.includes(firstLine))
  if (at < 0) return ''
  const from = Math.max(0, at - 2)
  const to = Math.min(lines.length, at + snippet.split('\n').length + 2)
  const width = String(to).length
  return lines
    .slice(from, to)
    .map((l, i) => `${String(from + i + 1).padStart(width)}\t${l}`)
    .join('\n')
}

export async function runNative(ctx: NativeContext, name: string, a: Record<string, any>): Promise<ToolOutput> {
  const cwd = ctx.cwd
  // Permission mode: Read only never writes; Balanced asks for commands outside the safe list and
  // for writes outside the workspace; Full access never asks.
  if (!READ_ONLY.has(name)) {
    if (ctx.autonomy === 'readonly') return { text: 'This chat is in Read only mode, so files can’t be changed and commands can’t run. Explain what you would do instead.', error: true }
    const outside = (name === 'Write' || name === 'Edit' || name === 'WriteDocument') && !inside(cwd, resolvePath(cwd, a.file_path))
    const risky = name === 'Bash' ? isRiskyCommand(String(a.command ?? '')) : outside
    const writes = name === 'Write' || name === 'Edit' || name === 'WriteDocument'
    if (writes && ctx.reviewEdits) {
      const review = await reviewChange(ctx, name, a)
      if (review) return review
    } else if (ctx.autonomy === 'balanced' && ctx.approvals && risky) {
      const answer = await ctx.approve(name, name === 'Bash' ? { command: a.command, description: a.description } : { file_path: resolvePath(cwd, a.file_path) })
      if (answer.behavior === 'deny') return { text: answer.message, error: true }
    }
  }
  switch (name) {
    case 'Read': {
      const file = resolvePath(cwd, a.file_path)
      if (!existsSync(file)) return { text: `No file at ${file}. Use Glob to find the right path.`, error: true }
      const st = statSync(file)
      if (st.isDirectory()) return { text: `${file} is a folder; use LS.`, error: true }
      if (st.size > 25_000_000) return { text: `${file} is ${size(st.size)}, too large to read. Use Grep or Bash (head, tail) on it.`, error: true }
      if (isDocument(file)) {
        try {
          const text = await readDocument(file)
          ctx.readFiles.add(file)
          const lines = text.split('\n')
          const from = Math.max(1, Number(a.offset) || 1)
          const count = Math.min(Number(a.limit) || 1500, 4000)
          const body = lines.slice(from - 1, from - 1 + count).join('\n')
          const more = from - 1 + count < lines.length ? `\n… (${lines.length - (from - 1 + count)} more lines; continue with offset=${from + count})` : ''
          return { text: clip(body + more, 70_000) }
        } catch (err) {
          return { text: `Couldn’t read ${file} as a document: ${(err as Error).message}`, error: true }
        }
      }
      const raw = readFileSync(file)
      if (raw.subarray(0, 8000).includes(0)) return { text: `${file} is a binary file (${size(st.size)}).`, error: true }
      ctx.readFiles.add(file)
      const lines = raw.toString('utf8').split(/\r?\n/)
      const from = Math.max(1, Number(a.offset) || 1)
      const count = Math.min(Number(a.limit) || 1500, 4000)
      const slice = lines.slice(from - 1, from - 1 + count)
      const body = slice.map((l, i) => `${String(from + i).padStart(5)}\t${l.length > 2000 ? l.slice(0, 2000) + '…' : l}`).join('\n')
      const more = from - 1 + count < lines.length ? `\n… (${lines.length - (from - 1 + count)} more lines; continue with offset=${from + count})` : ''
      return { text: clip(body + more, 70_000) || '(empty file)' }
    }
    case 'LS': {
      const dir = resolvePath(cwd, a.path)
      if (!existsSync(dir)) return { text: `No folder at ${dir}.`, error: true }
      const entries = readdirSync(dir, { withFileTypes: true })
        .filter((e) => e.name !== '.git')
        .sort((x, y) => Number(y.isDirectory()) - Number(x.isDirectory()) || x.name.localeCompare(y.name))
      const shown = entries.slice(0, 400).map((e) => {
        if (e.isDirectory()) return `${e.name}/`
        try {
          return `${e.name}  (${size(statSync(join(dir, e.name)).size)})`
        } catch {
          return e.name
        }
      })
      return { text: (shown.join('\n') || '(empty)') + (entries.length > 400 ? `\n… ${entries.length - 400} more` : '') }
    }
    case 'Glob': {
      const pattern = String(a.pattern ?? '**/*').replace(/^\.\//, '')
      const rx = globToRegex(pattern)
      const hits: string[] = []
      for (const f of walk(cwd)) {
        const r = rel(cwd, f)
        if (rx.test(r) || (!pattern.includes('/') && rx.test(r.split('/').pop()!))) hits.push(r)
        if (hits.length >= 300) break
      }
      return { text: hits.join('\n') || `No files match ${pattern}.` }
    }
    case 'Grep': {
      let rx: RegExp
      try {
        rx = new RegExp(String(a.pattern ?? ''), 'i')
      } catch (err) {
        return { text: `Invalid regular expression: ${(err as Error).message}. Escape special characters like ( [ { . * +`, error: true }
      }
      const root = resolvePath(cwd, a.path)
      if (!existsSync(root)) return { text: `No file or folder at ${root}.`, error: true }
      const only = a.glob ? globToRegex(String(a.glob)) : null
      const around = Math.max(0, Math.min(5, Number(a.context) || 0))
      const files = statSync(root).isFile() ? [root] : [...walk(root)]
      const hits: string[] = []
      let matches = 0
      for (const f of files) {
        const r = rel(cwd, f)
        if (only && !only.test(r) && !only.test(r.split('/').pop()!)) continue
        let text: string
        try {
          if (statSync(f).size > 2_000_000) continue
          text = readFileSync(f, 'utf8')
        } catch {
          continue
        }
        if (text.includes('\u0000')) continue
        const lines = text.split(/\r?\n/)
        for (let i = 0; i < lines.length && matches < 200; i++) {
          if (!rx.test(lines[i])) continue
          matches++
          if (around) {
            const from = Math.max(0, i - around)
            const to = Math.min(lines.length, i + around + 1)
            hits.push(`${r}:${i + 1}:\n${lines.slice(from, to).map((l, k) => `${from + k + 1 === i + 1 ? '>' : ' '} ${from + k + 1}: ${l.slice(0, 240)}`).join('\n')}`)
          } else hits.push(`${r}:${i + 1}: ${lines[i].trim().slice(0, 240)}`)
        }
        if (matches >= 200) break
      }
      return { text: hits.length ? hits.join('\n') + (matches >= 200 ? '\n… (stopped at 200 matches; narrow the pattern or path)' : '') : 'No matches.' }
    }
    case 'Write': {
      const file = resolvePath(cwd, a.file_path)
      const content = String(a.content ?? '')
      const existed = existsSync(file)
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, content)
      ctx.readFiles.add(file)
      return { text: `${existed ? 'Replaced' : 'Created'} ${rel(cwd, file)} (${content.split('\n').length} lines).` }
    }
    case 'WriteDocument': {
      const file = resolvePath(cwd, a.file_path)
      const ext = file.slice(file.lastIndexOf('.')).toLowerCase()
      if (!WRITABLE.has(ext)) return { text: `WriteDocument makes .docx, .xlsx and .csv files. For other text files use Write.`, error: true }
      try {
        const bytes = await writeDocument(file, { content: a.content, sheets: Array.isArray(a.sheets) ? a.sheets : undefined })
        const existed = existsSync(file)
        mkdirSync(dirname(file), { recursive: true })
        writeFileSync(file, bytes)
        ctx.readFiles.add(file)
        const what = ext === '.docx' ? 'Word document' : ext === '.xlsx' ? `Excel workbook (${(a.sheets ?? []).length || 1} sheet${(a.sheets ?? []).length > 1 ? 's' : ''})` : 'CSV file'
        return { text: `${existed ? 'Replaced' : 'Created'} ${rel(cwd, file)}: a ${what}, ${size(bytes.length)}. Read it back to check the content if it matters.` }
      } catch (err) {
        return { text: `Couldn’t write ${file}: ${(err as Error).message}`, error: true }
      }
    }
    case 'Edit': {
      const file = resolvePath(cwd, a.file_path)
      if (!existsSync(file)) return { text: `No file at ${file}. Use Write to create it.`, error: true }
      if (isDocument(file)) return { text: `${rel(cwd, file)} is a document, not plain text. Read it, then write a new version with WriteDocument.`, error: true }
      let text = readFileSync(file, 'utf8')
      const edits: Array<{ old_string?: string; new_string?: string; replace_all?: boolean }> = Array.isArray(a.edits) && a.edits.length ? a.edits : [{ old_string: a.old_string, new_string: a.new_string, replace_all: a.replace_all }]
      let loose = 0
      for (let i = 0; i < edits.length; i++) {
        const e = edits[i]
        const r = applyEdit(text, String(e.old_string ?? ''), String(e.new_string ?? ''), Boolean(e.replace_all))
        if (r.error) return { text: `${edits.length > 1 ? `Edit ${i + 1} of ${edits.length}: ` : ''}${r.error}\nNothing was changed.`, error: true }
        if (r.loose) loose++
        text = r.text
      }
      writeFileSync(file, text)
      ctx.readFiles.add(file)
      const note = loose ? ` ${loose === edits.length ? 'It' : `${loose} of them`} matched only after ignoring indentation or spaces at line ends, and the new text was indented to fit.` : ''
      // The changed lines as they now read, so the next edit nearby needs no fresh Read.
      const last = String(edits[edits.length - 1].new_string ?? '')
      const view = last.trim() && last.split('\n').length <= 30 ? changedView(text, last) : ''
      return { text: `Edited ${rel(cwd, file)} (${edits.length} change${edits.length === 1 ? '' : 's'}).${note}${view ? `\nThe last change now reads:\n${view}` : ''}` }
    }
    case 'Bash': {
      const timeout = Math.min(Math.max(Number(a.timeout_ms) || 300_000, 5_000), 30 * 60_000)
      const r = await runCommand(String(a.command ?? ''), cwd, timeout, ctx.signal)
      return { text: r.text, error: r.code !== 0 }
    }
    case 'WebSearch':
      return await webSearch(String(a.query ?? ''), ctx.signal)
    case 'WebFetch':
      return await webFetch(String(a.url ?? ''), Number(a.offset) || 0, ctx.signal)
    case 'TodoWrite': {
      const todos = Array.isArray(a.todos) ? a.todos : []
      if (!todos.length) return { text: 'todos is empty.', error: true }
      const mark = (s: string) => (s === 'completed' ? '☑' : s === 'in_progress' ? '▶' : '☐')
      return { text: `Plan updated:\n${todos.map((t: { content?: string; status?: string }) => `${mark(String(t.status))} ${t.content}`).join('\n')}` }
    }
    case 'TaskNote': {
      const note = String(a.note ?? '').trim()
      return note ? { text: `Noted: ${note.slice(0, 300)}` } : { text: 'note is empty.', error: true }
    }
  }
  return { text: `Unknown tool ${name}.`, error: true }
}

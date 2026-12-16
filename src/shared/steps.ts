/**
 * How the work log describes an agent's steps: one plain name per tool whichever agent ran it,
 * a verb for "doing" and "done", the target shown the way people read it (a file name before its
 * folder, a command in code type), and a one-line summary of the whole run.
 */

/** Each agent's built-in tools under one plain name (Claude Code, Codex, OpenCode, Antigravity). */
export const TOOL_NAMES: Record<string, string> = {
  // Commands
  Bash: 'Run command',
  bash: 'Run command',
  run_command: 'Run command',
  shell: 'Run command',
  SlashCommand: 'Run command',
  BashOutput: 'Check command',
  command_status: 'Check command',
  read_terminal: 'Check command',
  send_command_input: 'Send input',
  KillShell: 'Stop command',
  KillBash: 'Stop command',
  // Reading
  Read: 'Read file',
  read: 'Read file',
  read_file: 'Read file',
  view_file: 'Read file',
  view_file_outline: 'Read file',
  view_code_item: 'Read file',
  // Editing
  Edit: 'Edit file',
  edit: 'Edit file',
  MultiEdit: 'Edit file',
  multiedit: 'Edit file',
  replace_file_content: 'Edit file',
  multi_replace_file_content: 'Edit file',
  patch: 'Edit files',
  apply_patch: 'Edit files',
  NotebookEdit: 'Edit notebook',
  Write: 'Write file',
  write: 'Write file',
  write_to_file: 'Write file',
  WriteDocument: 'Write document',
  // Finding
  Grep: 'Search code',
  grep: 'Search code',
  grep_search: 'Search code',
  codebase_search: 'Search code',
  codesearch: 'Search code',
  search_in_file: 'Search code',
  Glob: 'Find files',
  glob: 'Find files',
  find_by_name: 'Find files',
  LS: 'List files',
  list: 'List files',
  list_dir: 'List files',
  lsp_diagnostics: 'Check problems',
  // The web
  WebFetch: 'Fetch page',
  webfetch: 'Fetch page',
  read_url_content: 'Fetch page',
  view_content_chunk: 'Fetch page',
  WebSearch: 'Web search',
  websearch: 'Web search',
  search_web: 'Web search',
  open_browser_url: 'Open page',
  read_browser_page: 'Read page',
  capture_browser_screenshot: 'Screenshot',
  browser_subagent: 'Browser agent',
  // Planning and helpers
  TodoWrite: 'Update plan',
  TaskNote: 'Note',
  todowrite: 'Update plan',
  todoread: 'Read plan',
  update_plan: 'Update plan',
  ExitPlanMode: 'Share plan',
  Task: 'Sub-agent',
  task: 'Sub-agent',
  Skill: 'Use skill',
  skill: 'Use skill',
  AskUserQuestion: 'Ask you',
  notify_user: 'Notify',
  create_memory: 'Saved to memory',
  update_memory: 'Saved to memory',
  generate_image: 'Generate image'
}

/** "create_issue" / "createIssue" → "Create issue". */
export function humanTool(tool: string): string {
  const words = tool
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .toLowerCase()
  return words ? words[0].toUpperCase() + words.slice(1) : tool
}

/** A step's plain name, also for steps saved before a tool had one ("read_file" → "Read file"). */
/** Worky's own tools, by the plain names the work log shows. */
export const WORKY_NAMES: Record<string, string> = {
  computer_observe: 'Read the screen',
  computer_find: 'Find on screen',
  computer_read: 'Read text on screen',
  computer_click: 'Click on screen',
  computer_set_value: 'Fill in',
  computer_type: 'Type on screen',
  computer_key: 'Press keys',
  computer_scroll: 'Scroll on screen',
  computer_open: 'Open',
  computer_focus: 'Switch window',
  computer_wait: 'Wait',
  computer_look: 'Look at the screen',
  computer_point: 'Point out on screen',
  computer_screenshot: 'Look at the screen',
  computer_shot: 'Look at the screen',
  browser_search: 'Search the web',
  browser_navigate: 'Open page',
  browser_snapshot: 'Inspect page',
  browser_read: 'Read page',
  browser_find: 'Find on page',
  browser_click: 'Click',
  browser_type: 'Type',
  browser_fill_form: 'Fill form',
  browser_select_option: 'Choose option',
  browser_hover: 'Hover',
  browser_press: 'Press key',
  browser_scroll: 'Scroll',
  browser_wait_for: 'Wait for page',
  browser_screenshot: 'Screenshot',
  browser_back: 'Go back',
  browser_forward: 'Go forward',
  browser_reload: 'Reload page',
  browser_ask_user: 'Handed you the browser',
  worky_open_file: 'Show file',
  worky_notify: 'Notify',
  worky_artifact: 'Publish artifact',
  worky_remember: 'Saved to memory'
}

export function plainToolName(name: string): string {
  if (TOOL_NAMES[name]) return TOOL_NAMES[name]
  if (WORKY_NAMES[name]) return WORKY_NAMES[name]
  // Older chats name Worky's tools as MCP tools ("mcp__worky__computer_open").
  const worky = /^mcp__worky__(.+)$/.exec(name)
  if (worky) return plainToolName(worky[1])
  return /^[a-z]+(_[a-z]+)+$|^[a-z]+([A-Z][a-z]+)+$/.test(name) ? humanTool(name) : name
}

export type StepKind =
  | 'read'
  | 'edit'
  | 'write'
  | 'command'
  | 'search'
  | 'list'
  | 'web'
  | 'browser'
  | 'screen'
  | 'plan'
  | 'agent'
  | 'memory'
  | 'notify'
  | 'artifact'
  | 'app'
  | 'other'

type Target = 'file' | 'dir' | 'command' | 'query' | 'url' | 'text' | 'none'
interface Verb {
  kind: StepKind
  doing: string
  done: string
  target: Target
}

const v = (kind: StepKind, doing: string, done: string, target: Target): Verb => ({ kind, doing, done, target })

const VERBS: Record<string, Verb> = {
  'Read file': v('read', 'Reading', 'Read', 'file'),
  'Edit file': v('edit', 'Editing', 'Edited', 'file'),
  'Edit files': v('edit', 'Editing', 'Edited', 'text'),
  'Edit notebook': v('edit', 'Editing', 'Edited', 'file'),
  'Write file': v('write', 'Writing', 'Wrote', 'file'),
  'Write document': v('write', 'Creating', 'Created', 'file'),
  'Run command': v('command', 'Running', 'Ran', 'command'),
  'Check command': v('command', 'Checking', 'Checked', 'text'),
  'Send input': v('command', 'Sending input', 'Sent input', 'text'),
  'Stop command': v('command', 'Stopping', 'Stopped', 'text'),
  'Search code': v('search', 'Searching for', 'Searched for', 'query'),
  'Find files': v('search', 'Finding', 'Found', 'query'),
  'List files': v('list', 'Listing', 'Listed', 'dir'),
  'Check problems': v('search', 'Checking problems in', 'Checked problems in', 'file'),
  'Fetch page': v('web', 'Fetching', 'Fetched', 'url'),
  'Web search': v('web', 'Searching the web for', 'Searched the web for', 'query'),
  'Search the web': v('web', 'Searching the web for', 'Searched the web for', 'query'),
  'Open page': v('browser', 'Opening', 'Opened', 'url'),
  'Inspect page': v('browser', 'Inspecting the page', 'Inspected the page', 'none'),
  'Read page': v('browser', 'Reading the page', 'Read the page', 'none'),
  'Find on page': v('browser', 'Finding', 'Found', 'query'),
  Click: v('browser', 'Clicking', 'Clicked', 'text'),
  Type: v('browser', 'Typing', 'Typed', 'query'),
  'Fill form': v('browser', 'Filling', 'Filled', 'text'),
  'Choose option': v('browser', 'Choosing', 'Chose', 'query'),
  Hover: v('browser', 'Pointing at', 'Pointed at', 'text'),
  'Press key': v('browser', 'Pressing', 'Pressed', 'text'),
  Scroll: v('browser', 'Scrolling', 'Scrolled', 'text'),
  'Wait for page': v('browser', 'Waiting for', 'Waited for', 'text'),
  Screenshot: v('browser', 'Taking a screenshot', 'Took a screenshot', 'none'),
  'Go back': v('browser', 'Going back', 'Went back', 'none'),
  'Go forward': v('browser', 'Going forward', 'Went forward', 'none'),
  'Reload page': v('browser', 'Reloading', 'Reloaded', 'none'),
  'Handed you the browser': v('browser', 'Waiting for you in the browser', 'Handed you the browser', 'text'),
  'Browser agent': v('browser', 'Browsing', 'Browsed', 'text'),
  'Show file': v('read', 'Opening', 'Opened', 'file'),
  Notify: v('notify', 'Notifying you', 'Notified you', 'text'),
  'Publish artifact': v('artifact', 'Publishing', 'Published', 'text'),
  'Saved to memory': v('memory', 'Saving to memory', 'Saved to memory', 'none'),
  'Update plan': v('plan', 'Updating the plan', 'Updated the plan', 'text'),
  'Read plan': v('plan', 'Reading the plan', 'Read the plan', 'none'),
  'Share plan': v('plan', 'Sharing the plan', 'Shared the plan', 'none'),
  'Sub-agent': v('agent', 'Working with a sub-agent on', 'Sub-agent', 'text'),
  'Use skill': v('agent', 'Using skill', 'Used skill', 'text'),
  'Ask you': v('notify', 'Asking you', 'Asked you', 'text'),
  'Generate image': v('artifact', 'Generating an image', 'Generated an image', 'text'),
  // Computer use
  'Read the screen': v('screen', 'Reading the screen', 'Read the screen', 'none'),
  'Find on screen': v('screen', 'Looking for', 'Found', 'query'),
  'Read text on screen': v('screen', 'Reading the text on screen', 'Read the text on screen', 'none'),
  'Fill in': v('screen', 'Filling in', 'Filled in', 'query'),
  // Older chats (0.9.0) used screenshots.
  'Look at the screen': v('screen', 'Looking at the screen', 'Looked at the screen', 'none'),
  'Zoom in on the screen': v('screen', 'Zooming in', 'Zoomed in on the screen', 'none'),
  'Read window controls': v('screen', 'Reading the window', 'Read the window', 'none'),
  'Click on screen': v('screen', 'Clicking', 'Clicked', 'text'),
  'Move the mouse': v('screen', 'Pointing at', 'Pointed at', 'text'),
  Drag: v('screen', 'Dragging', 'Dragged', 'none'),
  'Type on screen': v('screen', 'Typing', 'Typed', 'query'),
  'Press keys': v('screen', 'Pressing', 'Pressed', 'text'),
  'Scroll on screen': v('screen', 'Scrolling', 'Scrolled', 'none'),
  Open: v('screen', 'Opening', 'Opened', 'text'),
  'Switch window': v('screen', 'Switching to', 'Switched to', 'text'),
  Wait: v('screen', 'Waiting for', 'Waited for', 'text')
}

export interface StepView {
  kind: StepKind
  /** "Read", "Running", "Searched for". */
  verb: string
  /** What it acted on, as people read it: "SKILL.md", "npm test", "“useAuth”". */
  target: string
  /** Shown after the target, quieter: a file's folder, or the connected app's name. */
  where?: string
  /** Set in code type (commands, file names). */
  mono: boolean
}

/** "C:\Users\me\x" and "/Users/me/x" → "~/x"; forward slashes everywhere. */
export function tidyPath(p: string, root?: string | null): string {
  let s = p.trim()
  if (root) {
    const base = root.replace(/[\\/]+$/, '')
    for (const sep of ['/', '\\']) if (s.startsWith(base + sep)) s = s.slice(base.length + 1)
  }
  return s
    .replace(/^[A-Za-z]:\\Users\\[^\\]+/, '~')
    .replace(/^\/(?:Users|home)\/[^/]+/, '~')
    .replace(/\\/g, '/')
}

/** A folder path cut from the left: "~/.gemini/config/plugins/x/skills" → "…/plugins/x/skills". */
export function shortFolder(dir: string, max = 36): string {
  if (dir.length <= max) return dir
  const parts = dir.split('/')
  let out = parts.pop() ?? ''
  while (parts.length && (parts.at(-1)!.length + out.length + 1) <= max - 2) out = `${parts.pop()}/${out}`
  return `…/${out}`
}

function splitFile(path: string, root?: string | null): { name: string; dir?: string } {
  const p = tidyPath(path, root).replace(/\/+$/, '')
  const i = p.lastIndexOf('/')
  if (i < 0) return { name: p }
  return { name: p.slice(i + 1) || p, dir: shortFolder(p.slice(0, i) || '/') }
}

function hostPath(url: string): string {
  try {
    const u = new URL(url)
    const path = u.pathname === '/' ? '' : u.pathname
    return (u.host.replace(/^www\./, '') + path).slice(0, 80)
  } catch {
    return url
  }
}

const quote = (s: string) => (s ? `“${s.replace(/^["“']|["”']$/g, '')}”` : '')

/** One step as the work log shows it. */
export function describeStep(t: { name: string; title?: string; status: string; connector?: string }, root?: string | null): StepView {
  const name = plainToolName(t.name)
  const running = t.status === 'running'
  const title = (t.title ?? '').trim()
  // Connected apps: "Linear · Create issue" → "Create issue", in Linear.
  const app = name.match(/^(.+?) · (.+)$/)
  if (app) return { kind: 'app', verb: app[2], target: title && !/^[{[]/.test(title) ? title : '', where: app[1], mono: false }
  const verb = VERBS[name]
  if (!verb) return { kind: 'other', verb: name, target: title, mono: false }
  const said = running ? verb.doing : verb.done
  switch (verb.target) {
    case 'file': {
      if (!title) return { kind: verb.kind, verb: said, target: 'a file', mono: false }
      const f = splitFile(title, root)
      return { kind: verb.kind, verb: said, target: f.name, where: f.dir, mono: true }
    }
    case 'dir': {
      const d = tidyPath(title || '.', root)
      return { kind: verb.kind, verb: said, target: d === '.' || d === '' ? 'the project' : shortFolder(d, 48), mono: d !== '.' && d !== '' }
    }
    case 'command':
      return { kind: verb.kind, verb: said, target: title.replace(/\s+/g, ' '), mono: true }
    case 'query':
      return { kind: verb.kind, verb: said, target: quote(title), mono: false }
    case 'url':
      return { kind: verb.kind, verb: said, target: hostPath(title), mono: false }
    case 'text':
      return { kind: verb.kind, verb: said, target: title, mono: false }
    default:
      return { kind: verb.kind, verb: said, target: '', mono: false }
  }
}

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? `${/^[aeiou]/i.test(one) ? 'an' : 'a'} ${one}` : `${n} ${many}`)

/**
 * The whole run in one line: "Edited 3 files, ran 2 commands and read 6 files". Most telling
 * first; at most three parts.
 */
export function summarizeSteps(steps: Array<{ name: string; title?: string; status: string; connector?: string }>, appName?: (id: string) => string): string {
  const files = { edit: new Set<string>(), write: new Set<string>(), read: new Set<string>() }
  let commands = 0
  let searches = 0
  let web = 0
  let browser = 0
  let screen = 0
  const apps = new Set<string>()
  let other = 0
  for (const s of steps) {
    const d = describeStep(s)
    const key = `${d.where ?? ''}/${d.target}`
    if (d.kind === 'edit') files.edit.add(key)
    else if (d.kind === 'write') files.write.add(key)
    else if (d.kind === 'read') files.read.add(key)
    else if (d.kind === 'command') commands++
    else if (d.kind === 'search' || d.kind === 'list') searches++
    else if (d.kind === 'web') web++
    else if (d.kind === 'browser') browser++
    else if (d.kind === 'screen') screen++
    else if (d.kind === 'app') apps.add(s.connector ? (appName?.(s.connector) ?? d.where ?? s.connector) : (d.where ?? 'an app'))
    else other++
  }
  const parts: string[] = []
  if (files.edit.size) parts.push(`edited ${plural(files.edit.size, 'file')}`)
  if (files.write.size) parts.push(`created ${plural(files.write.size, 'file')}`)
  if (apps.size) {
    const list = [...apps]
    parts.push(`used ${list.length === 1 ? list[0] : list.length === 2 ? `${list[0]} and ${list[1]}` : `${list[0]}, ${list[1]} and ${list.length - 2} more`}`)
  }
  if (screen) parts.push(`took ${plural(screen, 'step')} on your screen`)
  if (browser) parts.push(`took ${plural(browser, 'step')} in the browser`)
  if (commands) parts.push(`ran ${plural(commands, 'command')}`)
  if (files.read.size) parts.push(`read ${plural(files.read.size, 'file')}`)
  if (web) parts.push(`checked ${plural(web, 'web source')}`)
  if (searches) parts.push(`searched ${searches === 1 ? 'once' : searches === 2 ? 'twice' : `${searches} times`}`)
  if (!parts.length) return other ? `${other} step${other === 1 ? '' : 's'}` : 'Worked'
  const shown = parts.slice(0, 3)
  const text = shown.length === 1 ? shown[0] : `${shown.slice(0, -1).join(', ')} and ${shown.at(-1)}`
  return text[0].toUpperCase() + text.slice(1)
}

export type PlanItem = { text: string; status: 'done' | 'active' | 'todo' }

/**
 * An agent's to-do list from its latest plan step: Claude Code's TodoWrite and OpenCode's
 * todowrite (JSON input with todos), or Codex's plan (☑/☐ lines). The input may be clipped, so
 * a JSON read falls back to picking the items out one by one.
 */
export function parsePlan(t: { input?: string; output?: string }): PlanItem[] {
  const fromLines = (text?: string) =>
    (text ?? '')
      .split('\n')
      .map((l) => l.match(/^\s*([☑☐✓✔◻□]|\[[ xX]\])\s+(.+)$/))
      .filter((m): m is RegExpMatchArray => Boolean(m))
      .map((m) => ({ text: m[2].trim(), status: (/[☑✓✔]|\[[xX]\]/.test(m[1]) ? 'done' : 'todo') as PlanItem['status'] }))
  const status = (s: unknown): PlanItem['status'] => (s === 'completed' || s === 'done' ? 'done' : s === 'in_progress' || s === 'active' ? 'active' : 'todo')
  if (t.input) {
    try {
      const todos = (JSON.parse(t.input) as { todos?: Array<{ content?: string; text?: string; status?: string; activeForm?: string }> }).todos
      if (Array.isArray(todos) && todos.length) return todos.filter((x) => x.content || x.text).map((x) => ({ text: String(x.content ?? x.text), status: status(x.status) }))
    } catch {
      // Clipped JSON: read the items that made it through.
      const items = [...t.input.matchAll(/"content"\s*:\s*"((?:[^"\\]|\\.)*)"[^{}]*?"status"\s*:\s*"(\w+)"/g)].map((m) => ({ text: JSON.parse(`"${m[1]}"`) as string, status: status(m[2]) }))
      if (items.length) return items
    }
  }
  const lines = fromLines(t.output)
  // Codex marks nothing as in progress: the first open item is the one being worked on.
  const firstOpen = lines.findIndex((l) => l.status === 'todo')
  return lines.map((l, i) => (i === firstOpen ? { ...l, status: 'active' as const } : l))
}

/** Where a step points, so it can be opened: a file in the Files panel, a page in the browser. */
export interface StepTarget {
  file?: string
  url?: string
}

/** The file or page a step acted on, from its input (JSON or plain text). */
export function stepTarget(tool: { name: string; input?: string }): StepTarget {
  let args: Record<string, unknown> = {}
  try {
    const parsed = tool.input ? JSON.parse(tool.input) : {}
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) args = parsed as Record<string, unknown>
  } catch {
    /* plain text input */
  }
  const str = (k: string) => (typeof args[k] === 'string' && (args[k] as string).trim() ? (args[k] as string).trim() : undefined)
  const url = str('url') ?? (tool.input && /^https?:\/\/\S+$/.test(tool.input.trim()) ? tool.input.trim() : undefined)
  const file = str('file_path') ?? str('filePath') ?? str('notebook_path') ?? (/^(read|write|edit|ls)$/i.test(plainToolName(tool.name)) ? str('path') : undefined)
  return { ...(file && !/[*?]/.test(file) ? { file } : {}), ...(url && /^https?:\/\//i.test(url) ? { url } : {}) }
}

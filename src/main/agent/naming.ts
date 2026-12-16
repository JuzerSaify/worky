import { CONNECTORS } from '@shared/connectors'
import { TOOL_NAMES, WORKY_NAMES, humanTool } from '@shared/steps'

/**
 * How the agent's tool calls read in the work log: a plain name per tool ("Click on screen",
 * "Linear · Create issue") and a short title for what it acted on (a path, a command, a query).
 */

/** Names of the connectors a run can use (catalog and custom). */
const connectorNames = new Map<string, string>(CONNECTORS.map((c) => [c.id, c.name]))
export function registerConnectors(list: Array<{ id: string; name: string }>) {
  for (const c of list) connectorNames.set(c.id, c.name)
}

/** "mcp__linear__create_issue" → "Linear · Create issue"; native and Worky tools by their plain name. */
export function prettyToolName(name: string): string {
  if (WORKY_NAMES[name]) return WORKY_NAMES[name]
  if (name.startsWith('mcp__')) {
    const [, server, ...rest] = name.split('__')
    return `${connectorNames.get(server) ?? server} · ${humanTool(rest.join('__'))}`
  }
  return TOOL_NAMES[name] ?? humanTool(name)
}

/** "ctrl+shift+s" → "Ctrl+Shift+S", "enter" → "Enter". */
export function prettyKeys(keys: string): string {
  return keys
    .split(/\s*\+\s*/)
    .filter(Boolean)
    .map((k) => (k.length === 1 ? k.toUpperCase() : k[0].toUpperCase() + k.slice(1).toLowerCase()))
    .join('+')
}

/**
 * A better title once a step has run: a click by id says only "#12" up front, and its result names
 * the control ("Clicked button "Save""). Undefined when the first title was already right.
 */
export function doneTitle(name: string, input: unknown, output: string): string | undefined {
  const i = (input ?? {}) as Record<string, any>
  if (!/^computer_(click|point|set_value)$/.test(name) || i.label || i.name) return undefined
  const first = output.split('\n')[0] ?? ''
  const m = /"([^"]{1,80})"/.exec(first)
  return m ? m[1] : undefined
}

function short(v: unknown): string {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim()
  return s.length > 120 ? `${s.slice(0, 119)}…` : s
}

/** What a step acted on, for the work log. */
export function toolTitle(name: string, input: any): string {
  const i = input ?? {}
  switch (name) {
    case 'Bash':
      return short(i.command)
    case 'Read':
    case 'Edit':
    case 'Write':
    case 'WriteDocument':
      return short(i.file_path)
    case 'Grep':
    case 'Glob':
      return short(i.pattern)
    case 'LS':
      return short(i.path ?? '.')
    case 'WebFetch':
    case 'browser_navigate':
      return short(i.url)
    case 'WebSearch':
    case 'browser_search':
      return short(i.query)
    case 'TodoWrite':
      return Array.isArray(i.todos) ? `${i.todos.length} items` : ''
    case 'TaskNote':
      return short(i.note)
    case 'browser_find':
      return short(i.text)
    case 'browser_read':
      return short(i.selector ?? '')
    case 'browser_click':
    case 'browser_hover':
      return i.text ? short(i.text) : i.id != null ? `#${i.id}` : short(i.selector ?? '')
    case 'browser_type':
      return short(i.value ?? i.text)
    case 'browser_fill_form':
      return Array.isArray(i.fields) ? `${i.fields.length} field${i.fields.length === 1 ? '' : 's'}` : ''
    case 'browser_select_option':
      return short(i.option)
    case 'browser_wait_for':
      return short(i.text ?? i.selector ?? '')
    case 'browser_press':
      return short(i.key)
    case 'browser_scroll':
      return i.id != null ? `to #${i.id}` : short(i.direction ?? 'down')
    case 'computer_open':
      return short(i.target)
    case 'computer_type':
      return short(i.text)
    case 'computer_find':
      return short(i.query)
    case 'computer_set_value':
      return short(i.text)
    case 'computer_key':
      return prettyKeys(String(i.keys ?? ''))
    case 'computer_focus':
      return short(i.window)
    case 'computer_click':
    case 'computer_point':
      return i.label ? short(i.label) : i.name ? short(i.name) : i.id != null ? `#${i.id}` : ''
    case 'computer_wait':
      return i.until ? short(i.until) : ''
    case 'computer_observe':
    case 'computer_read':
      return i.window ? short(i.window) : ''
    case 'worky_open_file':
      return short(i.path)
    case 'worky_notify':
    case 'worky_artifact':
      return short(i.title)
    default: {
      const first = Object.values(i).find((v) => typeof v === 'string')
      return first ? short(first) : ''
    }
  }
}

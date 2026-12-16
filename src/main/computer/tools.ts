import type { ToolDef } from '../browser/controller'

const id = { id: { type: 'number', description: 'Control id from computer_observe' } }
const name = { name: { type: 'string', description: 'Instead of id: the control\'s name exactly as the screen shows it ("Save", "File name"), when you have no id for it' } }

/**
 * Desktop tools, kept few: look (a picture of the screen with its controls and their [id]s), act
 * (click, fill, type, keys, scroll, open, switch), wait and point. Every action reports what
 * changed on screen. computer_find and computer_look still answer for older prompts, but aren't
 * offered: a click by name and the picture in every look do their work.
 */
export const COMPUTER_TOOLS: ToolDef[] = [
  {
    name: 'computer_observe',
    description:
      "Look at the user's screen: a picture of it, plus the active window's controls with an [id] (buttons, fields, menus, tabs, links, list items) and their values, the other open windows and the visible text. Call it first, and again whenever you are unsure what is on screen.",
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'computer_read',
    description: 'Read all the text in the active window, in reading order (document contents, messages, table cells, labels). Use it to answer questions about what is on screen.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'computer_click',
    description:
      'Click a control by id or by its name (the user sees a live cursor move there). Returns what changed on screen. For something only the picture shows, give x and y in the latest picture\'s pixels instead, and a label saying what it is.',
    inputSchema: {
      type: 'object',
      properties: {
        ...id,
        ...name,
        x: { type: 'number', description: 'Instead of id: x in the latest picture of the screen, in its pixels' },
        y: { type: 'number', description: 'Instead of id: y in the latest picture of the screen, in its pixels' },
        label: { type: 'string', description: 'With x and y: what you are clicking, e.g. "Send button", "the blue Play icon"' },
        button: { type: 'string', enum: ['left', 'right', 'middle'] },
        double: { type: 'boolean', description: 'Double-click (open a file or item)' },
        modifiers: { type: 'string', description: 'Keys held during the click, e.g. "ctrl" or "shift"' }
      }
    }
  },
  {
    name: 'computer_set_value',
    description: "Replace the text in a field by id, or by its name (clears what's there first). Set submit=true to press Enter afterwards. Returns what changed.",
    inputSchema: { type: 'object', properties: { ...id, ...name, text: { type: 'string' }, submit: { type: 'boolean' } }, required: ['text'] }
  },
  {
    name: 'computer_type',
    description: 'Type text where the keyboard focus is (for long text in an editor, or after computer_click on a field). Set submit=true to press Enter afterwards.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, submit: { type: 'boolean' } }, required: ['text'] }
  },
  {
    name: 'computer_key',
    description: 'Press a key or shortcut: "Enter", "Escape", "Tab", "ctrl+s", "alt+tab", "cmd+space", "ctrl+shift+t". repeat presses it several times (1–30).',
    inputSchema: { type: 'object', properties: { keys: { type: 'string' }, repeat: { type: 'number' } }, required: ['keys'] }
  },
  {
    name: 'computer_scroll',
    description: 'Scroll a control (by id) or the active window: direction up/down/left/right, amount in notches (default 5). Returns what came into view.',
    inputSchema: {
      type: 'object',
      properties: { ...id, direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] }, amount: { type: 'number' } },
      required: ['direction']
    }
  },
  {
    name: 'computer_open',
    description: 'Open an app by name ("notepad", "Calculator", "Spotify"), a file or folder path, or a URL in the default browser. Faster and surer than clicking through menus.',
    inputSchema: { type: 'object', properties: { target: { type: 'string' } }, required: ['target'] }
  },
  {
    name: 'computer_focus',
    description: 'Bring a window to the front by (part of) its title or app name.',
    inputSchema: { type: 'object', properties: { window: { type: 'string' } }, required: ['window'] }
  },
  {
    name: 'computer_wait',
    description: 'Wait for the screen to settle (a page loading, a dialog opening): up to `seconds` (0.5–20). With `until`, returns as soon as that text shows anywhere on screen. Returns what changed.',
    inputSchema: { type: 'object', properties: { seconds: { type: 'number' }, until: { type: 'string', description: 'Text to wait for' } } }
  },
  {
    name: 'computer_point',
    description:
      'Show the user something on their screen without using it: draws a circle, box or arrow around a control, with a few words next to it. Use it when they ask where something is or how to do something themselves ("show me", "where do I…"), or to point out what you found. Give the control\'s id. Marks stay until your next action or their next request; clear: true removes them. Several calls mark several things.',
    inputSchema: {
      type: 'object',
      properties: {
        id: { type: 'number', description: 'The control to mark, by id' },
        x: { type: 'number', description: 'Instead of id: x in the latest picture of the screen' },
        y: { type: 'number', description: 'Instead of id: y in the latest picture of the screen' },
        label: { type: 'string', description: 'A few words shown next to the mark, e.g. "Click here to export"' },
        style: { type: 'string', enum: ['circle', 'box', 'arrow'], description: 'circle (default) for a button or icon, box for an area or field, arrow to point from the side' },
        clear: { type: 'boolean', description: 'Remove every mark instead' }
      }
    }
  }
]

export const COMPUTER_READ_ONLY = new Set(['computer_observe', 'computer_find', 'computer_read', 'computer_look', 'computer_wait', 'computer_point'])

/** Live sessions: how to work while the person watches and talks. */
export const LIVE_BRIEF = [
  'Live: the user started a Live session and is watching their screen while you work. They type or talk in a small bar at the bottom of the screen; each request reaches you with the screen as it is right now.',
  '- Act at once. The screen in the request is fresh: use its ids directly, without observing first. Send several actions in one reply when you are sure of them (they run in order and each is checked; after one fails, the rest are skipped and you look again).',
  '- Your reply text is shown to them as a caption on screen. Keep it to one or two short sentences: what you did, or what you see. No headings, lists or markdown.',
  '- When they ask where something is or how to do it themselves, point at it with computer_point (with a few words) instead of doing it.',
  '- When the request is done, stop and answer: the session stays open and their next request comes to you with the screen as it is then. Don\'t ask whether there is anything else.',
  '- If a request is unclear, do the most likely thing and say so in a few words; ask only when a wrong guess would be costly.'
].join('\n')

export const COMPUTER_BRIEF = [
  "Computer use: you work on the user's screen while they watch a live cursor.",
  '- Look first: computer_observe gives a picture of the screen with the active window\'s controls and their [id]s. Look again whenever you are unsure.',
  '- Act on what you see: computer_click by id, by name, or by x and y in the picture; computer_set_value to fill a field; computer_type and computer_key for the keyboard; computer_scroll; computer_open for apps, files and links; computer_focus to switch windows. Take the shortest sure path: open apps by name, use keyboard shortcuts.',
  '- Each action reports what changed. If nothing did, try another way instead of repeating it. If the user moves the mouse or types, Worky pauses and gives you the screen as they left it.',
  '- Only say what the screen shows. Send, Delete and payments wait for the user; if they stop one, tell them it is ready for them to finish. Never type passwords or card details you were not given here; ask the user to sign in or solve a captcha.',
  '- If the Worky browser tools (browser_*) are available and the task is only on the web, use them instead.',
  '- When done, say in a sentence what you did and what the screen shows now.'
].join('\n')

import type { ToolDef } from '../browser/controller'

const id = { id: { type: 'number', description: 'Element id from computer_observe or computer_find' } }
const name = { name: { type: 'string', description: 'Instead of id: the control\'s name exactly as the screen shows it ("Save", "File name"), when you have no id for it' } }

/**
 * Desktop tools. The agent reads the screen as structured text from the accessibility tree (no
 * screenshots): every control has an [id], and every action reports what changed on screen.
 */
export const COMPUTER_TOOLS: ToolDef[] = [
  {
    name: 'computer_observe',
    description:
      "Read the user's screen as text: the active window, the other open windows, every control in the active window with an [id] (buttons, fields, menus, tabs, links, list items) and its value, and the visible text. Call it first, and again whenever you are unsure what is on screen.",
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'computer_find',
    description: 'Find controls in the active window by what they say or are ("save button", "search", "To field"). Returns the best matches with their ids.',
    inputSchema: { type: 'object', properties: { query: { type: 'string' } }, required: ['query'] }
  },
  {
    name: 'computer_read',
    description: 'Read all the text in the active window, in reading order (document contents, messages, table cells, labels). Use it to answer questions about what is on screen.',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'computer_look',
    description:
      "See the screen as a picture. Use it when text isn't enough: to check how something looks (a colour, a layout, an image), or to find something in an app that shows few controls through accessibility. The result gives the picture's size; to click or mark something you see in it, pass its x and y in the picture's pixels to computer_click or computer_point.",
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'computer_click',
    description:
      'Click a control by id (the user sees a live cursor move there), or by its name when you have no id. Returns what changed on screen. For something you can only see in a picture from computer_look (no id for it), give x and y in that picture\'s pixels instead, and a label saying what it is.',
    inputSchema: {
      type: 'object',
      properties: {
        ...id,
        ...name,
        x: { type: 'number', description: 'Instead of id: x in the latest computer_look picture, in its pixels' },
        y: { type: 'number', description: 'Instead of id: y in the latest computer_look picture, in its pixels' },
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
        x: { type: 'number', description: 'Instead of id: x in the latest computer_look picture' },
        y: { type: 'number', description: 'Instead of id: y in the latest computer_look picture' },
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
  "Computer use (you control the user's desktop; they watch a live cursor and can take back control at any time):",
  '- You read the screen as text through accessibility. computer_observe lists the active window\'s controls with [id]s and the visible text; computer_find finds a control by description; computer_read gives all the text. A window that shows almost nothing that way (a game, a canvas, a remote desktop) also comes with a small picture when your model can see pictures.',
  '- Act by id: computer_click, computer_set_value (fill a field), computer_scroll. When you know a control\'s name but have no id for it, give its name instead of looking it up first. Use computer_type and computer_key for the keyboard. Prefer the shortest sure path: computer_open for apps, files and URLs, keyboard shortcuts over menus.',
  '- computer_look shows the screen as a picture. Use it to check how something looks, or when the control you need has no id (a custom-drawn app, a canvas, an icon accessibility does not name): then click it by its x and y in that picture, with a label. Ids are surer, so use them whenever there is one.',
  '- Every action is checked: the report says what changed (new window, dialog, values, focus), and whether a fill really holds the text. Worky already retries a dead click through accessibility and types a fill that did not take; if a report still says "No visible change" or the check failed, try another way instead of repeating it.',
  '- Between your steps Worky keeps watching: a report may start with what changed on screen while you were deciding (a dialog, a notification). Take it into account.',
  "- Ids stay the same while a control stays on screen. If one went stale, Worky finds it again by name and tells you its new id; if it is gone, observe again.",
  '- The user can move the mouse or type at any time: Worky then pauses and skips that step, and gives you the screen as they left it. Decide again from that; do not assume your step happened. If a step was skipped because an earlier one failed, look before acting.',
  '- Before a click on Send, Delete and the like, or Enter in a message box, Worky pauses on screen so the user can stop it; payments wait for their explicit OK. If they stop it, do not try another way to do it: tell them it is ready for them to finish.',
  "- Only describe what the tools reported. Never claim something is on screen, or that a step worked, unless a tool result shows it.",
  '- Never type passwords, card numbers or personal details you were not given in this chat. Stop and ask the user for sign-ins, captchas and payments.',
  '- Web tasks: if the Worky browser tools (browser_*) are available and the task is only on the web, use them instead.',
  '- When done, say what you did and what the screen shows now.'
].join('\n')

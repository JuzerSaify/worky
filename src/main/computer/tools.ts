import type { ToolDef } from '../browser/controller'

const point = {
  x: { type: 'number', description: 'X in screenshot pixels (from the latest computer_screenshot)' },
  y: { type: 'number', description: 'Y in screenshot pixels' },
  id: { type: 'number', description: 'Instead of x/y: an element id from the latest computer_snapshot' }
}
const shot = { screenshot: { type: 'boolean', description: 'Return a screenshot of the result (default true)' } }

/** Desktop tools: see the user's screen and use the mouse and keyboard, the way a person would. */
export const COMPUTER_TOOLS: ToolDef[] = [
  {
    name: 'computer_screenshot',
    description:
      "See the user's screen right now. Returns a screenshot (coordinates in its pixels are what the other computer_* tools take), the screen size, the active window and where the mouse is. If nothing changed since your last look it says so instead of sending the same image again.",
    inputSchema: { type: 'object', properties: { force: { type: 'boolean', description: 'Send the image even if the screen has not changed' } } }
  },
  {
    name: 'computer_zoom',
    description: 'Look closer at part of the screen in full detail (small text, icons, a dense table). Give the region in screenshot pixels.',
    inputSchema: {
      type: 'object',
      properties: { x: { type: 'number' }, y: { type: 'number' }, width: { type: 'number' }, height: { type: 'number' } },
      required: ['x', 'y', 'width', 'height']
    }
  },
  {
    name: 'computer_snapshot',
    description:
      'Describe the active window from the accessibility tree: the open windows, then every button, field, menu item, tab and link with an [id], its name, value and position. Clicking by id is far more reliable than guessing pixels. Cheaper than a screenshot; use it before clicking in a native app. (Full detail on Windows; on macOS and Linux it lists windows only, so use screenshots.)',
    inputSchema: { type: 'object', properties: {} }
  },
  {
    name: 'computer_click',
    description: 'Move the mouse to a point (or element id) and click. Shown to the user with a live cursor. Returns a screenshot of the result.',
    inputSchema: {
      type: 'object',
      properties: {
        ...point,
        button: { type: 'string', enum: ['left', 'right', 'middle'] },
        double: { type: 'boolean', description: 'Double-click' },
        modifiers: { type: 'string', description: 'Keys held during the click, e.g. "ctrl" or "shift"' },
        ...shot
      }
    }
  },
  {
    name: 'computer_move',
    description: 'Move the mouse without clicking (to reveal a tooltip or hover menu).',
    inputSchema: { type: 'object', properties: { ...point, ...shot } }
  },
  {
    name: 'computer_drag',
    description: 'Press at one point, drag to another and release (move a window, select text, drag a file or a slider).',
    inputSchema: {
      type: 'object',
      properties: { from_x: { type: 'number' }, from_y: { type: 'number' }, to_x: { type: 'number' }, to_y: { type: 'number' }, ...shot },
      required: ['from_x', 'from_y', 'to_x', 'to_y']
    }
  },
  {
    name: 'computer_type',
    description: 'Type text where the keyboard focus is (click the field first). Set submit=true to press Enter afterwards.',
    inputSchema: { type: 'object', properties: { text: { type: 'string' }, submit: { type: 'boolean' }, ...shot }, required: ['text'] }
  },
  {
    name: 'computer_key',
    description: 'Press a key or shortcut, e.g. "Enter", "Escape", "Tab", "ctrl+s", "alt+tab", "cmd+space", "ctrl+shift+t". Use repeat to press it several times.',
    inputSchema: { type: 'object', properties: { keys: { type: 'string' }, repeat: { type: 'number', description: '1–30, default 1' }, ...shot }, required: ['keys'] }
  },
  {
    name: 'computer_scroll',
    description: 'Scroll at a point (or the screen centre): direction up/down/left/right by amount notches (default 5).',
    inputSchema: {
      type: 'object',
      properties: { ...point, direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] }, amount: { type: 'number' }, ...shot },
      required: ['direction']
    }
  },
  {
    name: 'computer_open',
    description: 'Open an app by name ("notepad", "Calculator", "Spotify"), a file or folder path, or a URL in the default browser. Faster and surer than clicking through menus.',
    inputSchema: { type: 'object', properties: { target: { type: 'string' }, ...shot }, required: ['target'] }
  },
  {
    name: 'computer_focus',
    description: 'Bring a window to the front by (part of) its title or app name, as listed by computer_snapshot.',
    inputSchema: { type: 'object', properties: { window: { type: 'string' }, ...shot }, required: ['window'] }
  },
  {
    name: 'computer_wait',
    description: 'Wait for something to load or finish (0.5–15 seconds), then look at the screen again.',
    inputSchema: { type: 'object', properties: { seconds: { type: 'number' } } }
  }
]

export const COMPUTER_READ_ONLY = new Set(['computer_screenshot', 'computer_zoom', 'computer_snapshot', 'computer_wait'])

export const COMPUTER_BRIEF = [
  "Computer use (the user sees the screen and a live cursor while you work; they can stop you at any time):",
  '- Look first: computer_screenshot to see the screen, computer_snapshot for the active window\'s controls with [id]s. Click by id when you have one; otherwise by screenshot pixels.',
  '- Prefer the shortest sure path: computer_open for apps, files and URLs; keyboard shortcuts over menus; computer_type into a focused field.',
  '- Every action returns a fresh screenshot: check it did what you meant before the next step. If something did not change, try computer_wait, then a different approach rather than repeating the same click.',
  '- Use computer_zoom to read small text instead of guessing.',
  '- Never type passwords, card numbers or personal details you were not given in this chat. Stop and ask the user for sign-ins, captchas, payments and anything irreversible (sending, deleting, buying).',
  '- Web pages: if the Worky browser tools (browser_*) are available and the task is only on the web, use them instead; they are faster and more reliable.',
  '- When you are done, say what you did and what is on the screen now.'
].join('\n')

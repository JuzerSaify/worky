import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type RunRequest, type Settings } from '@shared/types'
import { elementAt, frameDifference, parseKeys, shotSize, shotToDisplay, toGrey, wantsComputer, windowsVk, xdotoolKey } from '@shared/computer'
import { assignIds, diffScreens, findElements, normalRole, readScreen, renderScreen, screenHas, type ScreenElement, type ScreenState, type ScreenWindow } from '@shared/screen'
import { classify, planTask } from '../src/main/agent/router'
import { COMPUTER_TOOLS } from '../src/main/computer/tools'
import { workyInstructions } from '../src/main/agent/prompts'

const req = (prompt: string, over: Partial<RunRequest> = {}): RunRequest => ({ runId: 'r', threadId: 't', prompt, workMode: 'code', ...over })
const settings = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...over })

describe('computer use: recognising desktop tasks', () => {
  it.each([
    'Open Notepad and write a shopping list',
    "What's on my screen?",
    'Look at my screen and tell me why the build failed',
    'Use my computer to change the wallpaper',
    'Click the Wi-Fi icon in the taskbar',
    'Switch to Excel and sort column B',
    'Launch the calculator and add 12 and 30'
  ])('%s', (prompt) => {
    expect(wantsComputer(prompt)).toBe(true)
    expect(classify(prompt, 'cowork').category).toBe('computer')
  })

  it.each(['Fix the failing login test', 'Go to github.com and star the repo', 'Write an email to my landlord', 'Refactor this function', 'Add a button component to the settings screen'])(
    'leaves other work alone: %s',
    (prompt) => expect(wantsComputer(prompt)).toBe(false)
  )
})

describe('computer use: planning', () => {
  it('turns computer use on for desktop tasks', () => {
    const plan = planTask(req('Open Notepad and type hello'), settings())
    expect(plan.category).toBe('computer')
    expect(plan.computerUse).toBe(true)
  })

  it('stays off when the user turned it off', () => {
    const plan = planTask(req('Open Notepad and type hello'), settings({ computerUse: { enabled: false, stepAside: true, confirmRisky: true } }))
    expect(plan.computerUse).toBeFalsy()
  })

  it('keeps computer use for a short follow-up', () => {
    const plan = planTask(req('yes, do it', { lastPlan: { category: 'computer', effort: 'high', browserTools: false, computerUse: true } }), settings())
    expect(plan.computerUse).toBe(true)
  })

  it('briefs the agent, briefly, on looking at the screen and acting on what it sees', () => {
    const plan = planTask(req('Open Notepad and type hello'), settings())
    const text = workyInstructions({ mode: 'cowork', cwd: '/tmp', plan })
    expect(text).toContain('Computer use:')
    expect(text).toContain('a picture of the screen')
    expect(text).toContain('computer_observe')
    expect(text).not.toContain('computer_screenshot')
  })

  it('gives the agent no picture-only tools', () => {
    expect(COMPUTER_TOOLS.map((t) => t.name)).not.toContain('computer_screenshot')
    expect(COMPUTER_TOOLS.map((t) => t.name)).toEqual(expect.arrayContaining(['computer_observe', 'computer_read', 'computer_click', 'computer_set_value', 'computer_wait']))
    // Few tools: a click by name replaces find, and every look comes with a picture.
    expect(COMPUTER_TOOLS.map((t) => t.name)).not.toContain('computer_find')
    expect(COMPUTER_TOOLS.map((t) => t.name)).not.toContain('computer_look')
  })
})

describe('reading the screen as text', () => {
  const ids = () => ({ byKey: new Map<string, number>(), next: 1 })
  const el = (role: string, name: string, x: number, y: number, over: Partial<ScreenElement> = {}): ScreenElement => ({ role, name, x, y, width: 80, height: 24, enabled: true, ...over })
  const state = (elements: Array<ScreenElement & { id: number }> | null, title = 'Untitled - Notepad', windows: ScreenWindow[] = []): ScreenState => ({
    windows: [{ title, app: 'notepad', active: true }, ...windows],
    active: { title, app: 'notepad', active: true },
    elements,
    at: 0
  })

  it('keeps an element’s id while it stays, even when it moves a little or the list reorders', () => {
    const reg = ids()
    const first = assignIds([el('Button', 'Save', 100, 40), el('Edit', 'Text editor', 0, 80)], reg)
    const second = assignIds([el('Edit', 'Text editor', 0, 82), el('Button', 'Save', 300, 40), el('Button', 'Cancel', 400, 40)], reg)
    expect(second.find((e) => e.name === 'Save')!.id).toBe(first.find((e) => e.name === 'Save')!.id)
    expect(second.find((e) => e.name === 'Text editor')!.id).toBe(first.find((e) => e.name === 'Text editor')!.id)
    expect(second.find((e) => e.name === 'Cancel')!.id).toBe(3)
  })

  it('says what changed after an action: values, focus, new dialogs and windows', () => {
    const reg = ids()
    const before = state(assignIds([el('Edit', 'Text editor', 0, 80, { value: '' }), el('Button', 'Save', 100, 40)], reg))
    const after = state(
      assignIds([el('Edit', 'Text editor', 0, 80, { value: 'hello', focused: true }), el('Button', 'Save', 100, 40), el('Window', 'Save As', 200, 200), el('Button', 'Don’t save', 220, 300)], reg),
      '*Untitled - Notepad',
      [{ title: 'Save As', app: 'notepad' }]
    )
    const changes = diffScreens(before, after).join('\n')
    expect(changes).toContain('Window title is now "*Untitled - Notepad"')
    expect(changes).toContain('Opened: "Save As".')
    expect(changes).not.toContain('Closed')
    expect(changes).toContain('value is now "hello"')
    expect(changes).toContain('Focus is on [1] field "Text editor"')
    expect(changes).toMatch(/Appeared \(2\): .*"Save As".*"Don’t save"/)
  })

  it('reports nothing when nothing changed, and a closed window when it did', () => {
    const reg = ids()
    const a = state(assignIds([el('Button', 'OK', 10, 10)], reg))
    const b = state(assignIds([el('Button', 'OK', 10, 10)], reg))
    expect(diffScreens(a, b)).toEqual([])
    expect(diffScreens(a, { ...state(null, 'Desktop'), windows: [] }).join(' ')).toMatch(/closed/)
  })

  it('finds controls by what they say and what they are', () => {
    const els = assignIds([el('Button', 'Save', 0, 0), el('Button', 'Save as…', 0, 30), el('Edit', 'Search', 0, 60), el('Text', 'Saved 2 minutes ago', 0, 90)], ids())
    expect(findElements(els, 'save button')[0].name).toBe('Save')
    expect(findElements(els, 'search box')[0].name).toBe('Search')
    expect(findElements(els, 'nothing like this')).toEqual([])
  })

  it('renders controls with ids and the visible text, and says when an app hides them', () => {
    const els = assignIds([el('Text', 'Inbox', 0, 0), el('Button', 'Compose', 0, 30), el('Edit', 'Search mail', 0, 60, { value: 'invoice', focused: true }), el('Button', 'Delete', 0, 90, { enabled: false })], ids())
    const text = renderScreen(state(els, 'Mail'))
    expect(text).toContain('Active window: "Mail"')
    expect(text).toContain('[2] button "Compose"')
    expect(text).toContain('[3] field "Search mail" = "invoice" (focused)')
    expect(text).toContain('(disabled)')
    expect(text).toContain('Text on screen: Inbox')
    expect(renderScreen(state(null))).toMatch(/doesn't expose its controls/)
  })

  it('reads the window top to bottom and spots text anywhere on screen', () => {
    const els = assignIds([el('Text', 'Total: 210', 0, 200), el('Text', 'Sales report', 0, 10), el('Edit', 'Notes', 0, 100, { value: 'Q1 looks good' })], ids())
    const s = state(els, 'Report')
    expect(readScreen(s).split('\n')).toEqual(['Sales report', '[3] field: Notes = Q1 looks good', 'Total: 210'])
    expect(screenHas(s, 'total: 210')).toBe(true)
    expect(screenHas(s, 'report')).toBe(true)
    expect(screenHas(s, 'missing')).toBe(false)
  })

  it('normalises roles from Windows, macOS and Linux', () => {
    expect(['Button', 'AXButton', 'push button', 'SplitButton'].map(normalRole)).toEqual(['button', 'button', 'button', 'button'])
    expect(['Edit', 'AXTextField', 'entry', 'AXTextArea'].map(normalRole)).toEqual(['field', 'field', 'field', 'field'])
    expect(['Hyperlink', 'AXLink', 'link'].map(normalRole)).toEqual(['link', 'link', 'link'])
  })
})

describe('computer use: helpers', () => {
  it('parses shortcuts', () => {
    expect(parseKeys('Ctrl+Shift+S')).toEqual(['ctrl', 'shift', 's'])
    expect(parseKeys('cmd + space')).toEqual(['meta', 'space'])
    expect(parseKeys('Return')).toEqual(['enter'])
    expect(parseKeys('alt+F4')).toEqual(['alt', 'f4'])
  })

  it('maps keys for Windows and xdotool', () => {
    expect(windowsVk('ctrl')).toEqual({ vk: 0x11, extended: false })
    expect(windowsVk('a')).toEqual({ vk: 0x41, extended: false })
    expect(windowsVk('f5')).toEqual({ vk: 0x74, extended: false })
    expect(windowsVk('left')?.extended).toBe(true)
    expect(windowsVk('nonsense')).toBeNull()
    expect(xdotoolKey('enter')).toBe('Return')
    expect(xdotoolKey('pagedown')).toBe('Next')
  })

  it('scales screenshots down, never up, and maps points back to the display', () => {
    expect(shotSize({ width: 2560, height: 1440 })).toEqual({ width: 1280, height: 720 })
    expect(shotSize({ width: 1024, height: 768 })).toEqual({ width: 1024, height: 768 })
    const shot = { width: 1280, height: 720 }
    const bounds = { x: 0, y: 0, width: 2560, height: 1440 }
    expect(shotToDisplay({ x: 640, y: 360 }, shot, bounds)).toEqual({ x: 1280, y: 720 })
    expect(shotToDisplay({ x: 5000, y: -3 }, shot, bounds)).toEqual({ x: 2558, y: 0 })
    expect(shotToDisplay({ x: 10, y: 10 }, shot, { x: -1920, y: 0, width: 1920, height: 1080 })).toEqual({ x: -1905, y: 15 })
  })

  it('finds the control a point lands on: the smallest one that holds it', () => {
    const els = [
      { name: 'window', x: 0, y: 0, width: 800, height: 600 },
      { name: 'toolbar', x: 0, y: 0, width: 800, height: 40 },
      { name: 'Save', x: 10, y: 8, width: 60, height: 24 },
      { name: 'hidden', x: 10, y: 8, width: 0, height: 0 }
    ]
    expect(elementAt(els, { x: 30, y: 20 })?.name).toBe('Save')
    expect(elementAt(els, { x: 300, y: 20 })?.name).toBe('toolbar')
    expect(elementAt(els, { x: 300, y: 300 })?.name).toBe('window')
    expect(elementAt(els, { x: 900, y: 900 })).toBeUndefined()
  })

  it('notices when the screen changed', () => {
    const a = toGrey(new Uint8Array([10, 10, 10, 255, 200, 200, 200, 255]))
    const b = toGrey(new Uint8Array([10, 10, 10, 255, 200, 200, 200, 255]))
    const c = toGrey(new Uint8Array([250, 250, 250, 255, 0, 0, 0, 255]))
    expect(frameDifference(a, b)).toBe(0)
    expect(frameDifference(a, c)).toBeGreaterThan(50)
    expect(frameDifference(null, a)).toBe(100)
  })
})

describe('agent playbooks', () => {
  it('gives debugging and hard coding tasks a higher bar', async () => {
    const { playbook } = await import('../src/main/agent/prompts')
    const debug = planTask(req('Fix the failing login test, it throws undefined is not a function'), settings())
    expect(playbook(debug).join(' ')).toMatch(/root cause/)
    const hard = planTask(req('Refactor the entire codebase to use the new auth module'), settings())
    expect(playbook(hard).join(' ')).toMatch(/review your own diff/)
    const quick = planTask(req('What does HTTP 418 mean?'), settings())
    expect(playbook(quick).join(' ')).toMatch(/answer directly/)
  })
})

describe('computer use: no false alarms', () => {
  it.each(['Best practices for code review in teams', 'Create a budget spreadsheet in Excel format', 'Count the words in word documents in my downloads'])('%s', (p) => expect(wantsComputer(p)).toBe(false))
  it.each(['Open Excel and sort column B', 'Open Spotify and play some jazz'])('%s', (p) => expect(wantsComputer(p)).toBe(true))
})

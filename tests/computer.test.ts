import { describe, expect, it } from 'vitest'
import { DEFAULT_SETTINGS, type ProviderId, type RunRequest, type Settings } from '@shared/types'
import { frameDifference, parseKeys, shotSize, shotToDisplay, toGrey, wantsComputer, windowsVk, xdotoolKey } from '@shared/computer'
import { classify, planRun } from '../src/main/agent/router'
import { workyInstructions } from '../src/main/agent/prompts'

const ALL: ProviderId[] = ['claude', 'codex', 'agy', 'opencode', 'deepseek']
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

describe('computer use: routing', () => {
  it('gives desktop tasks to an agent that can see and use Worky tools, with computer use on', () => {
    const plan = planRun(req('Open Notepad and type hello'), settings(), ALL)!
    expect(plan.category).toBe('computer')
    expect(plan.computerUse).toBe(true)
    expect(['claude', 'codex', 'opencode']).toContain(plan.provider)
  })

  it('never picks an agent without eyes or tools, even when asked for one', () => {
    for (const p of ['deepseek', 'agy'] as ProviderId[]) {
      const plan = planRun(req("What's on my screen?", { provider: p }), settings(), ALL)!
      expect(plan.provider).not.toBe(p)
      expect(plan.computerUse).toBe(true)
      expect(plan.reason).toContain('use your computer')
    }
  })

  it('stays off when the user turned it off', () => {
    const plan = planRun(req('Open Notepad and type hello'), settings({ computerUse: { enabled: false, stepAside: true, confirmRisky: true } }), ALL)!
    expect(plan.computerUse).toBeFalsy()
  })

  it('keeps computer use for a short follow-up', () => {
    const plan = planRun(req('yes, do it', { lastPlan: { category: 'computer', effort: 'high', browserTools: false, computerUse: true } }), settings(), ALL)!
    expect(plan.computerUse).toBe(true)
  })

  it('briefs the agent on the computer tools', () => {
    const plan = planRun(req('Open Notepad and type hello'), settings(), ALL)!
    const text = workyInstructions({ mode: 'cowork', cwd: '/tmp', plan, workyTools: true })
    expect(text).toContain('Computer use (')
    expect(text).toContain('computer_screenshot')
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
    const debug = planRun(req('Fix the failing login test, it throws undefined is not a function'), settings(), ALL)!
    expect(playbook(debug).join(' ')).toMatch(/root cause/)
    const hard = planRun(req('Refactor the entire codebase to use the new auth module'), settings(), ALL)!
    expect(playbook(hard).join(' ')).toMatch(/review your own diff/)
    const quick = planRun(req('What does HTTP 418 mean?'), settings(), ALL)!
    expect(playbook(quick)).toEqual([])
  })
})

describe('computer use: no false alarms', () => {
  it.each(['Best practices for code review in teams', 'Create a budget spreadsheet in Excel format', 'Count the words in word documents in my downloads'])('%s', (p) => expect(wantsComputer(p)).toBe(false))
  it.each(['Open Excel and sort column B', 'Open Spotify and play some jazz'])('%s', (p) => expect(wantsComputer(p)).toBe(true))
})

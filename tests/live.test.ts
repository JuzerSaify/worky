import { describe, expect, it } from 'vitest'
import {
  ESC_WINDOW_MS,
  escPress,
  mergeChanges,
  needsFrame,
  nextPoll,
  refind,
  riskOf,
  screenSignature,
  sendsOnEnter,
  userIsActive,
  pickByName,
  valueTook,
  wantsPlan
} from '@shared/live'
import type { ScreenElement, ScreenState } from '@shared/screen'

let nextId = 1
const el = (role: string, name: string, extra: Partial<ScreenElement> = {}): ScreenElement & { id: number } => ({ id: nextId++, role, name, x: 0, y: 0, width: 10, height: 10, enabled: true, ...extra })
const state = (elements: Array<ScreenElement & { id: number }> | null, title = 'Notes'): ScreenState => ({ windows: [{ title, app: 'notes', active: true }], active: { title, app: 'notes', active: true }, elements, at: 0 })

describe('live computer use: settling after an action (b)', () => {
  const base = { quietMs: 1_100, hung: false }
  it('reports as soon as the app has reacted and settled, not after a fixed sleep', () => {
    expect(nextPoll({ ...base, elapsed: 200, changed: true, stable: true })).toBeNull()
    expect(nextPoll({ ...base, elapsed: 200, changed: true, stable: false })).toBe(90)
  })
  it('gives a slow app its time to start, then calls it no change', () => {
    expect(nextPoll({ ...base, elapsed: 500, changed: false, stable: false })).toBe(90)
    expect(nextPoll({ ...base, elapsed: 1_200, changed: false, stable: false })).toBeNull()
  })
  it('waits longer for an app that says it is not responding, up to 8 s', () => {
    expect(nextPoll({ ...base, elapsed: 3_000, changed: false, stable: false, hung: true })).toBe(500)
    expect(nextPoll({ ...base, elapsed: 8_100, changed: false, stable: false, hung: true })).toBeNull()
  })
  it('stops waiting on a screen that keeps changing', () => {
    expect(nextPoll({ ...base, elapsed: 4_000, changed: true, stable: false })).toBeNull()
  })
  it('fingerprints windows and controls, values and focus included', () => {
    const a = state([el('Edit', 'Search', { value: '' })])
    const b = state([el('Edit', 'Search', { value: 'x' })])
    const c = state([el('Edit', 'Search', { value: '', focused: true })])
    expect(screenSignature(a)).not.toBe(screenSignature(b))
    expect(screenSignature(a)).not.toBe(screenSignature(c))
    expect(screenSignature(a)).toBe(screenSignature(state([el('Edit', 'Search', { value: '' })])))
    expect(screenSignature(null)).toBe('')
  })
})

describe('live computer use: finding controls again and checking values (b)', () => {
  it('finds a control by role and name after its id went stale', () => {
    const els = [el('Button', 'Save'), el('Button', 'Cancel'), el('Edit', 'Save')]
    expect(refind({ role: 'Button', name: 'Save' }, els)).toBe(els[0])
    expect(refind({ role: 'Button', name: 'cancel' }, els)).toBe(els[1])
  })
  it('gives up rather than guess between look-alikes, or with no name', () => {
    expect(refind({ role: 'Button', name: 'OK' }, [el('Button', 'OK'), el('Button', 'OK')])).toBeNull()
    expect(refind({ role: 'Button', name: '' }, [el('Button', '')])).toBeNull()
    expect(refind({ role: 'Button', name: 'Gone' }, [el('Button', 'Save')])).toBeNull()
    expect(refind({ role: 'Button', name: 'Save' }, null)).toBeNull()
  })
  it('checks a field really holds what was entered (trimmed, case, masked)', () => {
    expect(valueTook('  Hello   World ', 'hello world')).toBe(true)
    expect(valueTook('*.txt', 'notes.txt')).toBe(false)
    expect(valueTook('••••••', 'secret')).toBe(true)
    expect(valueTook('•••', 'secret')).toBe(false)
    expect(valueTook('', '')).toBe(true)
    expect(valueTook(undefined, 'x')).toBe(false)
  })
})

describe('live computer use: the person comes first (d)', () => {
  it('notices the mouse moving away from where Worky left it', () => {
    expect(userIsActive({ cursor: { x: 400, y: 300 }, expected: { x: 100, y: 100 }, idleSeconds: 5, sinceOwnInput: 10_000 })).toBe(true)
    expect(userIsActive({ cursor: { x: 105, y: 104 }, expected: { x: 100, y: 100 }, idleSeconds: 5, sinceOwnInput: 10_000 })).toBe(false)
  })
  it('notices typing, but not Worky’s own input', () => {
    expect(userIsActive({ cursor: { x: 0, y: 0 }, expected: null, idleSeconds: 0, sinceOwnInput: 3_000 })).toBe(true)
    expect(userIsActive({ cursor: { x: 0, y: 0 }, expected: null, idleSeconds: 0, sinceOwnInput: 300 })).toBe(false)
    expect(userIsActive({ cursor: { x: 0, y: 0 }, expected: null, idleSeconds: 2, sinceOwnInput: 3_000 })).toBe(false)
  })
  it('stops on Esc twice within the window, and a lone Esc only arms', () => {
    const first = escPress(null, 1_000)
    expect(first).toEqual({ stop: false, armedAt: 1_000 })
    expect(escPress(first.armedAt, 1_000 + ESC_WINDOW_MS - 1).stop).toBe(true)
    const late = escPress(first.armedAt, 1_000 + ESC_WINDOW_MS + 1)
    expect(late.stop).toBe(false)
    expect(late.armedAt).toBe(1_000 + ESC_WINDOW_MS + 1)
  })
})

describe('live computer use: pausing before what can’t be undone (d)', () => {
  it('asks for an explicit yes before paying, pauses before a send or delete', () => {
    expect(riskOf('Place order')).toBe('pay')
    expect(riskOf('Buy now')).toBe('pay')
    expect(riskOf('Send')).toBe('irreversible')
    expect(riskOf('Delete permanently')).toBe('irreversible')
    expect(riskOf('Save')).toBeNull()
    expect(riskOf(undefined)).toBeNull()
  })
  it('treats Enter in a message box as a send, and Shift+Enter as a new line', () => {
    const box = { role: 'Edit', name: 'Type a message' }
    expect(sendsOnEnter(['enter'], box)).toBe(true)
    expect(sendsOnEnter(['ctrl', 'enter'], { role: 'Document', name: 'Reply' })).toBe(true)
    expect(sendsOnEnter(['shift', 'enter'], box)).toBe(false)
    expect(sendsOnEnter(['enter'], { role: 'Edit', name: 'Search' })).toBe(false)
    expect(sendsOnEnter(['enter'], { role: 'Button', name: 'Message' })).toBe(false)
    expect(sendsOnEnter(['tab'], box)).toBe(false)
    expect(sendsOnEnter(['enter'], null)).toBe(false)
  })
})

describe('live computer use: the view between steps (d)', () => {
  it('merges what changed while the agent decided, without repeats, newest kept', () => {
    expect(mergeChanges(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c'])
    expect(mergeChanges(['1', '2', '3'], ['4', '5'], 3)).toEqual(['3', '4', '5'])
  })
  it('asks for a picture only when accessibility shows too little', () => {
    expect(needsFrame(state(null))).toBe(true)
    expect(needsFrame(state([el('Pane', ''), el('Button', 'OK')]))).toBe(true)
    expect(needsFrame(state([el('Button', 'OK'), el('Edit', 'Name'), el('Text', 'Hello')]))).toBe(false)
  })
})

describe('which Live requests get a short plan first', () => {
  it('lets one quick action go at once', () => {
    for (const r of ['scroll down', 'click Save', 'open notepad', 'what is this button?', 'close this window please'])
      expect(wantsPlan(r)).toBe(false)
  })

  it('plans a request with several parts or a goal to work out', () => {
    expect(wantsPlan('open notepad, type hello and save it')).toBe(true)
    expect(wantsPlan('find the invoice from March then send it to Sam')).toBe(true)
    expect(wantsPlan('clean up my desktop icons into folders')).toBe(true)
    expect(wantsPlan('go through every unread email in this inbox and star the ones from my manager about the launch')).toBe(true)
  })

  it('reads only the request, not the screen that comes with it', () => {
    expect(wantsPlan('click Save\n\nActive window: Notepad, "notes.txt"; then a list of controls follows here')).toBe(false)
  })
})

describe('finding a control by its name', () => {
  const el = (id: number, role: string, name: string, extra: Partial<ScreenElement> = {}) => ({ id, role, name, x: 0, y: 0, width: 50, height: 20, enabled: true, ...extra }) as ScreenElement & { id: number }
  const els = [el(1, 'Button', 'Save'), el(2, 'MenuItem', 'Save As...'), el(3, 'Edit', 'File name'), el(4, 'Button', 'OK'), el(5, 'Button', 'OK', { enabled: false })]

  it('takes the one exact match, whatever the case, spacing or trailing dots', () => {
    expect(pickByName(els, 'save').el?.id).toBe(1)
    expect(pickByName(els, '  File   name ').el?.id).toBe(3)
    expect(pickByName(els, 'Save as').el?.id).toBe(2)
  })

  it('prefers the one that can be used when several share the name', () => {
    expect(pickByName(els, 'OK').el?.id).toBe(4)
  })

  it('falls back to the only name that contains it, and offers a choice when several do', () => {
    expect(pickByName(els, 'file').el?.id).toBe(3)
    expect(pickByName([el(1, 'Button', 'Save draft'), el(2, 'Button', 'Save and send')], 'save').several?.map((e) => e.id)).toEqual([1, 2])
    expect(pickByName(els, 'Print')).toEqual({})
  })
})

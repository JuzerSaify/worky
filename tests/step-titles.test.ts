import { describe, expect, it } from 'vitest'
import { doneTitle, prettyKeys, toolTitle } from '../src/main/agent/naming'

describe('step titles', () => {
  it('writes key presses the way they read on a keyboard', () => {
    expect(prettyKeys('ctrl+s')).toBe('Ctrl+S')
    expect(prettyKeys('ctrl + shift + esc')).toBe('Ctrl+Shift+Esc')
    expect(prettyKeys('enter')).toBe('Enter')
    expect(toolTitle('computer_key', { keys: 'alt+f4' })).toBe('Alt+F4')
  })

  it('names the control a click by id or position landed on, once it has run', () => {
    expect(toolTitle('computer_click', { id: 12 })).toBe('#12')
    expect(doneTitle('computer_click', { id: 12 }, 'Clicked button "Save"\nThe screen changed.')).toBe('Save')
    expect(doneTitle('computer_click', { x: 400, y: 300 }, 'Clicked menuitem "Format" at 400,300')).toBe('Format')
    expect(doneTitle('computer_set_value', { id: 3, value: 'x' }, 'Set edit "Search" to "x"')).toBe('Search')
  })

  it('leaves a title alone when it was already right or the result names nothing', () => {
    expect(doneTitle('computer_click', { label: 'Save' }, 'Clicked button "Save"')).toBeUndefined()
    expect(doneTitle('computer_click', { id: 4 }, 'Clicked at 120,80')).toBeUndefined()
    expect(doneTitle('read_file', { path: 'a.txt' }, 'line "one"')).toBeUndefined()
    expect(doneTitle('computer_click', { id: 4 }, 'Clicked\nbutton "Hidden on line two"')).toBeUndefined()
  })
})

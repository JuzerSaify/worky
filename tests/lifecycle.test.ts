import { describe, expect, it, vi } from 'vitest'
import { askAnswer, ASK_BUTTONS, bringToFront, decideClose, trayMenu, type Showable } from '../src/main/lifecycle'

function fakeWindow(state: Partial<{ destroyed: boolean; minimized: boolean; visible: boolean }> = {}) {
  const s = { destroyed: false, minimized: false, visible: true, ...state }
  const w = {
    s,
    calls: [] as string[],
    isDestroyed: () => s.destroyed,
    isMinimized: () => s.minimized,
    isVisible: () => s.visible,
    restore: () => {
      w.calls.push('restore')
      s.minimized = false
    },
    show: () => {
      w.calls.push('show')
      s.visible = true
    },
    focus: () => {
      w.calls.push('focus')
    }
  }
  return w satisfies Showable
}

describe('closing the window', () => {
  const base = { quitting: false, mac: false, mode: 'quit' as const, activeRuns: 0 }

  it('quits Worky by default, instead of leaving it running with no window (the 0.9.3 bug)', () => {
    expect(decideClose(base)).toBe('quit')
    expect(decideClose({ ...base, mode: undefined })).toBe('quit')
  })

  it('asks first when a task is still running', () => {
    expect(decideClose({ ...base, activeRuns: 2 })).toBe('ask')
  })

  it('keeps Worky in the tray when that is the setting, even with tasks running', () => {
    expect(decideClose({ ...base, mode: 'tray' })).toBe('tray')
    expect(decideClose({ ...base, mode: 'tray', activeRuns: 1 })).toBe('tray')
  })

  it('lets the window close once Worky is quitting (menu Quit, tray Quit, an update, sign-out)', () => {
    expect(decideClose({ ...base, quitting: true, activeRuns: 3 })).toBe('close')
    expect(decideClose({ ...base, quitting: true, mode: 'tray' })).toBe('close')
    expect(decideClose({ ...base, quitting: true, mac: true })).toBe('close')
  })

  it('on macOS hides the window and stays in the Dock, as Mac apps do', () => {
    expect(decideClose({ ...base, mac: true })).toBe('hide')
    expect(decideClose({ ...base, mac: true, mode: 'tray', activeRuns: 1 })).toBe('hide')
  })

  it('maps the question’s buttons to what they say', () => {
    expect(ASK_BUTTONS).toEqual(['Quit and stop', 'Keep running in the tray', 'Cancel'])
    expect([0, 1, 2, -1].map(askAnswer)).toEqual(['quit', 'tray', 'cancel', 'cancel'])
  })
})

describe('coming back to Worky', () => {
  it('makes a new main window when there is none, and shows it (the second launch that did nothing)', () => {
    const made = fakeWindow({ visible: false })
    const create = vi.fn(() => made)
    expect(bringToFront(null, create)).toBe(made)
    expect(create).toHaveBeenCalledOnce()
    expect(made.calls).toEqual(['show', 'focus'])
  })

  it('makes a new window when the old one was destroyed', () => {
    const old = fakeWindow({ destroyed: true })
    const made = fakeWindow()
    expect(bringToFront(old, () => made)).toBe(made)
    expect(old.calls).toEqual([])
  })

  it('shows a window hidden in the tray and focuses it', () => {
    const w = fakeWindow({ visible: false })
    const create = vi.fn(() => fakeWindow())
    expect(bringToFront(w, create)).toBe(w)
    expect(create).not.toHaveBeenCalled()
    expect(w.calls).toEqual(['show', 'focus'])
    expect(w.s.visible).toBe(true)
  })

  it('restores a minimized window', () => {
    const w = fakeWindow({ minimized: true })
    bringToFront(w, () => fakeWindow())
    expect(w.calls).toEqual(['restore', 'focus'])
  })

  it('always focuses, even a window that is already open', () => {
    const w = fakeWindow()
    bringToFront(w, () => fakeWindow())
    expect(w.calls).toEqual(['focus'])
  })
})

describe('the tray menu', () => {
  it('offers Open, Start Live, New chat and Quit, each doing what it says', () => {
    const a = { open: vi.fn(), newChat: vi.fn(), live: vi.fn(), quit: vi.fn() }
    const menu = trayMenu(a)
    expect(menu.map((m) => m.label ?? m.type)).toEqual(['Open Worky', 'Start Live', 'New chat', 'separator', 'Quit Worky'])
    menu.forEach((m) => m.click?.())
    expect(a.open).toHaveBeenCalledOnce()
    expect(a.live).toHaveBeenCalledOnce()
    expect(a.newChat).toHaveBeenCalledOnce()
    expect(a.quit).toHaveBeenCalledOnce()
  })
})

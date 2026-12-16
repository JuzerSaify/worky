/**
 * Live (0.9.6): what the bar shows as a session goes, the shortcut carried over from voice mode,
 * and how a Live request is planned (on the screen, fast, on Flash).
 */
import { describe, expect, it, vi } from 'vitest'
import { tmpdir } from 'node:os'
import { DEFAULT_SETTINGS, VOICE_HOTKEY, type AgentEvent, type RunRequest, type Settings } from '@shared/types'
import { captionOf, foldLive, LIVE_IDLE, type LiveView } from '@shared/livebar'
import { effortSettings } from '@shared/models'
import { planTask } from '../src/main/agent/router'

vi.mock('electron', () => ({ app: { getPath: () => tmpdir() } }))
const { liveFromVoice, mergeSettings } = await import('../src/main/settings')

const fold = (events: AgentEvent[], from: LiveView = LIVE_IDLE) => events.reduce(foldLive, from)

describe('the Live bar follows the session', () => {
  it('shows the request, the step it’s on, and the answer as it’s written', () => {
    const v = fold([
      { type: 'turn', runId: 'r', threadId: 't', text: 'Turn on dark mode' },
      { type: 'live', runId: 'r', state: 'working' },
      { type: 'tool', runId: 'r', toolId: '1', name: 'computer_click', title: 'Clicked Appearance', status: 'running' },
      { type: 'tool', runId: 'r', toolId: '1', name: 'computer_click', title: 'Clicked Appearance', status: 'done' },
      { type: 'text', runId: 'r', delta: 'Done. ' },
      { type: 'text', runId: 'r', delta: 'Dark mode is on.' }
    ])
    expect(v).toMatchObject({ phase: 'working', request: 'Turn on dark mode', step: 'Clicked Appearance', steps: 1, caption: 'Done. Dark mode is on.', threadId: 't' })
  })

  it('starts each new request clean, and clears the step while it waits', () => {
    const v = fold([
      { type: 'turn', runId: 'r', threadId: 't', text: 'First' },
      { type: 'tool', runId: 'r', toolId: '1', name: 'computer_click', title: 'Clicked', status: 'running' },
      { type: 'error', runId: 'r', message: 'Oops' },
      { type: 'live', runId: 'r', state: 'waiting' }
    ])
    expect(v).toMatchObject({ phase: 'waiting', step: '', error: 'Oops' })
    const next = foldLive(v, { type: 'turn', runId: 'r~1', threadId: 't', text: 'Second' })
    expect(next).toMatchObject({ phase: 'working', request: 'Second', caption: '', step: '', steps: 0 })
    expect(next.error).toBeUndefined()
  })

  it('asks for an OK in the bar, and drops the question once it’s answered', () => {
    const asked = foldLive(LIVE_IDLE, { type: 'approval', runId: 'r', request: { id: 'a1', title: 'Send email to Sam?', detail: 'Weekly report' } } as AgentEvent)
    expect(asked.approval).toEqual({ id: 'a1', title: 'Send email to Sam?', detail: 'Weekly report' })
    expect(foldLive(asked, { type: 'approval-resolved', runId: 'r', id: 'other' } as AgentEvent).approval).toBeDefined()
    expect(foldLive(asked, { type: 'approval-resolved', runId: 'r', id: 'a1' } as AgentEvent).approval).toBeUndefined()
  })

  it('says when the session ends, and forgets a pending question', () => {
    const v = fold([{ type: 'approval', runId: 'r', request: { id: 'a1', title: 'OK?' } } as AgentEvent, { type: 'live', runId: 'r', state: 'ended' }])
    expect(v.phase).toBe('ended')
    expect(v.approval).toBeUndefined()
  })

  it('keeps the end of a long answer and drops what was taken back', () => {
    const long = fold([{ type: 'text', runId: 'r', delta: 'x'.repeat(3000) + 'END' }])
    expect(long.caption.length).toBeLessThanOrEqual(1201)
    expect(long.caption.endsWith('END')).toBe(true)
    expect(foldLive(long, { type: 'retract', runId: 'r' } as AgentEvent).caption).toBe('')
  })

  it('captions the last paragraph, without markdown', () => {
    expect(captionOf('Looking at the screen.\n\n**Done.** Wi-Fi is in `Settings` > Network.')).toBe('Done. Wi-Fi is in Settings > Network.')
    expect(captionOf('## Steps\n- Open *Settings*\n- Click [Network](https://x.y)')).toBe('Steps Open Settings Click Network')
    expect(captionOf('Saved my_report_final.docx to Desktop')).toBe('Saved my_report_final.docx to Desktop')
    expect(captionOf('')).toBe('')
  })
})

describe('the Live shortcut', () => {
  it('starts with Live on, listening, on the old voice shortcut', () => {
    expect(DEFAULT_SETTINGS.live).toEqual({ enabled: true, hotkey: VOICE_HOTKEY, listen: true })
    expect(mergeSettings({}).live).toEqual(DEFAULT_SETTINGS.live)
  })

  it('carries over a voice shortcut someone picked, and voice mode being off', () => {
    expect(liveFromVoice({ hotkey: 'F9', enabled: false, rules: '' })).toEqual({ hotkey: 'F9', enabled: false })
    expect(mergeSettings({ voice: { hotkey: 'Alt+F2', enabled: true, rules: '' } }).live).toEqual({ enabled: true, hotkey: 'Alt+F2', listen: true })
  })

  it('keeps Live’s own settings once it has them', () => {
    const s = mergeSettings({ voice: { hotkey: 'Alt+F2', enabled: false, rules: '' }, live: { enabled: true, hotkey: 'F8', listen: false } })
    expect(s.live).toEqual({ enabled: true, hotkey: 'F8', listen: false })
  })
})

describe('planning a Live request', () => {
  const req = (prompt: string, over: Partial<RunRequest> = {}): RunRequest => ({ runId: 'r', threadId: 't', prompt, workMode: 'cowork', live: true, ...over })
  const settings = (over: Partial<Settings> = {}): Settings => ({ ...DEFAULT_SETTINGS, ...over })

  it('works on the screen whatever the words, never in a browser out of sight', () => {
    const p = planTask(req('Find the download button on this page'), settings())
    expect(p).toMatchObject({ category: 'computer', computerUse: true, live: true, browserTools: false })
    expect(p.reason).toMatch(/^Live/)
  })

  it('answers in a beat: no thinking up to Medium, on Flash, which sees the screen', () => {
    expect(effortSettings('low', { live: true })).toMatchObject({ thinking: 'off', model: { id: 'deepseek-flash' } })
    expect(effortSettings('medium', { live: true }).thinking).toBe('off')
    expect(effortSettings('high', { live: true }).thinking).not.toBe('off')
    expect(effortSettings('max', { live: true }).model.id).toBe('deepseek-flash')
    expect(planTask(req('Turn on dark mode', { effort: 'medium' }), settings()).thinking).toBe('off')
  })

  it('isn’t Live when computer use is off in Settings', () => {
    const p = planTask(req('Turn on dark mode'), settings({ computerUse: { ...DEFAULT_SETTINGS.computerUse, enabled: false } }))
    expect(p.computerUse).toBeUndefined()
  })
})

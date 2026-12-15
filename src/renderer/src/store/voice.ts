import { create } from 'zustand'
import { cleanTranscript, isStopPhrase } from '@shared/voice'
import { Mic } from '@/lib/mic'
import { cancelRun, sendPrompt, steerRun } from '@/lib/run'
import { useApp } from './app'
import { activeRunFor, useThreads } from './threads'

/**
 * Voice mode. Press the shortcut (or the mic in the composer) and talk: the first phrase starts the
 * task as soon as you pause, while Worky keeps listening; what you say next is added to the running
 * task ("…and save it to my desktop", "no, the other folder"). "Stop" on its own stops it.
 * Press the shortcut again to stop listening; it also stops after a minute of quiet.
 */

export type VoiceStatus = 'off' | 'starting' | 'listening' | 'hearing'

export interface Heard {
  id: number
  text: string
  /** What Worky did with it. */
  as: 'started' | 'added' | 'queued' | 'stopped' | 'ignored'
  at: number
}

interface VoiceState {
  status: VoiceStatus
  level: number
  /** Phrases sent to speech-to-text and not back yet. */
  pending: number
  heard: Heard[]
  error: string | null
  /** The chat this listening session talks to. */
  threadId: string | null
  toggle(): void
  start(): Promise<void>
  stop(): void
  clearError(): void
}

const IDLE_STOP_MS = 60_000
let mic: Mic | null = null
let order: Promise<void> = Promise.resolve()
let idle: ReturnType<typeof setTimeout> | null = null
let nextId = 1

function armIdle() {
  if (idle) clearTimeout(idle)
  idle = setTimeout(() => {
    // Don't cut someone off mid-task: keep listening while Worky works in this chat.
    const t = useVoice.getState().threadId
    const running = t ? activeRunFor(useThreads.getState().threads[t]) : undefined
    if (running || useVoice.getState().pending) return armIdle()
    useVoice.getState().stop()
  }, IDLE_STOP_MS)
}

export const useVoice = create<VoiceState>((set, get) => ({
  status: 'off',
  level: 0,
  pending: 0,
  heard: [],
  error: null,
  threadId: null,

  toggle() {
    if (get().status === 'off') void get().start()
    else get().stop()
  },

  async start() {
    if (get().status !== 'off') return
    const settings = useApp.getState().settings
    if (settings?.voice && !settings.voice.enabled) {
      set({ error: 'Voice is turned off in Settings → Voice.' })
      return
    }
    if (useApp.getState().deepseek?.hasKey === false) {
      set({ error: 'Add your DeepSeek API key first: voice uses the same key.' })
      return
    }
    set({ status: 'starting', error: null, heard: [], threadId: useThreads.getState().activeId })
    const allowed = await window.worky.voice.permission().catch(() => false)
    if (!allowed) {
      set({ status: 'off', error: 'Worky can’t use the microphone. Allow it in your system’s privacy settings, then try again.' })
      return
    }
    mic = new Mic({
      speech: () => {
        if (get().status !== 'off') set({ status: 'hearing' })
        armIdle()
      },
      level: (level) => set({ level }),
      phrase: (wav) => {
        if (get().status !== 'off') set({ status: 'listening' })
        set({ pending: get().pending + 1 })
        // Transcribe at once; act on phrases in the order they were said.
        const result = window.worky.voice.transcribe(wav).catch((e) => ({ ok: false as const, error: String(e), status: 0 }))
        order = order.then(async () => {
          const r = await result
          set({ pending: Math.max(0, get().pending - 1) })
          if (!r.ok) {
            set({ error: r.error })
            return
          }
          const text = cleanTranscript(r.text)
          if (text) await act(text)
        })
      }
    })
    try {
      await mic.start()
      set({ status: 'listening' })
      armIdle()
    } catch (e) {
      mic = null
      const denied = /denied|permission|notallowed/i.test(String((e as Error)?.name ?? '') + String(e))
      set({ status: 'off', error: denied ? 'Worky can’t use the microphone. Allow it in your system’s privacy settings, then try again.' : 'No microphone found.' })
    }
  },

  stop() {
    if (idle) clearTimeout(idle)
    idle = null
    mic?.stop()
    mic = null
    set({ status: 'off', level: 0 })
  },

  clearError() {
    set({ error: null })
  }
}))

function note(text: string, as: Heard['as']) {
  useVoice.setState((s) => ({ heard: [...s.heard, { id: nextId++, text, as, at: Date.now() }].slice(-6) }))
}

/** One phrase, heard: start the task, add to it, or stop it. */
async function act(text: string) {
  const v = useVoice.getState()
  const threads = useThreads.getState()
  const thread = v.threadId && threads.threads[v.threadId] ? v.threadId : null
  const running = thread ? activeRunFor(threads.threads[thread]) : undefined
  void window.worky.voice.heard(text)
  if (isStopPhrase(text)) {
    if (running?.runId) cancelRun(running.runId)
    note(text, running ? 'stopped' : 'ignored')
    return
  }
  if (thread && running) {
    if (await steerRun(thread, text)) return note(text, 'added')
    // It finished just now: this goes out as the next message.
    const q = useThreads.getState().threads[thread]?.queued
    useThreads.getState().setQueued(thread, q ? { ...q, text: `${q.text}\n\n${text}` } : { text, attachments: [] })
    return note(text, 'queued')
  }
  if (thread && useThreads.getState().activeId !== thread) useThreads.getState().setActive(thread)
  useApp.getState().setView('chat')
  void sendPrompt(text, [], { threadId: thread ?? undefined, voice: true })
  // A new chat was made for it: the rest of this session talks to that one.
  if (!thread) useVoice.setState({ threadId: useThreads.getState().activeId })
  note(text, 'started')
}

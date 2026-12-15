import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Field } from '@/components/form'
import { useApp } from '@/store/app'
import { useVoice } from '@/store/voice'
import { ASR_LANGUAGES } from '@shared/voice'
import { DEFAULT_SETTINGS } from '@shared/types'
import { acceleratorFrom, prettyAccelerator } from './QuickAskPrefs'

function Group({ children }: { children: React.ReactNode }) {
  return <div className="divide-y rounded-xl border bg-card px-5">{children}</div>
}

/** Settings → Voice: the shortcut, standing rules for what you ask by voice, and what's supported. */
export function VoiceSettings() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const v = { ...DEFAULT_SETTINGS.voice, ...(settings.voice ?? {}) }
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const [rules, setRules] = useState(v.rules)
  const listening = useVoice((s) => s.status !== 'off')

  const save = async (patch: Partial<typeof v>) => {
    await update({ voice: { ...v, ...patch } })
    const status = await window.worky.voice.status()
    setError(status.ok ? undefined : status.error)
  }

  useEffect(() => {
    void window.worky.voice.status().then((s) => setError(s.ok ? undefined : s.error))
  }, [])

  useEffect(() => {
    if (!recording) return
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') return setRecording(false)
      const acc = acceleratorFrom(e)
      if (!acc) return
      setRecording(false)
      void save({ hotkey: acc })
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  })

  const languages = Object.values(ASR_LANGUAGES)
  return (
    <div>
      <h2 className="text-[19px] font-medium tracking-[-0.015em]">Voice</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Talk to Worky from any app. It starts on your first sentence while you keep talking, and what you say next is added to the task. Worky shows what it heard but doesn’t talk back.
      </p>
      <div className="mt-6 space-y-4">
        <Group>
          <Field label="Talk to Worky" description="Turns on the voice shortcut and the mic button in the chat box.">
            <Switch checked={v.enabled} onCheckedChange={(on) => void save({ enabled: on })} aria-label="Talk to Worky" />
          </Field>
          <Field label="Shortcut" description={error ?? (recording ? 'Press the keys you want, or Esc to cancel.' : 'Press it once to start listening and again to stop, from any app.')}>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="h-8 min-w-[150px] rounded-lg font-mono text-[12.5px]" disabled={!v.enabled} onClick={() => setRecording((r) => !r)} aria-label="Change the voice shortcut">
                {recording ? 'Press keys…' : prettyAccelerator(v.hotkey)}
              </Button>
              <Button variant="ghost" size="sm" className="h-8 rounded-lg" disabled={!v.enabled} onClick={() => useVoice.getState().toggle()}>
                {listening ? 'Stop' : 'Try it'}
              </Button>
            </div>
          </Field>
          <Field label="Stop a task by voice" description="Say “stop” or “cancel” on its own. Esc twice works too.">
            <span className="text-[12.5px] text-muted-foreground">Always on</span>
          </Field>
        </Group>
        <Group>
          <div className="py-4">
            <div className="text-[14px] font-medium">Standing rules</div>
            <p className="mt-0.5 text-[13px] text-muted-foreground">Worky follows these for everything you ask by voice. One per line.</p>
            <textarea
              value={rules}
              onChange={(e) => setRules(e.target.value)}
              onBlur={() => rules !== v.rules && void save({ rules: rules.slice(0, 3000) })}
              rows={4}
              disabled={!v.enabled}
              placeholder={'Use Chrome for anything on the web\nNever send a message without showing me first\nSave files to my Desktop'}
              className="mt-3 w-full resize-y rounded-lg border bg-background px-3 py-2 text-[13.5px] leading-relaxed outline-none placeholder:text-muted-foreground/70 focus-visible:ring-2 focus-visible:ring-ring/40 disabled:opacity-60"
              aria-label="Standing rules for voice"
            />
          </div>
        </Group>
        <Group>
          <Field
            label="Languages"
            description={`DeepSeek’s speech-to-text picks up the language by itself: ${languages.join(', ')}. Urdu isn’t on DeepSeek’s list yet.`}
          >
            <span className="text-[12.5px] text-muted-foreground tabular-nums">{languages.length}</span>
          </Field>
          <Field label="Privacy" description="Each phrase is sent to DeepSeek to be written down, with the same API key as chat, only while Worky is listening. Worky doesn’t keep the audio.">
            <span className="text-[12.5px] text-muted-foreground">Phrase by phrase</span>
          </Field>
        </Group>
      </div>
    </div>
  )
}

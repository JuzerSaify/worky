import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Field } from '@/components/form'
import { useApp } from '@/store/app'
import { useVoice } from '@/store/voice'
import { ASR_LANGUAGES } from '@shared/voice'
import { DEFAULT_SETTINGS } from '@shared/types'
import { LivePrefs } from '@/features/live/LivePrefs'

function Group({ children }: { children: React.ReactNode }) {
  return <div className="divide-y rounded-xl border bg-card px-5">{children}</div>
}

/** Settings → Live and voice: Live's shortcut, standing rules for what you ask by voice, and what's supported. */
export function VoiceSettings() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const v = { ...DEFAULT_SETTINGS.voice, ...(settings.voice ?? {}) }
  const [rules, setRules] = useState(v.rules)
  const listening = useVoice((s) => s.status !== 'off')

  const save = (patch: Partial<typeof v>) => update({ voice: { ...v, ...patch } })

  const languages = Object.values(ASR_LANGUAGES)
  return (
    <div>
      <h2 className="text-[19px] font-medium tracking-[-0.015em]">Live and voice</h2>
      <p className="mt-1 text-sm text-muted-foreground">
        Live opens a small bar over any app: talk or type, and Worky works on your screen while you watch. Worky shows what it heard but doesn’t talk back.
      </p>
      <div className="mt-6 space-y-4">
        <LivePrefs />
        <Group>
          <Field label="Talk to Worky" description="Turns on the mic button in the chat box and in Live.">
            <Switch checked={v.enabled} onCheckedChange={(on) => void save({ enabled: on })} aria-label="Talk to Worky" />
          </Field>
          <Field label="Try it in the chat box" description="Worky starts on your first sentence, and what you say next is added to the task.">
            <Button variant="ghost" size="sm" className="h-8 rounded-lg" disabled={!v.enabled} onClick={() => useVoice.getState().toggle()}>
              {listening ? 'Stop' : 'Try it'}
            </Button>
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

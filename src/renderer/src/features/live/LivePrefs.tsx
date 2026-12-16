import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Field } from '@/components/form'
import { useApp } from '@/store/app'
import { DEFAULT_SETTINGS } from '@shared/types'
import { acceleratorFrom, prettyAccelerator } from '@/features/settings/QuickAskPrefs'

/** Live's settings: the shortcut that opens it from any app, and whether it listens straight away. */
export function LivePrefs({ className }: { className?: string }) {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const live = { ...DEFAULT_SETTINGS.live, ...(settings.live ?? {}) }
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState<string | undefined>()

  const save = async (patch: Partial<typeof live>) => {
    await update({ live: { ...live, ...patch } })
    const status = await window.worky.live.status()
    setError(status.ok ? undefined : status.error)
  }

  useEffect(() => {
    void window.worky.live.status().then((s) => setError(s.ok ? undefined : s.error))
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

  return (
    <div className={className ?? 'divide-y rounded-xl border bg-card px-5'}>
      <Field label="Shortcut from any app" description={live.enabled ? `${prettyAccelerator(live.hotkey)} opens Live wherever you are, and ends it.` : 'Off. Live opens only from Worky.'}>
        <Switch checked={live.enabled} onCheckedChange={(on) => void save({ enabled: on })} aria-label="Live shortcut from any app" />
      </Field>
      <Field label="Shortcut" description={error ?? (recording ? 'Press the keys you want, or Esc to cancel.' : 'Click to set a new one.')}>
        <Button
          variant="outline"
          size="sm"
          className="h-8 min-w-[150px] rounded-lg font-mono text-[12.5px]"
          disabled={!live.enabled}
          onClick={() => setRecording((r) => !r)}
          aria-label="Change the Live shortcut"
        >
          {recording ? 'Press keys…' : prettyAccelerator(live.hotkey)}
        </Button>
      </Field>
      <Field label="Listen when Live opens" description="Start talking right away. You can always type instead.">
        <Switch checked={live.listen} onCheckedChange={(on) => void save({ listen: on })} aria-label="Listen when Live opens" />
      </Field>
    </div>
  )
}

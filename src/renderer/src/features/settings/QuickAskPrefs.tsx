import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import { Field } from '@/components/form'
import { useApp } from '@/store/app'
import { DEFAULT_SETTINGS } from '@shared/types'

const isMac = navigator.platform.toLowerCase().includes('mac')

/** "CommandOrControl+Shift+Space" as people read it: "Ctrl + Shift + Space", "⌘ ⇧ Space". */
export function prettyAccelerator(acc: string): string {
  const map: Record<string, string> = isMac
    ? { CommandOrControl: '⌘', Command: '⌘', Cmd: '⌘', Control: '⌃', Ctrl: '⌃', Alt: '⌥', Option: '⌥', Shift: '⇧', Super: '⌘' }
    : { CommandOrControl: 'Ctrl', Command: 'Win', Cmd: 'Win', Control: 'Ctrl', Ctrl: 'Ctrl', Alt: 'Alt', Option: 'Alt', Shift: 'Shift', Super: 'Win' }
  return acc
    .split('+')
    .map((k) => map[k] ?? k)
    .join(isMac ? ' ' : ' + ')
}

/** An Electron accelerator from a key press, or null while only modifiers are held. */
export function acceleratorFrom(e: KeyboardEvent): string | null {
  const mods: string[] = []
  if (e.ctrlKey || e.metaKey) mods.push('CommandOrControl')
  if (e.altKey) mods.push('Alt')
  if (e.shiftKey) mods.push('Shift')
  const k = e.key
  if (['Control', 'Meta', 'Alt', 'Shift'].includes(k)) return null
  const key = k === ' ' ? 'Space' : /^F\d{1,2}$/.test(k) ? k : k.length === 1 ? k.toUpperCase() : ({ ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right', Enter: 'Enter', Backspace: 'Backspace' } as Record<string, string>)[k]
  if (!key) return null
  // A global shortcut needs a modifier, except the function keys.
  if (!mods.length && !/^F\d{1,2}$/.test(key)) return null
  return [...mods, key].join('+')
}

function Group({ children }: { children: React.ReactNode }) {
  return <div className="divide-y rounded-xl border bg-card px-5">{children}</div>
}

/** Settings → Preferences: the quick-ask bar and its shortcut. */
export function QuickAskPrefs() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const qa = { ...DEFAULT_SETTINGS.quickAsk, ...(settings.quickAsk ?? {}) }
  const [recording, setRecording] = useState(false)
  const [error, setError] = useState<string | undefined>()

  const save = async (patch: Partial<typeof qa>) => {
    await update({ quickAsk: { ...qa, ...patch } })
    const status = await window.worky.quick.status()
    setError(status.ok ? undefined : status.error)
  }

  useEffect(() => {
    void window.worky.quick.status().then((s) => setError(s.ok ? undefined : s.error))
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
    <>
      <h3 className="pt-3 text-[12.5px] font-medium text-muted-foreground">Quick ask</h3>
      <Group>
        <Field label="Open Worky from any app" description={`Press ${prettyAccelerator(qa.hotkey)} anywhere to ask Worky something without switching windows.`}>
          <Switch checked={qa.enabled} onCheckedChange={(v) => void save({ enabled: v })} aria-label="Open Worky from any app" />
        </Field>
        <Field label="Shortcut" description={error ?? (recording ? 'Press the keys you want, or Esc to cancel.' : 'Click to set a new one.')}>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" className="h-8 min-w-[150px] rounded-lg font-mono text-[12.5px]" disabled={!qa.enabled} onClick={() => setRecording((r) => !r)} aria-label="Change the quick-ask shortcut">
              {recording ? 'Press keys…' : prettyAccelerator(qa.hotkey)}
            </Button>
            <Button variant="ghost" size="sm" className="h-8 rounded-lg" disabled={!qa.enabled} onClick={() => void window.worky.quick.open()}>
              Try it
            </Button>
          </div>
        </Field>
      </Group>
    </>
  )
}

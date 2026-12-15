import { Mic, MicOff, X } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/utils'
import { useApp } from '@/store/app'
import { useVoice, type Heard } from '@/store/voice'
import { prettyAccelerator } from '@/features/settings/QuickAskPrefs'
import { VOICE_HOTKEY } from '@shared/types'

const AS: Record<Heard['as'], string> = {
  started: 'Started',
  added: 'Added to the task',
  queued: 'Next message',
  stopped: 'Stopped the task',
  ignored: 'Nothing to stop'
}

/** The voice-mode line above the composer: listening state, a live level, and what was heard. */
export function VoiceBar() {
  const status = useVoice((s) => s.status)
  const level = useVoice((s) => s.level)
  const pending = useVoice((s) => s.pending)
  const heard = useVoice((s) => s.heard)
  const error = useVoice((s) => s.error)
  if (status === 'off' && !error) return null
  const last = heard.at(-1)
  const label =
    status === 'starting' ? 'Starting the microphone…' : status === 'hearing' ? 'Hearing you…' : pending ? 'Writing down what you said…' : last ? 'Listening. Keep talking to add to it.' : 'Listening. Say what you want done.'
  return (
    <div className="rise-in mb-2 px-1" role="status" aria-live="polite">
      {error ? (
        <div className="flex items-center gap-2 rounded-2xl border border-warning/30 bg-warning/8 px-3 py-2 text-[13px] text-warning">
          <MicOff className="size-4 shrink-0" />
          <span className="min-w-0 flex-1">{error}</span>
          <Button size="icon-xs" variant="ghost" className="size-6 text-warning hover:bg-warning/10" onClick={() => useVoice.getState().clearError()} aria-label="Dismiss">
            <X className="size-3.5" />
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border bg-card px-3 py-2 shadow-xs">
          <Levels level={level} live={status === 'hearing'} />
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-foreground">{label}</div>
            {last && (
              <div className="truncate text-[12.5px] text-muted-foreground">
                <span className="text-foreground/80">“{last.text}”</span> · {AS[last.as]}
              </div>
            )}
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button size="sm" variant="ghost" className="h-7 rounded-full px-3 text-[12.5px]" onClick={() => useVoice.getState().stop()}>
                Done
              </Button>
            </TooltipTrigger>
            <TooltipContent>Stop listening · {hotkeyLabel(useApp.getState().settings?.voice?.hotkey)}</TooltipContent>
          </Tooltip>
        </div>
      )}
    </div>
  )
}

/** Five bars that follow the voice level. */
function Levels({ level, live }: { level: number; live: boolean }) {
  const shape = [0.45, 0.8, 1, 0.8, 0.45]
  return (
    <div className="flex h-6 w-7 shrink-0 items-center justify-center gap-[3px]" aria-hidden>
      {shape.map((k, i) => (
        <span
          key={i}
          className={cn('w-[3px] rounded-full transition-[height] duration-100', live ? 'bg-foreground' : 'bg-muted-foreground/60')}
          style={{ height: `${Math.round(4 + Math.min(1, level * k * 1.6) * 18)}px` }}
        />
      ))}
    </div>
  )
}

/** The mic button in the composer: starts and stops voice mode. */
export function MicButton() {
  const status = useVoice((s) => s.status)
  const on = status !== 'off'
  const hotkey = hotkeyLabel(useApp((s) => s.settings?.voice?.hotkey))
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          size="icon"
          variant="ghost"
          onClick={() => useVoice.getState().toggle()}
          aria-label={on ? 'Stop listening' : 'Talk to Worky'}
          aria-pressed={on}
          className={cn('size-9 shrink-0 rounded-full text-muted-foreground hover:text-foreground', on && 'voice-live bg-foreground text-background hover:bg-foreground/85 hover:text-background')}
        >
          <Mic className="size-[18px]" />
        </Button>
      </TooltipTrigger>
      <TooltipContent>{on ? 'Stop listening' : 'Talk: Worky starts as you speak'} · {hotkey}</TooltipContent>
    </Tooltip>
  )
}

export function hotkeyLabel(accel: string | undefined): string {
  return prettyAccelerator(accel || VOICE_HOTKEY)
}

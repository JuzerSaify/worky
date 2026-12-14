import { useEffect, useState } from 'react'
import { PROVIDERS } from '@shared/providers'
import { PROVIDER_IDS, type ProviderId } from '@shared/types'
import { useApp } from '@/store/app'
import { BOT_HUES, BOT_LOOKS, BOT_TEMPLATES, EMPTY_BOT, nextRun, scheduleLabel, useBots, whenLabel, type BotDraft, type BotSchedule } from '@/store/bots'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Folder, X } from '@/components/icons'
import { BotTile } from './BotTile'
import { openBot, runBot } from '@/lib/run'
import { cn } from '@/lib/utils'

const SCHEDULES: { id: BotSchedule; label: string }[] = [
  { id: 'off', label: 'On demand' },
  { id: 'hourly', label: 'Hourly' },
  { id: 'daily', label: 'Daily' },
  { id: 'weekdays', label: 'Weekdays' },
  { id: 'weekly', label: 'Weekly' }
]
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

const control = 'h-9 rounded-lg border border-input bg-background px-3 text-[13.5px] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/25'

/** Make or edit a bot: who it is, what it always keeps in mind, and when it runs by itself. */
export function BotDialog() {
  const target = useApp((s) => s.botDialog)
  const setTarget = useApp((s) => s.setBotDialog)
  const providers = useApp((s) => s.providers)
  const settings = useApp((s) => s.settings)
  const toast = useApp((s) => s.toast)
  const bots = useBots((s) => s.bots)
  const add = useBots((s) => s.add)
  const edit = useBots((s) => s.edit)
  const remove = useBots((s) => s.remove)
  const [draft, setDraft] = useState<BotDraft>(EMPTY_BOT)
  const editing = target?.id ? bots[target.id] : undefined

  useEffect(() => {
    if (!target) return
    if (target.id && bots[target.id]) {
      const { id: _id, createdAt: _c, threadId: _t, lastRun: _l, ...rest } = bots[target.id]
      setDraft(rest)
    } else {
      const tpl = BOT_TEMPLATES.find((t) => t.key === target.template)
      if (tpl) {
        const { key: _k, ...rest } = tpl
        setDraft({ ...rest, workspace: tpl.key === 'review' || tpl.key === 'release' ? (settings?.workspace ?? null) : null })
      } else setDraft({ ...EMPTY_BOT, hue: BOT_HUES[Object.keys(bots).length % BOT_HUES.length] })
    }
    // Only when the dialog opens for a new target.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target])

  const set = <K extends keyof BotDraft>(k: K, v: BotDraft[K]) => setDraft((d) => ({ ...d, [k]: v }))
  const agents = PROVIDER_IDS.filter((id) => providers[id]?.installed && settings?.providers[id]?.enabled)
  const valid = draft.name.trim().length > 0 && (draft.schedule === 'off' || draft.task.trim().length > 0)
  const next = nextRun(draft)
  const close = () => setTarget(null)

  const save = (run: boolean) => {
    if (!valid) return
    const clean: BotDraft = { ...draft, name: draft.name.trim().slice(0, 60), about: draft.about.trim().slice(0, 140), instructions: draft.instructions.trim(), task: draft.task.trim() }
    let id = editing?.id
    if (id) edit(id, clean)
    else id = add(clean)
    close()
    const bot = useBots.getState().bots[id]
    if (!bot) return
    if (run) runBot(bot, { show: true })
    else if (!editing) openBot(bot)
    toast({ title: editing ? `${bot.name} saved` : `${bot.name} is ready`, description: scheduleLabel(bot), tone: 'success' })
  }

  const pickFolder = async () => {
    const dir = await window.worky.dialog.pickFolder()
    if (dir) set('workspace', dir)
  }

  return (
    <Dialog open={Boolean(target)} onOpenChange={(o) => !o && close()}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} className="max-h-[88vh] max-w-[580px] gap-0 overflow-hidden rounded-3xl p-0">
        <div className="scroll-thin max-h-[calc(88vh-64px)] overflow-y-auto px-6 pt-6 pb-2">
          <DialogTitle className="text-[18px] font-semibold tracking-[-0.01em]">{editing ? `Edit ${editing.name}` : 'New bot'}</DialogTitle>
          <DialogDescription className="mt-1 text-[13px]">A bot keeps one ongoing chat and its own instructions, and can run by itself on a schedule while Worky is open.</DialogDescription>

          <div className="mt-5 flex items-start gap-4">
            <BotTile bot={draft} size={72} live mood={draft.name.trim() ? 'hello' : 'idle'} />
            <div className="min-w-0 flex-1 space-y-2">
              <Input value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="Name, like “Morning brief”" maxLength={60} aria-label="Bot name" className="h-10 text-[15px] font-medium" autoFocus />
              <Input value={draft.about} onChange={(e) => set('about', e.target.value)} placeholder="What it does, in a line" maxLength={140} aria-label="What it does" />
            </div>
          </div>
          <div className="mt-3.5 flex flex-wrap items-center gap-1.5">
            <div className="flex items-center gap-1" role="radiogroup" aria-label="Shape">
              {BOT_LOOKS.map((l) => (
                <button
                  key={l}
                  role="radio"
                  aria-checked={draft.look === l}
                  aria-label={`${l[0].toUpperCase()}${l.slice(1)} shape`}
                  title={`${l[0].toUpperCase()}${l.slice(1)}`}
                  onClick={() => set('look', l)}
                  className={cn('flex size-10 items-center justify-center rounded-xl transition-colors hover:bg-accent', draft.look === l && 'bg-accent ring-1 ring-border')}
                >
                  <BotTile bot={{ look: l, hue: draft.hue }} size={30} tile={false} />
                </button>
              ))}
            </div>
            <span className="mx-1.5 h-6 w-px bg-border" />
            <div className="flex items-center gap-2" role="radiogroup" aria-label="Colour">
              {BOT_HUES.map((h) => (
                <button
                  key={h}
                  role="radio"
                  aria-checked={draft.hue === h}
                  aria-label={`Colour ${BOT_HUES.indexOf(h) + 1}`}
                  onClick={() => set('hue', h)}
                  className={cn('mascot-hued size-6 rounded-full transition-transform hover:scale-110', draft.hue === h && 'ring-2 ring-foreground/60 ring-offset-2 ring-offset-background')}
                  style={{ '--bot-h': h, background: 'var(--m-body)' } as React.CSSProperties}
                />
              ))}
            </div>
          </div>

          <Label htmlFor="bot-instructions" hint="It keeps these in mind in every run: its role, tone, what to always or never do.">
            Instructions
          </Label>
          <Textarea id="bot-instructions" value={draft.instructions} onChange={(e) => set('instructions', e.target.value)} placeholder="You are my… Always… Never…" className="mt-2 min-h-[92px] resize-y text-[13.5px] leading-relaxed" maxLength={4000} />

          <div className="mt-5 grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="bot-agent" className="mt-0">
                Agent
              </Label>
              <select id="bot-agent" value={draft.provider} onChange={(e) => set('provider', e.target.value as ProviderId | 'auto')} className={cn(control, 'mt-2 w-full')}>
                <option value="auto">Auto: best agent per task</option>
                {agents.map((id) => (
                  <option key={id} value={id}>
                    {PROVIDERS[id].name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <Label className="mt-0">Project</Label>
              <div className="mt-2 flex h-9 items-center gap-1 rounded-lg border border-input bg-background pr-1 pl-3 text-[13.5px]">
                <Folder className="size-4 shrink-0 text-muted-foreground" />
                <button onClick={() => void pickFolder()} className="min-w-0 flex-1 truncate text-left" title={draft.workspace ?? undefined}>
                  {draft.workspace ? draft.workspace.split(/[\\/]/).filter(Boolean).pop() : <span className="text-muted-foreground">None: choose a folder</span>}
                </button>
                {draft.workspace && (
                  <button onClick={() => set('workspace', null)} className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground" aria-label="No project">
                    <X className="size-3.5" />
                  </button>
                )}
              </div>
            </div>
          </div>

          <Label hint="Scheduled runs happen while Worky is open; a run missed while it was closed catches up when you open it.">Runs</Label>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <div className="flex rounded-xl bg-muted p-1" role="radiogroup" aria-label="Schedule">
              {SCHEDULES.map((s) => (
                <button
                  key={s.id}
                  role="radio"
                  aria-checked={draft.schedule === s.id}
                  onClick={() => set('schedule', s.id)}
                  className={cn('h-7 rounded-lg px-2.5 text-[12.5px] font-medium text-muted-foreground transition-colors', draft.schedule === s.id && 'bg-background text-foreground shadow-[var(--elev-xs)]')}
                >
                  {s.label}
                </button>
              ))}
            </div>
            {draft.schedule === 'weekly' && (
              <select value={draft.day} onChange={(e) => set('day', Number(e.target.value))} className={control} aria-label="Day">
                {DAYS.map((d, i) => (
                  <option key={d} value={i}>
                    {d}
                  </option>
                ))}
              </select>
            )}
            {(draft.schedule === 'daily' || draft.schedule === 'weekdays' || draft.schedule === 'weekly') && (
              <input type="time" value={draft.time} onChange={(e) => set('time', e.target.value || '09:00')} className={control} aria-label="Time" />
            )}
          </div>
          {next && <p className="mt-2 text-[12.5px] text-muted-foreground">Next run: {whenLabel(next)}</p>}

          <Label htmlFor="bot-task" hint={draft.schedule === 'off' ? 'What “Run now” asks it to do.' : 'What it does on every scheduled run.'}>
            Task
          </Label>
          <Textarea id="bot-task" value={draft.task} onChange={(e) => set('task', e.target.value)} placeholder="Check… and tell me…" className="mt-2 mb-3 min-h-[68px] resize-y text-[13.5px] leading-relaxed" maxLength={2000} />
        </div>

        <div className="flex items-center gap-2 border-t bg-muted/30 px-6 py-3">
          {editing && (
            <Button
              variant="ghost"
              size="sm"
              className="text-destructive hover:text-destructive"
              onClick={() => {
                remove(editing.id)
                close()
                toast({ title: `${editing.name} deleted` })
              }}
            >
              Delete
            </Button>
          )}
          <div className="flex-1" />
          <Button variant="ghost" size="sm" onClick={close}>
            Cancel
          </Button>
          <Button variant="outline" size="sm" disabled={!valid || !draft.task.trim()} onClick={() => save(true)}>
            Save and run
          </Button>
          <Button size="sm" disabled={!valid} onClick={() => save(false)}>
            {editing ? 'Save' : 'Create bot'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

function Label({ htmlFor, hint, className, children }: { htmlFor?: string; hint?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={cn('mt-5', className)}>
      <label htmlFor={htmlFor} className="text-[13.5px] font-medium">
        {children}
      </label>
      {hint && <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{hint}</p>}
    </div>
  )
}

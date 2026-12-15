import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Bot, CircleCheck, Compass, Folder, FolderOpen, History, Monitor, ShieldCheck } from '@/components/icons'
import { EFFORT_META } from '@shared/models'
import { EFFORT_LEVELS, type Autonomy, type EffortMode, type ThemePref } from '@shared/types'
import { useApp } from '@/store/app'
import { Logo, ProviderTile, UserAvatar } from '@/components/brand'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { OptionCard, Segmented } from '@/components/form'
import { AUTONOMY_META } from '@/components/pickers'
import { DeepSeekSetup } from '@/components/providers'
import { Mascot } from '@/features/mascot/Mascot'
import { ThemeCards } from '../settings/SettingsDialog'
import { READY_TASKS } from '@/features/home/readyTasks'
import { sendPrompt } from '@/lib/run'
import { cn, isMac, shortPath } from '@/lib/utils'

const STEPS = 6

/** The first tasks offered at the end of setup: one on files, one on reading, one on the desktop. */
const FIRST_TASKS = READY_TASKS.filter((t) => ['downloads', 'pdf', 'notepad'].includes(t.id))

function Heading({ title, description }: { title: string; description: string }) {
  return (
    <div className="mb-8">
      <h1 className="text-[28px] leading-tight font-semibold tracking-[-0.025em]">{title}</h1>
      <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">{description}</p>
    </div>
  )
}

function Feature({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="flex gap-4">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand [&_svg]:size-[18px]">{icon}</span>
      <div>
        <div className="text-[15px] font-medium">{title}</div>
        <div className="mt-0.5 text-sm leading-relaxed text-muted-foreground">{children}</div>
      </div>
    </div>
  )
}

export function Onboarding() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const key = useApp((s) => s.deepseek)

  const [step, setStep] = useState(0)
  const [name, setName] = useState(settings.userName)
  const [effort, setEffort] = useState<EffortMode>(settings.effort)
  const [autonomy, setAutonomy] = useState<Autonomy>(settings.autonomy)
  const [workspace, setWorkspace] = useState<string | null>(settings.workspace)
  const [theme, setTheme] = useState<ThemePref>(settings.theme)
  const [firstTask, setFirstTask] = useState<string | null>(FIRST_TASKS[0].id)

  const last = step === STEPS - 1

  useEffect(() => {
    if (theme !== settings.theme) void update({ theme })
  }, [theme])

  const next = async () => {
    if (step === 1) await update({ userName: name.trim() })
    if (step === 3) await update({ effort, autonomy })
    if (step === 4) await update({ workspace })
    if (last) {
      await update({ onboarded: true })
      const task = key?.hasKey ? FIRST_TASKS.find((t) => t.id === firstTask) : undefined
      // Let the main window mount first, then start the task in a new chat.
      if (task) setTimeout(() => void sendPrompt(task.prompt), 60)
      return
    }
    setStep((s) => s + 1)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement) && !(e.target instanceof HTMLElement && e.target.closest('form'))) void next()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  return (
    <div className="flex h-full flex-col bg-background">
      <header className={cn('drag flex h-12 shrink-0 items-center gap-2.5', isMac ? 'pl-[82px]' : 'pl-5')}>
        <Logo size={20} />
        <span className="text-[15px] font-semibold tracking-[-0.02em]">Worky</span>
      </header>

      {/* progress */}
      <div className="mx-auto flex w-full max-w-[560px] gap-1.5 px-8 pt-4">
        {Array.from({ length: STEPS }).map((_, i) => (
          <span key={i} className={cn('h-1 flex-1 rounded-full transition-colors duration-300', i <= step ? 'bg-brand' : 'bg-muted')} />
        ))}
      </div>

      <main className="scroll-thin flex-1 overflow-y-auto">
        <div key={step} className="mx-auto w-full max-w-[560px] animate-in px-8 pt-12 pb-10 duration-300 fade-in slide-in-from-bottom-2">
          {step === 0 && (
            <>
              <Mascot size={84} mood="hello" className="-ml-2" />
              <h1 className="mt-6 text-[36px] leading-[1.08] font-semibold tracking-[-0.035em]">
                One agent that does
                <br />
                the work, for real.
              </h1>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                Hi, I’m Worky. I run on DeepSeek with my own tools for files, the terminal, the web and your desktop apps, and I only tell you what I actually checked.
              </p>
              <div className="mt-10 space-y-6">
                <Feature icon={<Bot />} title="Thinks as hard as the task needs">
                  Quick answers for simple asks, step-by-step reasoning for hard ones. Every step it takes shows in the chat, and you can open any of them.
                </Feature>
                <Feature icon={<ShieldCheck />} title="Grounded, not guessed">
                  Before you see a reply, Worky checks its claims against what its tools returned, and corrects anything it can’t back up.
                </Feature>
                <Feature icon={<Monitor />} title="Works in your apps, live">
                  It reads the windows on your screen as text through accessibility, clicks and types by element, and sees what changed after each action.
                </Feature>
                <Feature icon={<History />} title="Every change can be undone">
                  Worky snapshots your folder before each run, so you can review or undo anything it changed.
                </Feature>
                <Feature icon={<Compass />} title="Looks ahead for you">
                  The home screen shows what needs your OK, runs to pick up, changes to review and ideas for what’s next.
                </Feature>

              </div>
            </>
          )}

          {step === 1 && (
            <>
              <Heading title="What should we call you?" description="This appears on your profile and in greetings." />
              <div className="flex items-center gap-4 rounded-2xl border bg-card p-4">
                <UserAvatar name={name || 'You'} className="size-12 text-base" />
                <div className="flex-1">
                  <Input autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" className="h-11 text-base" />
                </div>
              </div>
            </>
          )}

          {step === 2 && (
            <>
              <Heading title="Connect DeepSeek" description="Worky thinks with DeepSeek. It takes about two minutes: an account, some credit and a key." />
              <div className="rounded-2xl border bg-card p-5">
                <div className="mb-4 flex items-center gap-3">
                  <ProviderTile size={38} />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">DeepSeek</div>
                    <div className="truncate text-xs text-muted-foreground">Fast answers and step-by-step thinking, both with tools</div>
                  </div>
                  {key?.hasKey && <span className="rounded-full bg-success/12 px-2.5 py-0.5 text-[11.5px] font-medium text-success">Connected</span>}
                </div>
                <DeepSeekSetup />
              </div>
              {!key?.hasKey && <p className="mt-4 text-sm text-muted-foreground">You can skip this and add a key later in Settings → Agent.</p>}
            </>
          )}

          {step === 3 && (
            <>
              <Heading title="How should Worky work?" description="The recommended defaults let Worky decide how hard to think for each task." />
              <div className="mb-3 text-sm font-medium">Effort</div>
              <Segmented<EffortMode>
                value={effort}
                onChange={setEffort}
                options={[{ value: 'auto', label: 'Auto' }, ...EFFORT_LEVELS.map((e) => ({ value: e as EffortMode, label: EFFORT_META[e].label }))]}
              />
              <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">
                {effort === 'auto' ? 'Recommended. Simple questions get a fast answer; complex builds and hard bugs get deep thinking.' : EFFORT_META[effort].description}
              </p>

              <div className="mt-8 mb-3 text-sm font-medium">Permissions</div>
              <div className="space-y-2">
                {(Object.keys(AUTONOMY_META) as Autonomy[]).map((a) => (
                  <OptionCard
                    key={a}
                    selected={autonomy === a}
                    onClick={() => setAutonomy(a)}
                    icon={AUTONOMY_META[a].icon}
                    title={AUTONOMY_META[a].label}
                    badge={a === 'balanced' ? <Badge variant="secondary">Recommended</Badge> : undefined}
                    description={AUTONOMY_META[a].description}
                  />
                ))}
              </div>
            </>
          )}

          {step === 4 && (
            <>
              <Heading title="Choose a workspace" description="Worky works inside this folder, and you can browse it in the Files panel. You can skip this and pick one later." />
              <div className="flex items-center gap-3 rounded-2xl border bg-card p-4">
                <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted">
                  <Folder className="size-5 text-muted-foreground" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-medium">{workspace ? workspace.split(/[\\/]/).pop() : 'Home folder'}</div>
                  <div className="truncate font-mono text-xs text-muted-foreground">{workspace ? shortPath(workspace, 52) : 'No project selected'}</div>
                </div>
                <Button
                  variant="outline"
                  onClick={async () => {
                    const dir = await window.worky.dialog.pickFolder()
                    if (dir) setWorkspace(dir)
                  }}
                >
                  <FolderOpen /> {workspace ? 'Change' : 'Choose'}
                </Button>
              </div>
              <div className="mt-8 mb-3 text-sm font-medium">Appearance</div>
              <ThemeCards value={theme} onChange={setTheme} />
            </>
          )}

          {step === 5 && (
            <>
              <CircleCheck className="size-11 text-success" strokeWidth={1.75} />
              <h1 className="mt-6 text-[30px] font-semibold tracking-[-0.03em]">You’re all set{name.trim() ? `, ${name.trim().split(' ')[0]}` : ''}.</h1>
              <p className="mt-2 text-[15px] text-muted-foreground">Everything below can be changed later in Settings.</p>
              <div className="mt-8 divide-y rounded-2xl border bg-card">
                {(
                  [
                    ['Agent', key?.hasKey ? 'DeepSeek connected' : 'Add a DeepSeek key in Settings'],
                    ['Effort', effort === 'auto' ? 'Auto' : EFFORT_META[effort].label],
                    ['Permissions', AUTONOMY_META[autonomy].label],
                    ['Workspace', workspace ? shortPath(workspace, 36) : 'Home folder']
                  ] as Array<[string, ReactNode]>
                ).map(([k, v]) => (
                  <div key={k} className="flex items-center justify-between px-5 py-3.5 text-sm">
                    <span className="text-muted-foreground">{k}</span>
                    <span className="font-medium">{v}</span>
                  </div>
                ))}
              </div>
              {key?.hasKey && (
                <section className="mt-8">
                  <h2 className="text-[13px] font-medium">Try your first task</h2>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">You’ll see every step as it works, and you can stop it at any time.</p>
                  <div className="mt-3 grid gap-2">
                    {FIRST_TASKS.map((t) => (
                      <OptionCard key={t.id} selected={firstTask === t.id} onClick={() => setFirstTask(t.id)} icon={t.icon} title={t.title} description={t.detail} />
                    ))}
                    <button
                      onClick={() => setFirstTask(null)}
                      className={cn('mt-1 self-start text-[13px] text-muted-foreground underline-offset-4 hover:text-foreground hover:underline', firstTask === null && 'text-foreground underline')}
                    >
                      Not now, I’ll explore on my own
                    </button>
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      </main>

      <footer className="shrink-0 border-t">
        <div className="mx-auto flex h-[72px] w-full max-w-[560px] items-center gap-2 px-8">
          {step > 0 && (
            <Button variant="ghost" onClick={() => setStep((s) => s - 1)}>
              <ArrowLeft /> Back
            </Button>
          )}
          <div className="flex-1" />
          {step === 4 && !workspace && (
            <Button variant="ghost" onClick={() => void next()}>
              Skip
            </Button>
          )}
          <Button size="lg" onClick={() => void next()} className="min-w-36 rounded-full">
            {step === 0 ? 'Get started' : last ? (key?.hasKey && firstTask ? 'Start this task' : 'Start using Worky') : 'Continue'}
            <ArrowRight />
          </Button>
        </div>
      </footer>
    </div>
  )
}

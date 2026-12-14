import { useEffect, useState, type ReactNode } from 'react'
import { ArrowLeft, ArrowRight, Bot, CircleCheck, Compass, ExternalLink, Folder, FolderOpen, History, Layers, RefreshCw, ShieldCheck } from '@/components/icons'
import { EFFORT_META, PROVIDERS } from '@shared/providers'
import { EFFORT_LEVELS, PROVIDER_IDS, type Autonomy, type EffortMode, type ProviderId, type ThemePref } from '@shared/types'
import { useApp } from '@/store/app'
import { Logo, ProviderIcon, ProviderTile, UserAvatar } from '@/components/brand'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Badge } from '@/components/ui/badge'
import { Kbd } from '@/components/ui/kbd'
import { OptionCard, Segmented, Spinner } from '@/components/form'
import { AUTONOMY_META } from '@/components/pickers'
import { DeepSeekKey, InstallCommand, StatusBadge } from '@/components/providers'
import { Mascot } from '@/features/mascot/Mascot'
import { ThemeCards } from '../settings/SettingsDialog'
import { cn, isMac, hotkey, shortPath } from '@/lib/utils'

const STEPS = 6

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
  const providers = useApp((s) => s.providers)
  const scan = useApp((s) => s.scan)
  const scanning = useApp((s) => s.scanning)

  const [step, setStep] = useState(0)
  const [name, setName] = useState(settings.userName)
  const [provider, setProvider] = useState<ProviderId | 'auto'>(settings.defaultProvider)
  const [effort, setEffort] = useState<EffortMode>(settings.effort)
  const [autonomy, setAutonomy] = useState<Autonomy>(settings.autonomy)
  const [workspace, setWorkspace] = useState<string | null>(settings.workspace)
  const [theme, setTheme] = useState<ThemePref>(settings.theme)

  const installed = PROVIDER_IDS.filter((id) => providers[id]?.installed)
  const checked = PROVIDER_IDS.every((id) => providers[id] !== undefined)
  const last = step === STEPS - 1

  useEffect(() => {
    if (theme !== settings.theme) void update({ theme })
  }, [theme])

  const next = async () => {
    if (step === 1) await update({ userName: name.trim() })
    if (step === 3) await update({ defaultProvider: provider, effort, autonomy })
    if (step === 4) await update({ workspace })
    if (last) return void update({ onboarded: true })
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
                One agent for code
                <br />
                and everything else.
              </h1>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                Hi, I’m Worky. I run on the Claude Code, Codex, Antigravity and OpenCode plans you already pay for, or on DeepSeek with your API key, and I keep an eye on what needs you next.
              </p>
              <div className="mt-10 space-y-6">
                <Feature icon={<Bot />} title="Picks the right agent for every task">
                  It reads each request and chooses the agent and effort that fit: quick for simple asks, deep for hard ones. It can browse the web in its own browser too.
                </Feature>
                <Feature icon={<Layers />} title="Shows its work as artifacts">
                  Pages, apps, diagrams, documents and tables render live beside the chat, with every version kept.
                </Feature>
                <Feature icon={<History />} title="Every change can be undone">
                  Worky snapshots your folder before each run, so you can review or undo anything an agent changed.
                </Feature>
                <Feature icon={<Compass />} title="Looks ahead for you">
                  The home screen shows what needs your OK, runs to pick up, changes to review and ideas for what’s next.
                </Feature>
                <Feature icon={<ShieldCheck />} title="Runs on your machine">
                  Agents run locally through the CLIs you’re signed in to. A DeepSeek key stays encrypted on this computer.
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
              <Heading title="Connect your agents" description="Sign in to the CLIs you already pay for, or paste a DeepSeek API key to start right away with nothing to install." />
              <div className="mb-3 flex items-center justify-between">
                <span className="text-sm text-muted-foreground">{checked ? `${installed.length} of ${PROVIDER_IDS.length} found on this computer` : 'Looking for agents…'}</span>
                <Button size="sm" variant="outline" onClick={() => void scan()} disabled={scanning}>
                  <RefreshCw className={cn(scanning && 'animate-spin')} /> Check again
                </Button>
              </div>
              <div className="divide-y rounded-2xl border bg-card">
                {PROVIDER_IDS.map((id) => {
                  const st = providers[id]
                  return (
                    <div key={id} className="p-4">
                      <div className="flex items-center gap-3">
                        <ProviderTile id={id} size={38} />
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-medium">{PROVIDERS[id].name}</div>
                          <div className="truncate text-xs text-muted-foreground">{PROVIDERS[id].vendor} · {PROVIDERS[id].strengths[0]}</div>
                        </div>
                        {st === undefined || scanning ? <Spinner /> : <StatusBadge id={id} />}
                      </div>
                      {id === 'deepseek' && st !== undefined && !scanning && (
                        <div className="mt-3 pl-[50px]">
                          <DeepSeekKey />
                        </div>
                      )}
                      {id !== 'deepseek' && st && !st.installed && !scanning && (
                        <div className="mt-3 space-y-2 pl-[50px]">
                          <InstallCommand id={id} />
                          <button onClick={() => window.worky.shell.openExternal(PROVIDERS[id].docsUrl)} className="flex items-center gap-1 text-xs font-medium hover:underline">
                            Setup guide <ExternalLink className="size-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
              {checked && installed.length === 0 && (
                <p className="mt-4 text-sm text-muted-foreground">No agents yet — that’s fine. You can finish setup and connect one later in Settings.</p>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <Heading title="How should Worky work?" description="The recommended defaults let the super-agent pick the model and effort for each task." />
              <div className="mb-3 text-sm font-medium">Model</div>
              <div className="grid grid-cols-2 gap-2">
                <OptionCard
                  selected={provider === 'auto'}
                  onClick={() => setProvider('auto')}
                  icon={<Logo size={20} />}
                  title="Auto"
                  badge={<Badge variant="secondary">Recommended</Badge>}
                  description="Best agent for each task"
                  className="col-span-2"
                />
                {installed.map((id) => (
                  <OptionCard key={id} selected={provider === id} onClick={() => setProvider(id)} icon={<ProviderIcon id={id} size={18} />} title={PROVIDERS[id].name} description={PROVIDERS[id].strengths[0]} />
                ))}
              </div>

              <div className="mt-8 mb-3 text-sm font-medium">Effort</div>
              <Segmented<EffortMode>
                value={effort}
                onChange={setEffort}
                options={[{ value: 'auto', label: 'Auto' }, ...EFFORT_LEVELS.map((e) => ({ value: e as EffortMode, label: EFFORT_META[e].short }))]}
              />
              <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">
                {effort === 'auto' ? 'Recommended. Simple questions get low effort; complex builds and hard bugs get high or extra high.' : EFFORT_META[effort].description}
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
              <Heading title="Choose a workspace" description="Agents work inside this folder, and you can browse it in the Files panel. You can skip this and pick one later." />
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
                    ['Agents', installed.length ? (
                      <span className="flex items-center gap-2">
                        {installed.map((id) => (
                          <ProviderIcon key={id} id={id} size={16} />
                        ))}
                        <span className="ml-1">{installed.length} connected</span>
                      </span>
                    ) : 'None yet'],
                    ['Model', provider === 'auto' ? 'Auto' : PROVIDERS[provider].name],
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
              <div className="mt-6 flex flex-wrap gap-x-6 gap-y-2 text-[13px] text-muted-foreground">
                {[
                  ['Search & commands', 'K'],
                  ['New chat', 'N'],
                  ['Workspace panel', 'J']
                ].map(([label, k]) => (
                  <span key={label} className="flex items-center gap-2">
                    <Kbd>
                      {hotkey(k)}
                    </Kbd>
                    {label}
                  </span>
                ))}
              </div>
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
            {step === 0 ? 'Get started' : last ? 'Start using Worky' : 'Continue'}
            <ArrowRight />
          </Button>
        </div>
      </footer>
    </div>
  )
}

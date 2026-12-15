import { useEffect, useState, type ReactNode } from 'react'
import { Settings2, BookMarked, Brain, Bug, Cpu, ExternalLink, Folder, Gauge, Globe, Info, Monitor, Moon, Palette, Sun, User, X } from '@/components/icons'
import { UsageSettings } from '../usage/UsageSettings'
import { MemorySettings } from '../memory/MemorySettings'
import { SkillsSettings } from '../skills/SkillsSettings'
import { DEEPSEEK_MODELS, EFFORT_META } from '@shared/models'
import { EFFORT_LEVELS, type AppInfo, type Autonomy, type EffortMode, type ThemePref, type UpdateState } from '@shared/types'
import { useApp, type SettingsSection } from '@/store/app'
import { progressText } from '@shared/update'
import { useThreads } from '@/store/threads'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { QuickAskPrefs } from './QuickAskPrefs'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { Field, OptionCard, Segmented } from '@/components/form'
import { AUTONOMY_META } from '@/components/pickers'
import { DeepSeekKey } from '@/components/providers'
import { Logo, ProviderIcon } from '@/components/brand'
import { cn, shortPath } from '@/lib/utils'

const SECTIONS: Array<{ id: SettingsSection; label: string; icon: ReactNode }> = [
  { id: 'general', label: 'General', icon: <User /> },
  { id: 'preferences', label: 'Preferences', icon: <Settings2 /> },
  { id: 'agent', label: 'Agent', icon: <Cpu /> },
  { id: 'usage', label: 'Usage', icon: <Gauge /> },
  { id: 'memory', label: 'Memory', icon: <Brain /> },
  { id: 'skills', label: 'Skills', icon: <BookMarked /> },
  { id: 'appearance', label: 'Appearance', icon: <Palette /> },
  { id: 'browser', label: 'Browser', icon: <Globe /> },
  { id: 'computer', label: 'Computer use', icon: <Monitor /> },
  { id: 'about', label: 'About', icon: <Info /> }
]

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <div>
      <h2 className="text-[19px] font-medium tracking-[-0.015em]">{title}</h2>
      {description && <p className="mt-1 text-sm text-muted-foreground">{description}</p>}
      <div className="mt-6 space-y-4">{children}</div>
    </div>
  )
}

function Group({ children }: { children: ReactNode }) {
  return <div className="divide-y rounded-xl border bg-card px-5">{children}</div>
}

export function ThemeCards({ value, onChange }: { value: ThemePref; onChange: (t: ThemePref) => void }) {
  const opts: Array<{ id: ThemePref; label: string; icon: ReactNode }> = [
    { id: 'system', label: 'System', icon: <Monitor /> },
    { id: 'light', label: 'Light', icon: <Sun /> },
    { id: 'dark', label: 'Dark', icon: <Moon /> }
  ]
  return (
    <div className="grid grid-cols-3 gap-3">
      {opts.map((o) => (
        <button
          key={o.id}
          onClick={() => onChange(o.id)}
          className={cn(
            'overflow-hidden rounded-xl border text-left transition-all',
            value === o.id ? 'border-foreground/80 ring-1 ring-foreground/80' : 'hover:border-foreground/25'
          )}
        >
          <div
            className={cn(
              'flex h-20 gap-1.5 p-2.5',
              o.id === 'dark' ? 'bg-[#1f1f1f]' : o.id === 'light' ? 'bg-[#f6f6f6]' : 'bg-[linear-gradient(90deg,#f6f6f6_50%,#1f1f1f_50%)]'
            )}
          >
            <div className={cn('w-1/3 rounded-md', o.id === 'dark' ? 'bg-[#171717]' : 'bg-[#ececec]')} />
            <div className="flex flex-1 flex-col justify-end gap-1.5">
              <div className={cn('h-2 w-2/3 self-end rounded-full', o.id === 'dark' ? 'bg-[#333]' : 'bg-[#e4e4e4]')} />
              <div className={cn('h-5 rounded-lg', o.id === 'light' ? 'bg-white shadow-sm' : 'bg-[#2a2a2a]')} />
            </div>
          </div>
          <div className="flex items-center gap-2 border-t bg-card px-3 py-2 text-[13px] font-medium [&_svg]:size-3.5">
            {o.icon}
            {o.label}
          </div>
        </button>
      ))}
    </div>
  )
}

function General() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const [name, setName] = useState(settings.userName)
  return (
    <Section title="General" description="Your profile and where Worky works.">
      <Group>
        <Field label="Name" description="Shown on your profile and in greetings.">
          <Input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void update({ userName: name.trim() })} className="w-56" placeholder="Your name" />
        </Field>
        <Field label="Workspace folder" description={settings.workspace ? shortPath(settings.workspace, 56) : 'Worky works in your home folder.'}>
          <div className="flex gap-2">
            {settings.workspace && (
              <Button size="sm" variant="ghost" onClick={() => void update({ workspace: null })}>
                Clear
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              onClick={async () => {
                const dir = await window.worky.dialog.pickFolder()
                if (dir) void update({ workspace: dir })
              }}
            >
              <Folder /> Choose…
            </Button>
          </div>
        </Field>
      </Group>
    </Section>
  )
}

const isMacUi = navigator.platform.toLowerCase().includes('mac')

/** Languages Worky can be set to answer in; Auto follows each message. Names as their speakers write them. */
const REPLY_LANGUAGES: Array<{ value: string; label: string }> = [
  { value: 'auto', label: 'The language I write in' },
  ...[
    ['English', 'English'],
    ['Spanish', 'Español'],
    ['Portuguese', 'Português'],
    ['French', 'Français'],
    ['German', 'Deutsch'],
    ['Italian', 'Italiano'],
    ['Dutch', 'Nederlands'],
    ['Turkish', 'Türkçe'],
    ['Russian', 'Русский'],
    ['Ukrainian', 'Українська'],
    ['Polish', 'Polski'],
    ['Arabic', 'العربية'],
    ['Urdu', 'اردو'],
    ['Hindi', 'हिन्दी'],
    ['Bengali', 'বাংলা'],
    ['Indonesian', 'Bahasa Indonesia'],
    ['Vietnamese', 'Tiếng Việt'],
    ['Thai', 'ไทย'],
    ['Chinese (Simplified)', '简体中文'],
    ['Chinese (Traditional)', '繁體中文'],
    ['Japanese', '日本語'],
    ['Korean', '한국어']
  ].map(([value, label]) => ({ value, label }))
]

/** How Worky looks and behaves day to day. Every option takes effect at once. */
function Preferences() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const p = settings.prefs
  const set = (patch: Partial<typeof p>) => void update({ prefs: { ...p, ...patch } })
  const mod = isMacUi ? '⌘' : 'Ctrl'
  return (
    <Section title="Preferences" description="How Worky looks and behaves day to day.">
      <h3 className="pt-1 text-[12.5px] font-medium text-muted-foreground">Chat</h3>
      <Group>
        <Field label="Send messages with" description={p.sendKey === 'enter' ? 'Shift+Enter adds a new line.' : 'Enter adds a new line.'}>
          <Segmented
            value={p.sendKey}
            onChange={(v) => set({ sendKey: v })}
            options={[
              { value: 'enter', label: 'Enter' },
              { value: 'mod-enter', label: `${mod}+Enter` }
            ]}
          />
        </Field>
        <Field label="Chat width" description="Wide gives code and tables more room.">
          <Segmented
            value={p.chatWidth}
            onChange={(v) => set({ chatWidth: v })}
            options={[
              { value: 'normal', label: 'Normal' },
              { value: 'wide', label: 'Wide' }
            ]}
          />
        </Field>
        <Field label="Show time, tokens and cost" description="Under each reply.">
          <Switch checked={p.showUsage} onCheckedChange={(v) => set({ showUsage: v })} aria-label="Show time, tokens and cost" />
        </Field>
        <Field label="Keep the work log open" description="Show every step after a reply finishes, not just the summary line.">
          <Switch checked={p.expandWork} onCheckedChange={(v) => set({ expandWork: v })} aria-label="Keep the work log open" />
        </Field>
      </Group>

      <h3 className="pt-3 text-[12.5px] font-medium text-muted-foreground">Display</h3>
      <Group>
        <Field label="Interface size" description="Text and controls everywhere in Worky.">
          <Segmented
            value={String(p.zoom) as '0.9' | '1' | '1.1' | '1.25'}
            onChange={(v) => set({ zoom: Number(v) })}
            options={[
              { value: '0.9', label: '90%' },
              { value: '1', label: '100%' },
              { value: '1.1', label: '110%' },
              { value: '1.25', label: '125%' }
            ]}
          />
        </Field>
      </Group>

      <h3 className="pt-3 text-[12.5px] font-medium text-muted-foreground">Notifications</h3>
      <Group>
        <Field label="When Worky finishes a long task" description="A desktop notification for tasks that ran longer than 20 seconds.">
          <Segmented
            value={p.notify}
            onChange={(v) => set({ notify: v })}
            options={[
              { value: 'background', label: 'In background' },
              { value: 'always', label: 'Always' },
              { value: 'off', label: 'Never' }
            ]}
          />
        </Field>
      </Group>

      <QuickAskPrefs />

      <h3 className="pt-3 text-[12.5px] font-medium text-muted-foreground">Startup and system</h3>
      <Group>
        <Field label="Open Worky when you sign in" description="Starts with your computer, ready in the background.">
          <Switch checked={p.launchAtLogin} onCheckedChange={(v) => set({ launchAtLogin: v })} aria-label="Open Worky when you sign in" />
        </Field>
        {!isMacUi && (
          <Field
            label="When you close the window"
            description={
              p.onClose === 'tray'
                ? 'Worky keeps running by the clock, so scheduled bots and the quick-ask shortcut keep working. Click its tray icon to open it; right-click to quit.'
                : 'Worky quits. If a task is still running, it asks first.'
            }
          >
            <Segmented
              value={p.onClose ?? 'quit'}
              onChange={(v) => set({ onClose: v })}
              options={[
                { value: 'quit', label: 'Quit Worky' },
                { value: 'tray', label: 'Keep in tray' }
              ]}
            />
          </Field>
        )}
        <Field label="Start with a new chat" description="Open on a fresh chat instead of the last one.">
          <Switch checked={p.newChatOnLaunch} onCheckedChange={(v) => set({ newChatOnLaunch: v })} aria-label="Start with a new chat" />
        </Field>
        <Field label="Check spelling" description="Underline misspelled words as you type.">
          <Switch checked={p.spellcheck} onCheckedChange={(v) => set({ spellcheck: v })} aria-label="Check spelling" />
        </Field>
        <Field label="Offer to report crashes" description="After a crash, show what happened and offer a report. Nothing is sent unless you choose to.">
          <Switch checked={p.crashPrompt !== false} onCheckedChange={(v) => set({ crashPrompt: v })} aria-label="Offer to report crashes" />
        </Field>
      </Group>
      <ProactivePrefs />
    </Section>
  )
}

/** Worky looking ahead: the home feed, the DeepSeek brief and the mascot. */
function ProactivePrefs() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const pro = settings.proactive
  const set = (patch: Partial<typeof pro>) => void update({ proactive: { ...pro, ...patch } })
  return (
    <>
    <h3 className="pt-3 text-[12.5px] font-medium text-muted-foreground">Proactive</h3>
    <Group>
      <Field label="Suggest next steps" description="The home screen shows chats waiting on you, runs to retry, changes to review and ideas for what's next.">
        <Switch checked={pro.enabled} onCheckedChange={(v) => set({ enabled: v })} aria-label="Suggest next steps" />
      </Field>
      <Field label="Daily brief from DeepSeek" description="With a DeepSeek key, Worky writes a short brief from your memory and recent chats. Uses a few cents of API credit a month.">
        <Switch checked={pro.brief} disabled={!pro.enabled} onCheckedChange={(v) => set({ brief: v })} aria-label="Daily brief from DeepSeek" />
      </Field>
      <Field label="Show Worky the mascot" description="Greets you on the home screen and reacts while Worky thinks, works, waits for you and finishes.">
        <Switch checked={pro.mascot} onCheckedChange={(v) => set({ mascot: v })} aria-label="Show the mascot" />
      </Field>
    </Group>
    </>
  )
}

/** The one agent: its DeepSeek connection, how it thinks and what it may do. */
function AgentSettings() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const ds = settings.deepseek
  const setDs = (patch: Partial<typeof ds>) => void update({ deepseek: { ...ds, ...patch } })
  return (
    <Section title="Agent" description="Worky is one agent on DeepSeek, with its own tools for files, the terminal, the web, the browser and your desktop apps.">
      <DeepSeekKey />

      <h3 className="pt-3 text-[12.5px] font-medium text-muted-foreground">Model</h3>
      <div className="space-y-2">
        <OptionCard selected={ds.model === 'auto'} onClick={() => setDs({ model: 'auto' })} icon={<Logo size={18} />} title="Auto" description="DeepSeek Flash, thinking as hard as each task needs; V4 Pro for Heavy" badge={<span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Recommended</span>} />
        {DEEPSEEK_MODELS.map((m) => (
          <OptionCard key={m.id} selected={ds.model === m.id} onClick={() => setDs({ model: m.id as typeof ds.model })} icon={<ProviderIcon size={18} />} title={m.label} description={m.description} />
        ))}
      </div>

      <h3 className="pt-3 text-[12.5px] font-medium text-muted-foreground">Effort</h3>
      <div>
        <Segmented<EffortMode>
          value={settings.effort}
          onChange={(v) => void update({ effort: v })}
          options={[{ value: 'auto', label: 'Auto' }, ...EFFORT_LEVELS.map((e) => ({ value: e as EffortMode, label: EFFORT_META[e].label }))]}
        />
        <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">
          {settings.effort === 'auto'
            ? 'Auto scores every task: quick questions get a fast answer, hard bugs and architecture get deep thinking. It never uses Heavy unless you choose it.'
            : EFFORT_META[settings.effort].description}
        </p>
      </div>

      <h3 className="pt-3 text-[12.5px] font-medium text-muted-foreground">Permissions</h3>
      <div className="space-y-2">
        {(Object.keys(AUTONOMY_META) as Autonomy[]).map((a) => (
          <OptionCard key={a} selected={settings.autonomy === a} onClick={() => void update({ autonomy: a })} icon={AUTONOMY_META[a].icon} title={AUTONOMY_META[a].label} description={AUTONOMY_META[a].description} />
        ))}
      </div>

      <h3 className="pt-3 text-[12.5px] font-medium text-muted-foreground">Show the plan first</h3>
      <div>
        <Segmented<'auto' | 'always' | 'off'>
          value={ds.planFirst ?? 'auto'}
          onChange={(v) => setDs({ planFirst: v })}
          options={[
            { value: 'auto', label: 'Auto' },
            { value: 'always', label: 'Always' },
            { value: 'off', label: 'Off' }
          ]}
        />
        <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">
          {(ds.planFirst ?? 'auto') === 'auto'
            ? 'For tasks that work on your computer, its files or the web, and the hardest code work, Worky shows its steps and waits for your OK before it starts.'
            : ds.planFirst === 'always'
              ? 'Every task that does something waits for your OK on its plan. Questions and writing are answered straight away.'
              : 'Worky starts right away. You can still stop it at any time.'}
        </p>
      </div>

      <h3 className="pt-3 text-[12.5px] font-medium text-muted-foreground">Language</h3>
      <Group>
        <Field label="Answer in" description="Worky writes its replies, plans and notes in this language.">
          <select
            value={ds.language || 'auto'}
            onChange={(e) => setDs({ language: e.target.value })}
            aria-label="Answer in"
            className="h-8 rounded-lg border bg-background px-2.5 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
          >
            {REPLY_LANGUAGES.map((l) => (
              <option key={l.value} value={l.value}>
                {l.label}
              </option>
            ))}
          </select>
        </Field>
      </Group>

      <h3 className="pt-3 text-[12.5px] font-medium text-muted-foreground">Accuracy and safety</h3>
      <Group>
        <Field label="Check answers against the evidence" description="Before a reply is shown, Worky checks its claims against what the tools actually returned and corrects anything unsupported.">
          <Switch checked={ds.factCheck !== false} onCheckedChange={(v) => setDs({ factCheck: v })} aria-label="Check answers against the evidence" />
        </Field>
        <Field label="Review file changes first" description="Each change Worky wants to make to a file is shown as a before/after diff, and nothing is written until you choose Apply. Works in every mode except Read only.">
          <Switch checked={ds.reviewEdits === true} onCheckedChange={(v) => setDs({ reviewEdits: v })} aria-label="Review file changes first" />
        </Field>
        <Field label="Ask before other actions" description="In Ask me first mode, Worky asks in the chat before running commands or changing files outside the safe list.">
          <Switch checked={settings.approvals !== false} onCheckedChange={(v) => void update({ approvals: v })} aria-label="Ask before other actions" />
        </Field>
        <Field label="Checkpoints" description="Snapshot the folder before each run so you can review and undo what changed. Needs git.">
          <Switch checked={settings.checkpoints !== false} onCheckedChange={(v) => void update({ checkpoints: v })} aria-label="Checkpoints" />
        </Field>
        <Field label="Browser tools" description="Let Worky use its browser when a task needs the web.">
          <Switch checked={settings.browserTools} onCheckedChange={(v) => void update({ browserTools: v })} aria-label="Browser tools" />
        </Field>
      </Group>

      <Collapsible>
        <CollapsibleTrigger className="ml-1 text-xs font-medium text-muted-foreground hover:text-foreground">Advanced</CollapsibleTrigger>
        <CollapsibleContent>
          <div className="mt-2 grid grid-cols-2 gap-3 rounded-xl border p-4">
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">API address</span>
              <Input
                defaultValue={ds.baseUrl}
                placeholder="https://api.deepseek.com"
                onBlur={(e) => setDs({ baseUrl: e.target.value.trim() || 'https://api.deepseek.com' })}
                className="font-mono text-xs"
              />
            </label>
            <label className="space-y-1.5">
              <span className="text-xs font-medium text-muted-foreground">Steps per task</span>
              <Input
                type="number"
                min={5}
                max={300}
                defaultValue={ds.maxSteps}
                onBlur={(e) => setDs({ maxSteps: Math.max(5, Math.min(300, Number(e.target.value) || 60)) })}
                className="font-mono text-xs"
              />
            </label>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Section>
  )
}

function Appearance() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  return (
    <Section title="Appearance" description="Worky follows your system theme by default.">
      <ThemeCards value={settings.theme} onChange={(t) => void update({ theme: t })} />
    </Section>
  )
}

/** "https://www.example.com/path" → "example.com" (matches the main process). */
function siteOf(entry: string): string {
  return entry
    .trim()
    .toLowerCase()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//, '')
    .replace(/[/?#].*$/, '')
    .replace(/:\d+$/, '')
    .replace(/^\*\./, '')
    .replace(/^www\./, '')
}

function BlockedSites() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const [draft, setDraft] = useState('')
  const sites = settings.blockedSites ?? []
  const add = () => {
    const site = siteOf(draft)
    if (!site || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site)) return
    if (!sites.includes(site)) void update({ blockedSites: [...sites, site].sort() })
    setDraft('')
  }
  return (
    <div className="py-4">
      <div className="text-sm font-medium">Blocked sites</div>
      <p className="mt-0.5 text-[13px] text-muted-foreground">Worky can’t open these sites or their subdomains in the Worky browser.</p>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          add()
        }}
      >
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="example.com" className="h-8 flex-1" aria-label="Site to block" />
        <Button size="sm" variant="outline" type="submit" disabled={!siteOf(draft)}>
          Block
        </Button>
      </form>
      {sites.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-1.5">
          {sites.map((site) => (
            <span key={site} className="flex h-7 items-center gap-1 rounded-md border bg-muted/40 pr-1 pl-2.5 font-mono text-xs">
              {site}
              <button
                className="flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground [&_svg]:size-3"
                onClick={() => void update({ blockedSites: sites.filter((s) => s !== site) })}
                aria-label={`Unblock ${site}`}
              >
                <X />
              </button>
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

function ComputerSettings() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const cu = settings.computerUse ?? { enabled: true, stepAside: true, confirmRisky: true }
  const set = (patch: Partial<typeof cu>) => void update({ computerUse: { ...cu, ...patch } })
  const [status, setStatus] = useState<{ ok: boolean; reason?: string } | null>(null)
  useEffect(() => {
    void window.worky.computer.status().then(setStatus).catch(() => setStatus({ ok: false, reason: 'Could not check.' }))
  }, [])
  const hotkey = window.worky.platform === 'darwin' ? '⌘⇧Esc' : 'Ctrl+Alt+Esc'
  return (
    <Section title="Computer use" description="Worky can read the apps on your screen and use the mouse and keyboard to work in them. Each chat asks before it starts, and you can take back control at any moment.">
      {status && !status.ok && (
        <div className="rounded-xl border border-warning/30 bg-warning/8 px-4 py-3 text-[13px] leading-relaxed text-warning">{status.reason}</div>
      )}
      <Group>
        <Field label="Let Worky use my computer" description="For requests like “open Excel and sort column B” or “what’s on my screen?”. Worky reads the screen as text through accessibility, so nothing is sent as pictures.">
          <Switch checked={cu.enabled} onCheckedChange={(v) => set({ enabled: v })} />
        </Field>
        <Field label="Step aside while Worky works" description="Worky minimizes itself so it can work in your apps, and comes back when it’s done.">
          <Switch checked={cu.stepAside} disabled={!cu.enabled} onCheckedChange={(v) => set({ stepAside: v })} />
        </Field>
        <Field label="Confirm before anything that can’t be undone" description="Clicks on buttons that send, buy, delete or shut down wait for your OK.">
          <Switch checked={cu.confirmRisky} disabled={!cu.enabled} onCheckedChange={(v) => set({ confirmRisky: v })} />
        </Field>
      </Group>
      <Group>
        <Field label="Take back control" description="While Worky uses your computer, a blue edge and a Stop button show at the top of the screen.">
          <kbd className="rounded-md border bg-muted px-2 py-1 font-mono text-[12px]">{hotkey}</kbd>
        </Field>
      </Group>
    </Section>
  )
}

function BrowserSettings() {
  const toast = useApp((s) => s.toast)
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  return (
    <Section title="Browser" description="Worky’s browser uses its own isolated profile, separate from your everyday browser.">
      <Group>
        <Field label="Confirm before buying, sending or deleting" description="When Worky is about to place an order, pay, send a message or delete something, it waits for your OK.">
          <Switch checked={settings.browserConfirm !== false} onCheckedChange={(v) => void update({ browserConfirm: v })} />
        </Field>
        <BlockedSites />
      </Group>
      <Group>
        <Field label="Clear browsing data" description="Signs Worky’s browser out of every site and clears cookies, cache and storage.">
          <Button
            size="sm"
            variant="outline"
            onClick={async () => {
              await window.worky.browser.clearData()
              toast({ title: 'Browser data cleared', tone: 'success' })
            }}
          >
            Clear data
          </Button>
        </Field>
      </Group>
    </Section>
  )
}

function updateText(u: UpdateState, current?: string, silent = true): string {
  switch (u.status) {
    case 'unsupported':
      return u.reason ?? 'Updates aren’t available for this build.'
    case 'checking':
      return 'Checking for updates…'
    case 'available':
      return u.kind === 'small' ? `Fix release ${u.version} is available.` : `Version ${u.version} is available.`
    case 'downloading':
      return `Downloading ${u.version ?? 'the update'}… ${progressText(u.transferred, u.total, u.bytesPerSecond) || `${u.percent ?? 0}%`}`
    case 'ready':
      if (u.waiting) return `Version ${u.version} installs as soon as Worky finishes its tasks.`
      return u.kind === 'small' && silent
        ? `Fix release ${u.version} is downloaded. It installs quietly while you’re away, or when you quit.`
        : `Version ${u.version} is ready. Restart to finish updating, or it installs when you quit.`
    case 'latest':
      return `You’re on the latest version${current ? ` (${current})` : ''}.`
    case 'error':
      return `Couldn’t check for updates: ${u.error ?? 'unknown error'}. Worky tries again shortly.`
    default:
      return 'Worky checks for updates in the background.'
  }
}

function Updates({ version }: { version?: string }) {
  const u = useApp((s) => s.updateInfo)
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const setInfo = useApp((s) => s.setUpdateInfo)
  const setDialog = useApp((s) => s.setUpdateDialog)
  const busy = u.status === 'checking' || u.status === 'downloading'
  const supported = u.status !== 'unsupported'
  return (
    <>
      <Field label="Updates" description={updateText(u, version, settings.silentUpdates !== false)}>
        <div className="flex gap-2">
          {(u.status === 'available' || u.status === 'ready' || u.status === 'downloading') && (
            <Button size="sm" variant="ghost" onClick={() => setDialog('offer')}>
              What’s new
            </Button>
          )}
          {u.status === 'ready' ? (
            <Button size="sm" onClick={() => void window.worky.updater.install()} disabled={u.waiting}>
              {u.waiting ? 'Waiting…' : 'Restart to update'}
            </Button>
          ) : u.status === 'available' && settings.autoUpdate === false ? (
            <Button size="sm" variant="outline" onClick={() => void window.worky.updater.download()}>
              Download
            </Button>
          ) : supported ? (
            <Button size="sm" variant="outline" disabled={busy} onClick={async () => setInfo(await window.worky.updater.check())}>
              {u.status === 'checking' ? 'Checking…' : u.status === 'downloading' ? `${u.percent ?? 0}%` : 'Check now'}
            </Button>
          ) : (
            <Button size="sm" variant="ghost" onClick={() => window.worky.shell.openExternal('https://github.com/JuzerSaify/worky/releases')}>
              Releases <ExternalLink />
            </Button>
          )}
        </div>
      </Field>
      {supported && (
        <>
          <Field label="Download updates automatically" description="New versions download in the background, only the parts that changed.">
            <Switch checked={settings.autoUpdate !== false} onCheckedChange={(v) => void update({ autoUpdate: v })} aria-label="Download updates automatically" />
          </Field>
          <Field label="Install fixes silently" description="Small fix releases (like 0.6.1) install while you’re away or when you quit, never while Worky is working. Bigger updates always ask first.">
            <Switch checked={settings.silentUpdates !== false} onCheckedChange={(v) => void update({ silentUpdates: v })} aria-label="Install fixes silently" />
          </Field>
          <Field label="Update channel" description={settings.updateChannel === 'beta' ? 'Beta gets new features first. It may be less stable.' : 'Stable releases only.'}>
            <Segmented
              value={settings.updateChannel ?? 'stable'}
              onChange={(v) => void update({ updateChannel: v })}
              options={[
                { value: 'stable', label: 'Stable' },
                { value: 'beta', label: 'Beta' }
              ]}
            />
          </Field>
        </>
      )}
      <Field label="Release notes" description={version ? `What changed in ${version}.` : 'What changed in this version.'}>
        <Button size="sm" variant="ghost" onClick={() => setDialog('whatsnew')}>
          View
        </Button>
      </Field>
    </>
  )
}

function About() {
  const [info, setInfo] = useState<AppInfo | null>(null)
  const update = useApp((s) => s.update)
  const close = useApp((s) => s.closeSettings)
  const clearAll = useThreads((s) => s.clearAll)
  const toast = useApp((s) => s.toast)
  const openReport = useApp((s) => s.openReport)
  useEffect(() => {
    void window.worky.app.info().then(setInfo)
  }, [])
  return (
    <Section title="About Worky" description="A desktop agent on DeepSeek for code and everyday work.">
      <Group>
        <Field label="Version">
          <span className="font-mono text-xs text-muted-foreground">{info ? `${info.version} · Electron ${info.electron} · ${info.platform}-${info.arch}` : '…'}</span>
        </Field>
        <Updates version={info?.version} />
        <Field label="Report a problem" description="Describe what went wrong. You see the whole report before it goes anywhere.">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              close()
              openReport()
            }}
          >
            <Bug /> Report
          </Button>
        </Field>
        <Field label="Source code" description="Open source on GitHub.">
          <Button size="sm" variant="ghost" onClick={() => window.worky.shell.openExternal('https://github.com/JuzerSaify/worky')}>
            GitHub <ExternalLink />
          </Button>
        </Field>
        <Field label="Data folder" description={info?.userData}>
          <Button size="sm" variant="ghost" onClick={() => info && window.worky.shell.openPath(info.userData)}>
            Open
          </Button>
        </Field>
        <Field label="Replay onboarding" description="Walk through the first-launch setup again.">
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              close()
              void update({ onboarded: false })
            }}
          >
            Replay
          </Button>
        </Field>
        <Field label="Delete all chats" description="Removes every conversation from this computer.">
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive hover:text-destructive"
            onClick={() => {
              if (confirm('Delete all chats? This cannot be undone.')) {
                clearAll()
                toast({ title: 'All chats deleted' })
              }
            }}
          >
            Delete all
          </Button>
        </Field>
      </Group>
    </Section>
  )
}

export function SettingsDialog() {
  const open = useApp((s) => s.settingsOpen)
  const section = useApp((s) => s.settingsSection)
  const openSettings = useApp((s) => s.openSettings)
  const close = useApp((s) => s.closeSettings)
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} className="flex h-[min(660px,88vh)] max-w-[min(920px,94vw)] gap-0 overflow-hidden rounded-2xl p-0 sm:max-w-[min(920px,94vw)]">
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <DialogDescription className="sr-only">Configure Worky</DialogDescription>
        <nav className="w-56 shrink-0 border-r bg-sidebar p-2.5">
          <div className="px-2.5 pt-3 pb-4 text-[15px] font-medium tracking-[-0.01em]">Settings</div>
          {SECTIONS.map((s) => (
            <button
              key={s.id}
              onClick={() => openSettings(s.id)}
              className={cn(
                'mb-px flex h-9 w-full items-center gap-2.5 rounded-lg px-2.5 text-[13.5px] transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/40 [&_svg]:size-[17px]',
                section === s.id ? 'bg-sidebar-accent text-foreground' : 'text-muted-foreground hover:bg-sidebar-accent/60 hover:text-foreground'
              )}
            >
              {s.icon}
              {s.label}
            </button>
          ))}
        </nav>
        <div className="scroll-thin min-w-0 flex-1 overflow-y-auto px-10 py-9">
          {section === 'general' && <General />}
          {section === 'preferences' && <Preferences />}
          {section === 'agent' && <AgentSettings />}
          {section === 'usage' && <UsageSettings />}
          {section === 'memory' && <MemorySettings />}
          {section === 'skills' && <SkillsSettings />}
          {section === 'appearance' && <Appearance />}
          {section === 'browser' && <BrowserSettings />}
          {section === 'computer' && <ComputerSettings />}
          {section === 'about' && <About />}
        </div>
      </DialogContent>
    </Dialog>
  )
}

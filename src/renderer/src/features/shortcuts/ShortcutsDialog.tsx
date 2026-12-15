import { useApp } from '@/store/app'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Kbd } from '@/components/ui/kbd'
import { isMac } from '@/lib/utils'

const MOD = isMac ? '⌘' : 'Ctrl'

/** An Electron accelerator ("CommandOrControl+Shift+Space") as keys to show. */
export function acceleratorKeys(accel: string, mac = isMac): string[] {
  return accel
    .split('+')
    .filter(Boolean)
    .map((k) => {
      const key = k.trim()
      if (/^(CommandOrControl|CmdOrCtrl)$/i.test(key)) return mac ? '⌘' : 'Ctrl'
      if (/^(Command|Cmd)$/i.test(key)) return '⌘'
      if (/^(Control|Ctrl)$/i.test(key)) return mac ? '⌃' : 'Ctrl'
      if (/^(Alt|Option)$/i.test(key)) return mac ? '⌥' : 'Alt'
      if (/^Shift$/i.test(key)) return mac ? '⇧' : 'Shift'
      return key.length === 1 ? key.toUpperCase() : key
    })
}

interface Shortcut {
  keys: string[]
  label: string
}

function Row({ keys, label }: Shortcut) {
  return (
    <div className="flex items-center gap-3 py-1.5">
      <span className="min-w-0 flex-1 text-[13.5px]">{label}</span>
      <span className="flex shrink-0 items-center gap-1">
        {keys.map((k, i) => (
          <Kbd key={i} className="min-w-6 justify-center px-1.5 text-[11.5px]">
            {k}
          </Kbd>
        ))}
      </span>
    </div>
  )
}

function Group({ title, items }: { title: string; items: Shortcut[] }) {
  return (
    <section>
      <h3 className="pb-1 text-[12px] font-medium text-muted-foreground">{title}</h3>
      <div className="divide-y divide-border/60">
        {items.map((s) => (
          <Row key={s.label} {...s} />
        ))}
      </div>
    </section>
  )
}

/** Every keyboard shortcut in one place: Ctrl/⌘+/ opens it. */
export function ShortcutsDialog() {
  const open = useApp((s) => s.shortcutsOpen)
  const setOpen = useApp((s) => s.setShortcuts)
  const settings = useApp((s) => s.settings)
  const enterSends = settings?.prefs?.sendKey !== 'mod-enter'
  const quick = settings?.quickAsk?.enabled !== false ? settings?.quickAsk?.hotkey : undefined

  const app: Shortcut[] = [
    { keys: [MOD, 'N'], label: 'New chat' },
    { keys: [MOD, 'K'], label: 'Search chats and commands' },
    { keys: [MOD, 'B'], label: 'Show or hide the sidebar' },
    { keys: [MOD, 'J'], label: 'Show or hide the workspace panel' },
    { keys: [MOD, ','], label: 'Settings' },
    { keys: [MOD, '/'], label: 'Keyboard shortcuts' },
    ...(quick ? [{ keys: acceleratorKeys(quick), label: 'Ask Worky from anywhere' }] : [])
  ]
  const composer: Shortcut[] = [
    { keys: enterSends ? ['Enter'] : [MOD, 'Enter'], label: 'Send' },
    { keys: enterSends ? ['Shift', 'Enter'] : ['Enter'], label: 'New line' },
    { keys: ['@'], label: 'Mention a file in the project' },
    { keys: ['/'], label: 'Commands and skills' },
    { keys: ['Esc'], label: 'Stop Worky while it works' }
  ]
  const lists: Shortcut[] = [
    { keys: ['↑', '↓'], label: 'Move through menus and suggestions' },
    { keys: ['Enter'], label: 'Open or choose' },
    { keys: ['Esc'], label: 'Close a menu or dialog' },
    { keys: ['←', '→'], label: 'Resize the focused sidebar edge' }
  ]

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent className="gap-0 rounded-2xl p-0 sm:max-w-[560px]">
        <div className="px-6 pt-6 pb-2">
          <DialogTitle className="text-[18px] font-medium tracking-[-0.01em]">Keyboard shortcuts</DialogTitle>
          <DialogDescription className="mt-1 text-[13px]">Everything in Worky works from the keyboard. Tab moves between controls.</DialogDescription>
        </div>
        <div className="scroll-thin grid max-h-[70vh] gap-5 overflow-y-auto px-6 pt-3 pb-6">
          <Group title="Anywhere" items={app} />
          <Group title="Writing a message" items={composer} />
          <Group title="Lists and menus" items={lists} />
        </div>
      </DialogContent>
    </Dialog>
  )
}

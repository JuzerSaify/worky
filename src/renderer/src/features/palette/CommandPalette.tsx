import { useMemo } from 'react'
import { FilePen, Keyboard, FolderOpen, FolderTree, Ghost, Globe, MessageSquare, Pin, PinOff, Plus, Robot, Live, Monitor, Moon, PanelLeft, Settings, SlidersHorizontal, SquarePen, Sun, Bug } from '@/components/icons'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { botList, useBots } from '@/store/bots'
import { BotTile } from '@/features/bots/BotTile'
import { CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator, CommandShortcut } from '@/components/ui/command'
import { hotkey } from '@/lib/utils'
import { openBot, startNewTask } from '@/lib/run'

/** ⌘K: search chats and run commands (shadcn Command / cmdk). */
export function CommandPalette() {
  const open = useApp((s) => s.paletteOpen)
  const setOpen = useApp((s) => s.setPalette)
  const threads = useThreads((s) => s.threads)
  const active = useThreads((s) => (s.activeId ? s.threads[s.activeId] : undefined))
  const reviewing = useApp((s) => s.settings?.deepseek?.reviewEdits === true)

  const recent = useMemo(
    () =>
      Object.values(threads)
        .filter((t) => t.messages.length > 0)
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, 40),
    [threads]
  )

  const run = (fn: () => void) => () => {
    setOpen(false)
    fn()
  }
  const app = useApp.getState()
  const bots = botList(useBots((s) => s.bots))

  return (
    <CommandDialog open={open} onOpenChange={setOpen} title="Search" description="Search chats and commands" className="rounded-2xl sm:max-w-xl">
      <CommandInput placeholder="Search chats or type a command…" />
      <CommandList className="max-h-[420px]">
        <CommandEmpty>No results found.</CommandEmpty>
        {recent.length > 0 && (
          <CommandGroup heading="Chats">
            {recent.map((t) => (
              <CommandItem key={t.id} value={`${t.title} ${t.id}`} onSelect={run(() => useThreads.getState().setActive(t.id))}>
                <MessageSquare />
                <span className="truncate">{t.title}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        {bots.length > 0 && (
          <CommandGroup heading="Bots">
            {bots.map((b) => (
              <CommandItem key={b.id} value={`bot ${b.name} ${b.id}`} onSelect={run(() => openBot(b))}>
                <BotTile bot={b} size={18} />
                <span className="truncate">{b.name}</span>
              </CommandItem>
            ))}
          </CommandGroup>
        )}
        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem onSelect={run(startNewTask)}>
            <SquarePen /> New chat <CommandShortcut>{hotkey('N')}</CommandShortcut>
          </CommandItem>
          <CommandItem
            onSelect={run(() => {
              app.setPrivateMode(true)
              startNewTask()
            })}
          >
            <Ghost /> New private chat
          </CommandItem>
          <CommandItem value="start live screen computer use" onSelect={run(() => void window.worky.live.open({ fromApp: true, listen: app.settings?.live?.listen !== false }))}>
            <Live /> Start Live
          </CommandItem>
          <CommandItem onSelect={run(() => app.setView('live'))}>
            <Live /> Live sessions and settings
          </CommandItem>
          <CommandItem onSelect={run(() => app.setView('bots'))}>
            <Robot /> Bots
          </CommandItem>
          <CommandItem onSelect={run(() => app.setBotDialog({}))}>
            <Plus /> New bot
          </CommandItem>
          <CommandItem
            onSelect={run(async () => {
              const dir = await window.worky.dialog.pickFolder()
              if (dir) void app.update({ workspace: dir })
            })}
          >
            <FolderOpen /> Open folder…
          </CommandItem>
          <CommandItem onSelect={run(() => app.setPanel(true, 'files'))}>
            <FolderTree /> Show files
          </CommandItem>
          <CommandItem onSelect={run(() => app.setPanel(true, 'browser'))}>
            <Globe /> Show browser
          </CommandItem>
          <CommandItem onSelect={run(() => app.setSidebar(!app.sidebarOpen))}>
            <PanelLeft /> Toggle sidebar <CommandShortcut>{hotkey('B')}</CommandShortcut>
          </CommandItem>
          {active && active.messages.length > 0 && !active.private && !active.botId && (
            <CommandItem onSelect={run(() => useThreads.getState().pin(active.id, !active.pinned))}>
              {active.pinned ? <PinOff /> : <Pin />} {active.pinned ? 'Unpin this chat' : 'Pin this chat'}
            </CommandItem>
          )}
          <CommandItem
            value="review file changes before they are made diff apply"
            onSelect={run(() => {
              const s = useApp.getState().settings
              if (s) void app.update({ deepseek: { ...s.deepseek, reviewEdits: !reviewing } })
            })}
          >
            <FilePen /> {reviewing ? 'Stop reviewing file changes first' : 'Review file changes first'}
          </CommandItem>
        </CommandGroup>
        <CommandSeparator />
        <CommandGroup heading="Settings">
          <CommandItem onSelect={run(() => app.openSettings())}>
            <Settings /> Settings <CommandShortcut>{hotkey(',')}</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={run(() => app.openSettings('agent'))}>
            <SlidersHorizontal /> Agent & model
          </CommandItem>
          <CommandItem onSelect={run(() => void app.update({ theme: 'light' }))}>
            <Sun /> Light theme
          </CommandItem>
          <CommandItem onSelect={run(() => void app.update({ theme: 'dark' }))}>
            <Moon /> Dark theme
          </CommandItem>
          <CommandItem onSelect={run(() => void app.update({ theme: 'system' }))}>
            <Monitor /> System theme
          </CommandItem>
          <CommandItem onSelect={run(() => app.setShortcuts(true))}>
            <Keyboard /> Keyboard shortcuts <CommandShortcut>{hotkey('/')}</CommandShortcut>
          </CommandItem>
          <CommandItem onSelect={run(() => app.openReport())}>
            <Bug /> Report a problem
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  )
}

import { useEffect, useRef, useState } from 'react'
import { Check, Pencil, Plus, Trash2, X } from '@/components/icons'
import { PROVIDERS } from '@shared/providers'
import type { MemoryItem } from '@shared/memory'
import { useApp } from '@/store/app'
import { followMemory, useMemory } from '@/store/memory'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'
import { Field } from '@/components/form'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn, folderName, shortPath } from '@/lib/utils'

/** "just now", "5 min ago", "3 days ago", "12 Mar". */
export function ago(ts: number, now = Date.now()): string {
  const s = Math.max(0, (now - ts) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86_400) return `${Math.round(s / 3600)} h ago`
  if (s < 7 * 86_400) {
    const d = Math.round(s / 86_400)
    return `${d} day${d === 1 ? '' : 's'} ago`
  }
  return new Date(ts).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })
}

function who(m: MemoryItem): string {
  return m.source === 'user' ? 'You' : m.agent ? PROVIDERS[m.agent].name : 'An agent'
}

function MemoryRow({ m }: { m: MemoryItem }) {
  const [editing, setEditing] = useState(false)
  const [text, setText] = useState(m.text)
  const save = async () => {
    const t = text.trim()
    if (t && t !== m.text) await window.worky.memory.edit(m.id, t)
    setEditing(false)
  }
  if (editing) {
    return (
      <div className="flex items-center gap-2 py-2.5">
        <Input
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') void save()
            if (e.key === 'Escape') (setText(m.text), setEditing(false))
          }}
          className="h-8 flex-1 text-[13.5px]"
          aria-label="Memory"
        />
        <Button size="icon-sm" variant="ghost" onClick={() => void save()} aria-label="Save">
          <Check />
        </Button>
        <Button size="icon-sm" variant="ghost" onClick={() => (setText(m.text), setEditing(false))} aria-label="Cancel">
          <X />
        </Button>
      </div>
    )
  }
  return (
    <div className="group/mem flex items-start gap-3 py-2.5">
      <div className="min-w-0 flex-1">
        <div className="text-[13.5px] leading-relaxed">{m.text}</div>
        <div className="mt-0.5 text-xs text-muted-foreground">
          {who(m)} · {ago(m.updatedAt)}
        </div>
      </div>
      <div className="flex shrink-0 gap-0.5 opacity-0 transition-opacity group-focus-within/mem:opacity-100 group-hover/mem:opacity-100">
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="ghost" className="text-muted-foreground" onClick={() => setEditing(true)} aria-label="Edit memory">
              <Pencil />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Edit</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button size="icon-sm" variant="ghost" className="text-muted-foreground hover:text-destructive" onClick={() => void window.worky.memory.forget(m.id)} aria-label="Forget memory">
              <Trash2 />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Forget</TooltipContent>
        </Tooltip>
      </div>
    </div>
  )
}

/** One memory list (yours, or a project's) with inline add, edit and forget. */
export function MemoryList({ items, project, empty, className }: { items: MemoryItem[]; project?: string; empty: string; className?: string }) {
  const toast = useApp((s) => s.toast)
  const [adding, setAdding] = useState(false)
  const [text, setText] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const add = async () => {
    const t = text.trim()
    if (!t) return setAdding(false)
    const res = await window.worky.memory.add(project ? 'project' : 'global', t, project)
    if (res?.error) return toast({ title: res.error, tone: 'danger' })
    setText('')
    input.current?.focus()
  }
  const sorted = [...items].sort((a, b) => b.updatedAt - a.updatedAt)
  return (
    <div className={cn('rounded-xl border bg-card px-4', className)}>
      {sorted.length === 0 && !adding && <div className="py-4 text-[13px] text-muted-foreground">{empty}</div>}
      <div className="divide-y">
        {sorted.map((m) => (
          <MemoryRow key={m.id} m={m} />
        ))}
      </div>
      <div className={cn(sorted.length > 0 || adding ? 'border-t' : '', 'py-2')}>
        {adding ? (
          <div className="flex items-center gap-2">
            <Input
              ref={input}
              autoFocus
              value={text}
              placeholder={project ? 'A convention or decision for this project' : 'Something every agent should know about you'}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') void add()
                if (e.key === 'Escape') (setText(''), setAdding(false))
              }}
              className="h-8 flex-1 text-[13.5px]"
              aria-label="New memory"
            />
            <Button size="sm" onClick={() => void add()} disabled={!text.trim()}>
              Save
            </Button>
            <Button size="sm" variant="ghost" onClick={() => (setText(''), setAdding(false))}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="ghost" className="-ml-2 text-muted-foreground" onClick={() => setAdding(true)}>
            <Plus /> Add memory
          </Button>
        )}
      </div>
    </div>
  )
}

export function MemorySettings() {
  const settings = useApp((s) => s.settings)!
  const update = useApp((s) => s.update)
  const snap = useMemory((s) => s.snap)
  useEffect(() => followMemory(), [])
  const mem = settings.memory ?? { enabled: true, autoSave: true }
  const set = (patch: Partial<typeof mem>) => void update({ memory: { ...mem, ...patch } })
  const projects = Object.entries(snap?.projects ?? {})
    .filter(([, list]) => list.length)
    .sort((a, b) => Math.max(...b[1].map((m) => m.updatedAt)) - Math.max(...a[1].map((m) => m.updatedAt)))
  const total = (snap?.global.length ?? 0) + projects.reduce((n, [, l]) => n + l.length, 0)

  return (
    <div>
      <h2 className="text-[19px] font-medium tracking-[-0.015em]">Memory</h2>
      <p className="mt-1 text-sm text-muted-foreground">What every agent knows when a chat starts: your preferences, and each project’s conventions.</p>
      <div className="mt-6 space-y-8">
        <div className="divide-y rounded-xl border bg-card px-5">
          <Field label="Use memory" description="Agents start each chat with what’s saved here.">
            <Switch checked={mem.enabled} onCheckedChange={(v) => set({ enabled: v })} aria-label="Use memory" />
          </Field>
          <Field label="Save automatically" description="Agents save lasting preferences and project decisions as they work. Saying “remember…” or “from now on…” always saves.">
            <Switch checked={mem.enabled && mem.autoSave} disabled={!mem.enabled} onCheckedChange={(v) => set({ autoSave: v })} aria-label="Save automatically" />
          </Field>
        </div>

        <section className={cn(!mem.enabled && 'opacity-60')}>
          <div className="mb-2 flex items-baseline justify-between">
            <h3 className="text-sm font-medium">About you</h3>
            <span className="text-xs text-muted-foreground">Every chat, every agent</span>
          </div>
          <MemoryList items={snap?.global ?? []} empty="Nothing saved yet. Tell any agent “remember that I…”, or add a memory here." />
        </section>

        <section className={cn(!mem.enabled && 'opacity-60')}>
          <div className="mb-2 flex items-baseline justify-between">
            <h3 className="text-sm font-medium">Projects</h3>
            <span className="text-xs text-muted-foreground">Only in chats in that folder</span>
          </div>
          {projects.length === 0 ? (
            <div className="rounded-xl border border-dashed px-4 py-4 text-[13px] text-muted-foreground">
              Project memories appear here as agents learn a project’s conventions. You can also add them from a project’s menu in the sidebar.
            </div>
          ) : (
            <div className="space-y-4">
              {projects.map(([path, list]) => (
                <div key={path}>
                  <div className="mb-1.5 flex items-baseline gap-2 text-[13px]">
                    <span className="font-medium">{folderName(path)}</span>
                    <span className="truncate text-xs text-muted-foreground">{shortPath(path, 60)}</span>
                  </div>
                  <MemoryList items={list} project={path} empty="No memories for this project." />
                </div>
              ))}
            </div>
          )}
        </section>

        {total > 0 && (
          <div className="flex items-center justify-between rounded-xl border px-5 py-4">
            <div>
              <div className="text-sm font-medium">Forget everything</div>
              <div className="mt-0.5 text-[13px] text-muted-foreground">
                Removes all {total} memor{total === 1 ? 'y' : 'ies'}, yours and every project’s.
              </div>
            </div>
            <Button
              size="sm"
              variant="outline"
              className="text-destructive hover:text-destructive"
              onClick={() => {
                if (confirm('Forget all memories? This cannot be undone.')) void window.worky.memory.clear('all')
              }}
            >
              Forget all
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

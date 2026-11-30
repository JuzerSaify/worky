import { useEffect, useState } from 'react'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { shortPath } from '@/lib/utils'
import { followMemory, useMemory } from '@/store/memory'
import { MemoryList } from '@/features/memory/MemorySettings'

const NO_MEMORIES: never[] = []
const EXAMPLES = ['Use pnpm, never npm.', 'Write tests with Vitest next to the file they test.', 'Keep replies short; show code, not explanations.']

/** Instructions for one project (folder), added to every run in it. */
export function ProjectDialog() {
  const path = useApp((s) => s.projectDialog)
  const setPath = useApp((s) => s.setProjectDialog)
  const settings = useApp((s) => s.settings)
  const update = useApp((s) => s.update)
  const toast = useApp((s) => s.toast)
  const chats = useThreads((s) => (path ? Object.values(s.threads).filter((t) => t.workspace === path && t.messages.length).length : 0))
  const [text, setText] = useState('')
  const memories = useMemory((s) => (path ? s.snap?.projects[path] : undefined)) ?? NO_MEMORIES
  useEffect(() => followMemory(), [])
  useEffect(() => {
    if (path) setText(settings?.projects?.[path]?.instructions ?? '')
  }, [path, settings])
  if (!settings) return null
  const name = path?.split(/[\\/]/).filter(Boolean).pop() ?? ''

  const save = async () => {
    if (!path) return
    const projects = { ...(settings.projects ?? {}) }
    projects[path] = { ...projects[path], instructions: text.trim() || undefined }
    await update({ projects })
    toast({ title: text.trim() ? `Instructions saved for ${name}` : `Instructions cleared for ${name}`, tone: 'success' })
    setPath(null)
  }

  return (
    <Dialog open={Boolean(path)} onOpenChange={(o) => !o && setPath(null)}>
      <DialogContent onOpenAutoFocus={(e) => e.preventDefault()} className="max-w-[560px] gap-0 rounded-2xl p-0">
        <div className="px-6 pt-6">
          <DialogTitle className="text-[18px] font-medium tracking-[-0.01em]">{name}</DialogTitle>
          <DialogDescription className="mt-1 text-[13px]">
            {path && shortPath(path, 56)} · {chats} chat{chats === 1 ? '' : 's'}
          </DialogDescription>
        </div>
        <div className="px-6 pt-5">
          <label htmlFor="project-instructions" className="text-[13.5px] font-medium">
            Instructions
          </label>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">Every agent gets these in every chat in this project: conventions, tools to use, how you like replies.</p>
          <Textarea
            id="project-instructions"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={EXAMPLES.join('\n')}
            className="mt-2.5 min-h-[120px] resize-y text-[13.5px] leading-relaxed"
            maxLength={8000}
          />
          <div className="mt-1.5 text-right text-[11.5px] text-muted-foreground tabular-nums">{text.length.toLocaleString()} / 8,000</div>
          <div className="mt-2 text-[13.5px] font-medium">Memory</div>
          <p className="mt-0.5 text-[12.5px] text-muted-foreground">What agents learned here. They add to it as they work; edit or forget anything.</p>
          {path && <MemoryList items={memories} project={path} empty="Nothing saved for this project yet." className="mt-2.5 max-h-56 overflow-y-auto scroll-thin" />}
        </div>
        <div className="mt-4 flex items-center justify-end gap-2 border-t bg-muted/30 px-6 py-3">
          <Button variant="ghost" size="sm" onClick={() => setPath(null)}>
            Cancel
          </Button>
          <Button size="sm" onClick={() => void save()}>
            Save
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}

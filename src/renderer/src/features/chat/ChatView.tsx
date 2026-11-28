import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ArrowDown, Bug, Compass, FileText, Globe, Layers, TriangleAlert } from 'lucide-react'
import { useApp, installedProviders } from '@/store/app'
import { activeRunFor, useThreads } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { greeting } from '@/lib/utils'
import { sendPrompt } from '@/lib/run'
import { Composer } from './Composer'
import { AssistantMessage, UserMessage } from './MessageView'

const SUGGESTIONS = [
  { icon: <Layers />, label: 'Explain this codebase', prompt: 'Give me a clear tour of this codebase: architecture, key modules, data flow, and where to start reading.' },
  { icon: <Bug />, label: 'Fix a failing test', prompt: 'Run the test suite, find the most important failing test, fix the root cause and verify it passes.' },
  { icon: <Compass />, label: 'Research a topic', prompt: 'Research a topic for me and write a concise brief with sources. Ask me for the topic first.' },
  { icon: <Globe />, label: 'Do it in the browser', prompt: 'Open the browser and find the three best-rated productivity apps released this year, with a one-line summary of each.' },
  { icon: <FileText />, label: 'Draft a document', prompt: 'Help me write a clear, well-structured document. Ask me what it is for and who will read it.' }
]

function EmptyState() {
  const settings = useApp((s) => s.settings)!
  const providers = useApp((s) => s.providers)
  const openSettings = useApp((s) => s.openSettings)
  const ready = installedProviders(providers, settings).length

  return (
    <div className="scroll-thin flex h-full overflow-y-auto">
      <div className="m-auto w-full max-w-[740px] px-8 pb-[12vh]">
        <h1 className="mb-8 text-center text-[30px] font-semibold tracking-[-0.025em]">{greeting(settings.userName)}</h1>

        {ready === 0 && (
          <div className="mb-4 flex items-center gap-3 rounded-2xl border bg-card px-4 py-3">
            <TriangleAlert className="size-4 shrink-0 text-warning" />
            <div className="flex-1 text-sm">
              <span className="font-medium">No agents connected.</span>{' '}
              <span className="text-muted-foreground">Install Claude Code, Codex, Antigravity or OpenCode to start.</span>
            </div>
            <Button size="sm" variant="outline" onClick={() => openSettings('agents')}>
              Set up
            </Button>
          </div>
        )}

        <Composer autoFocus />

        <div className="mt-5 flex flex-wrap justify-center gap-2">
          {SUGGESTIONS.map((s) => (
            <Button
              key={s.label}
              variant="outline"
              size="sm"
              disabled={ready === 0}
              onClick={() => void sendPrompt(s.prompt)}
              className="h-9 rounded-full bg-transparent px-4 font-normal text-muted-foreground shadow-none hover:text-foreground"
            >
              {s.icon}
              {s.label}
            </Button>
          ))}
        </div>
      </div>
    </div>
  )
}

export function ChatView() {
  const activeId = useThreads((s) => s.activeId)
  const thread = useThreads((s) => (s.activeId ? s.threads[s.activeId] : undefined))
  const scroller = useRef<HTMLDivElement>(null)
  const [pinned, setPinned] = useState(true)
  const running = activeRunFor(thread)

  const last = thread?.messages[thread.messages.length - 1]
  const lastLen = last?.parts.length ?? 0
  const lastText = last?.text.length ?? 0

  useLayoutEffect(() => {
    const el = scroller.current
    if (el && pinned) el.scrollTop = el.scrollHeight
  }, [thread?.messages.length, lastLen, lastText, pinned])

  useEffect(() => setPinned(true), [activeId])

  useEffect(() => {
    if (!running) return
    const onKey = (e: KeyboardEvent) => {
      const { paletteOpen, settingsOpen } = useApp.getState()
      if (e.key === 'Escape' && running.runId && !paletteOpen && !settingsOpen && !document.querySelector('[role="dialog"],[role="menu"]')) {
        void window.worky.agent.cancel(running.runId)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [running])

  if (!thread || thread.messages.length === 0) return <EmptyState />

  return (
    <div className="relative flex h-full min-w-0 flex-col">
      <div
        ref={scroller}
        onScroll={(e) => {
          const el = e.currentTarget
          setPinned(el.scrollHeight - el.scrollTop - el.clientHeight < 80)
        }}
        className="scroll-thin flex-1 overflow-y-auto"
      >
        <div className="mx-auto w-full max-w-[760px] space-y-8 px-8 pt-6 pb-10">
          {thread.messages.map((m, i) =>
            m.role === 'user' ? (
              <UserMessage key={m.id} message={m} />
            ) : (
              <AssistantMessage key={m.id} message={m} threadId={thread.id} isLast={i === thread.messages.length - 1} />
            )
          )}
        </div>
      </div>

      {!pinned && (
        <Button
          variant="outline"
          size="icon"
          onClick={() => {
            setPinned(true)
            scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: 'smooth' })
          }}
          className="absolute bottom-32 left-1/2 size-8 -translate-x-1/2 rounded-full bg-background shadow-md"
          aria-label="Scroll to bottom"
        >
          <ArrowDown />
        </Button>
      )}

      <div className="relative shrink-0 px-8 pb-6">
        <div className="pointer-events-none absolute inset-x-0 -top-8 h-8 bg-gradient-to-t from-background to-transparent" />
        <div className="mx-auto w-full max-w-[760px]">
          <Composer runningId={running?.runId} />
        </div>
      </div>
    </div>
  )
}

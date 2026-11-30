import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AppWindow, ArrowDown, BookOpen, FlaskConical, GitCompare, Globe, Search, TriangleAlert, Workflow } from 'lucide-react'
import { useApp, installedProviders } from '@/store/app'
import { activeRunFor, useThreads } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { greeting } from '@/lib/utils'
import { sendPrompt } from '@/lib/run'
import { Composer } from './Composer'
import { AssistantMessage, UserMessage } from './MessageView'

type Suggestion = { label: string; icon: ReactNode; prompt: string }

/** With a project open, suggestions are about the code; without one, about everyday work. */
const PROJECT_SUGGESTIONS: Suggestion[] = [
  { label: 'Explain the code', icon: <BookOpen />, prompt: 'Give me a clear tour of this codebase: architecture, key modules, data flow, and where to start reading.' },
  { label: 'Fix failing tests', icon: <FlaskConical />, prompt: 'Run the test suite, find the most important failing test, fix the root cause and verify it passes.' },
  { label: 'Review my changes', icon: <GitCompare />, prompt: 'Review my uncommitted changes like a senior engineer: bugs, risky edge cases and simpler alternatives, most important first.' },
  { label: 'Map the architecture', icon: <Workflow />, prompt: 'Read this project and publish a Mermaid diagram artifact of its architecture: main modules and how data flows between them.' }
]
const GENERAL_SUGGESTIONS: Suggestion[] = [
  { label: 'Prototype an app', icon: <AppWindow />, prompt: 'Build an interactive React prototype of a habit tracker as an artifact: polished, responsive, with realistic sample data.' },
  { label: 'Research a topic', icon: <Search />, prompt: 'Research a topic for me and write a concise brief with sources as a document artifact. Ask me for the topic first.' },
  { label: 'Make a diagram', icon: <Workflow />, prompt: 'Make a clear diagram artifact for me. Ask me what it should show first.' },
  { label: 'Browse the web for me', icon: <Globe />, prompt: 'Use the browser to find the three best-rated productivity apps released this year, with a one-line summary of each.' }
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
          {(settings.workspace ? PROJECT_SUGGESTIONS : GENERAL_SUGGESTIONS).map((s) => (
            <Button
              key={s.label}
              variant="outline"
              size="sm"
              disabled={ready === 0}
              onClick={() => void sendPrompt(s.prompt)}
              className="h-8 gap-1.5 rounded-full bg-transparent px-3.5 text-[13px] font-normal text-muted-foreground shadow-none hover:text-foreground [&_svg]:size-3.5 [&_svg]:opacity-70"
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

  const content = useRef<HTMLDivElement>(null)
  const pinnedRef = useRef(pinned)
  pinnedRef.current = pinned

  useLayoutEffect(() => {
    const el = scroller.current
    if (el && pinned) el.scrollTop = el.scrollHeight
  }, [thread?.messages.length, lastLen, lastText, pinned])

  // Anything that grows the conversation (a changes bar, a highlighted code block, an expanding
  // step list) keeps it pinned to the newest content while the reader is at the bottom.
  useEffect(() => {
    const el = scroller.current
    const inner = content.current
    if (!el || !inner) return
    const ro = new ResizeObserver(() => {
      if (pinnedRef.current) el.scrollTop = el.scrollHeight
    })
    ro.observe(inner)
    return () => ro.disconnect()
  }, [activeId, thread?.messages.length === 0])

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
        <div ref={content} className="mx-auto w-full max-w-[760px] space-y-8 px-8 pt-6 pb-10">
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

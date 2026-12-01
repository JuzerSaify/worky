import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { AppWindow, ArrowDown, BookOpen, FlaskConical, GitCompare, Globe, Search, TriangleAlert, Workflow } from '@/components/icons'
import { PROVIDERS } from '@shared/providers'
import { ProviderIcon } from '@/components/brand'
import { useApp, installedProviders } from '@/store/app'
import { activeRunFor, useThreads } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { cn, folderName } from '@/lib/utils'
import { sendPrompt } from '@/lib/run'
import { Composer } from './Composer'
import { AssistantMessage, UserMessage } from './MessageView'

type Suggestion = { label: string; description: string; icon: ReactNode; prompt: string }

/** With a project open, suggestions are about the code; without one, about everyday work. */
const PROJECT_SUGGESTIONS: Suggestion[] = [
  { label: 'Explain the code', description: 'A tour of the architecture, key modules and where to start.', icon: <BookOpen />, prompt: 'Give me a clear tour of this codebase: architecture, key modules, data flow, and where to start reading.' },
  { label: 'Fix failing tests', description: 'Run the suite, find the root cause and verify the fix.', icon: <FlaskConical />, prompt: 'Run the test suite, find the most important failing test, fix the root cause and verify it passes.' },
  { label: 'Review my changes', description: 'Bugs, risky edge cases and simpler options, most important first.', icon: <GitCompare />, prompt: 'Review my uncommitted changes like a senior engineer: bugs, risky edge cases and simpler alternatives, most important first.' },
  { label: 'Map the architecture', description: 'A diagram of the main modules and how data flows between them.', icon: <Workflow />, prompt: 'Read this project and publish a Mermaid diagram artifact of its architecture: main modules and how data flows between them.' }
]
const GENERAL_SUGGESTIONS: Suggestion[] = [
  { label: 'Prototype an app', description: 'An interactive React prototype you can click through.', icon: <AppWindow />, prompt: 'Build an interactive React prototype of a habit tracker as an artifact: polished, responsive, with realistic sample data.' },
  { label: 'Research a topic', description: 'A short brief with sources, written as a document.', icon: <Search />, prompt: 'Research a topic for me and write a concise brief with sources as a document artifact. Ask me for the topic first.' },
  { label: 'Make a diagram', description: 'A flowchart or system diagram from a description.', icon: <Workflow />, prompt: 'Make a clear diagram artifact for me. Ask me what it should show first.' },
  { label: 'Browse the web for me', description: 'The agent searches and reads pages in its own browser.', icon: <Globe />, prompt: 'Use the browser to find the three best-rated productivity apps released this year, with a one-line summary of each.' }
]

/** The home screen, in the shape the leading AI apps share: one question, one input, a few ways in. */
function EmptyState() {
  const settings = useApp((s) => s.settings)!
  const providers = useApp((s) => s.providers)
  const openSettings = useApp((s) => s.openSettings)
  const ready = installedProviders(providers, settings)
  const suggestions = settings.workspace ? PROJECT_SUGGESTIONS : GENERAL_SUGGESTIONS
  const first = settings.userName?.trim().split(/\s+/)[0]

  return (
    <div className="scroll-thin flex h-full overflow-y-auto">
      <div className="m-auto w-full max-w-[700px] px-8 pb-[14vh]">
        <h1 className="text-center text-[28px] leading-tight font-medium tracking-[-0.02em]">{first ? `What should we work on, ${first}?` : 'What should we work on?'}</h1>

        <div className="mt-7">
          <Composer autoFocus />
        </div>

        <div className="mt-3 flex items-center justify-center gap-2 text-[12.5px] text-muted-foreground">
          {ready.length > 0 ? (
            <>
              <span className="flex -space-x-1">
                {ready.map((id) => (
                  <span key={id} className="flex size-[18px] items-center justify-center rounded-full bg-card ring-2 ring-background">
                    <ProviderIcon id={id} size={12} />
                  </span>
                ))}
              </span>
              <span>
                {ready.length === 1 ? `${PROVIDERS[ready[0]].name} is ready` : `${ready.length} agents ready`}
                {settings.workspace ? ` in ${folderName(settings.workspace)}` : ''}
              </span>
            </>
          ) : (
            <button className="inline-flex items-center gap-1.5 font-medium text-warning hover:underline" onClick={() => openSettings('agents')}>
              <TriangleAlert className="size-3.5" /> No agents connected. Set one up
            </button>
          )}
        </div>

        <div className="mx-auto mt-8 max-w-[560px] space-y-px">
          {suggestions.map((s) => (
            <button
              key={s.label}
              disabled={ready.length === 0}
              onClick={() => void sendPrompt(s.prompt)}
              className="group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-accent disabled:cursor-not-allowed disabled:opacity-50"
            >
              <span className="flex size-4 shrink-0 items-center justify-center text-muted-foreground transition-colors group-hover:text-foreground [&_svg]:size-4">{s.icon}</span>
              <span className="text-[14px]">{s.label}</span>
              <span className="min-w-0 flex-1 truncate text-[13px] text-muted-foreground">{s.description}</span>
            </button>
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
  const wide = useApp((s) => s.settings?.prefs?.chatWidth === 'wide')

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
        <div ref={content} className={cn('mx-auto w-full space-y-8 px-8 pt-6 pb-10', wide ? 'max-w-[980px]' : 'max-w-[760px]')}>
          {thread.messages.map((m, i) =>
            m.role === 'user' ? (
              <UserMessage key={m.id} message={m} threadId={thread.id} canEdit={!running} />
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
        <div className={cn('mx-auto w-full', wide ? 'max-w-[980px]' : 'max-w-[760px]')}>
          <Composer runningId={running?.runId} />
        </div>
      </div>
    </div>
  )
}

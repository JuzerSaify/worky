import { useApp } from '@/store/app'
import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, ExternalLink, Globe, Lock, MousePointer2, RotateCw, X, Compass } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { AgentCursor } from './AgentCursor'

type WebviewEl = HTMLElement & {
  getWebContentsId(): number
  loadURL(url: string): Promise<void>
  goBack(): void
  goForward(): void
  reload(): void
  stop(): void
  canGoBack(): boolean
  canGoForward(): boolean
  getURL(): string
  getTitle(): string
}

function normalize(input: string): string {
  const v = input.trim()
  if (!v) return 'about:blank'
  if (/^(https?|file|about):/i.test(v)) return v
  if (/^localhost(:\d+)?/i.test(v) || /^\d{1,3}(\.\d{1,3}){3}/.test(v)) return 'http://' + v
  if (/^[\w-]+(\.[\w-]+)+(:\d+)?(\/\S*)?$/.test(v)) return 'https://' + v
  return 'https://duckduckgo.com/?q=' + encodeURIComponent(v)
}

const QUICK = [
  { label: 'DuckDuckGo', url: 'https://duckduckgo.com' },
  { label: 'GitHub', url: 'https://github.com' },
  { label: 'localhost:3000', url: 'http://localhost:3000' },
  { label: 'localhost:5173', url: 'http://localhost:5173' }
]

export function AgentBrowser() {
  const ref = useRef<WebviewEl | null>(null)
  const area = useRef<HTMLDivElement>(null)
  const [url, setUrl] = useState('about:blank')
  const [draft, setDraft] = useState('')
  const [loading, setLoading] = useState(false)
  const [nav, setNav] = useState({ back: false, forward: false })
  const [agent, setAgent] = useState<string | null>(null)
  const [size, setSize] = useState({ w: 400, h: 600 })
  const browseTo = useApp((s) => s.browseTo)
  useEffect(() => {
    if (!browseTo) return
    // The webview may still be attaching on first open: retry briefly.
    let tries = 0
    const t = setInterval(() => {
      tries++
      const el = ref.current
      if (el) {
        try {
          void el.loadURL(browseTo.url).catch(() => {})
          clearInterval(t)
          return
        } catch {
          /* not ready */
        }
      }
      if (tries > 20) clearInterval(t)
    }, 100)
    return () => clearInterval(t)
  }, [browseTo])

  useEffect(() => {
    const el = ref.current
    if (!el) return
    const sync = () => {
      try {
        const u = el.getURL()
        setUrl(u)
        // The tab shows the page's title, like a browser tab.
        useApp.setState({ browserPage: { url: u, title: el.getTitle() } })
        setDraft(u === 'about:blank' ? '' : u)
        setNav({ back: el.canGoBack(), forward: el.canGoForward() })
      } catch {
        /* not ready yet */
      }
    }
    const onReady = () => {
      void window.worky.browser.attach(el.getWebContentsId())
      sync()
    }
    const onStart = () => setLoading(true)
    const onStop = () => {
      setLoading(false)
      sync()
    }
    el.addEventListener('dom-ready', onReady)
    el.addEventListener('did-start-loading', onStart)
    el.addEventListener('did-stop-loading', onStop)
    el.addEventListener('did-navigate', sync)
    el.addEventListener('did-navigate-in-page', sync)
    el.addEventListener('page-title-updated', sync)
    return () => {
      el.removeEventListener('page-title-updated', sync)
      el.removeEventListener('dom-ready', onReady)
      el.removeEventListener('did-start-loading', onStart)
      el.removeEventListener('did-stop-loading', onStop)
      el.removeEventListener('did-navigate', sync)
      el.removeEventListener('did-navigate-in-page', sync)
    }
  }, [])

  useEffect(() => window.worky.browser.onActivity(setAgent), [])

  useEffect(() => {
    const el = area.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const go = (target: string) => {
    const u = normalize(target)
    setDraft(u)
    void ref.current?.loadURL(u).catch(() => {})
  }

  const blank = url === 'about:blank' || url === ''
  const secure = url.startsWith('https:')

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center gap-0.5 border-b px-2">
        <Button variant="ghost" size="icon-sm" disabled={!nav.back} onClick={() => ref.current?.goBack()} title="Back" aria-label="Back">
          <ArrowLeft className="size-4" />
        </Button>
        <Button variant="ghost" size="icon-sm" disabled={!nav.forward} onClick={() => ref.current?.goForward()} title="Forward" aria-label="Forward">
          <ArrowRight className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={blank}
          onClick={() => (loading ? ref.current?.stop() : ref.current?.reload())}
          title={loading ? 'Stop' : 'Reload'}
          aria-label="Reload"
        >
          {loading ? <X className="size-4" /> : <RotateCw className="size-3.5" />}
        </Button>
        <form
          className="relative mx-1 flex-1"
          onSubmit={(e) => {
            e.preventDefault()
            go(draft)
          }}
        >
          <span className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground">
            {secure ? <Lock className="size-3" /> : <Globe className="size-3" />}
          </span>
          <input
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onFocus={(e) => e.target.select()}
            placeholder="Search or enter address"
            spellCheck={false}
            className="h-8 w-full rounded-full border border-transparent bg-muted pr-3 pl-8 text-[13px] outline-none transition-colors placeholder:text-muted-foreground focus:border-ring focus:bg-background"
          />
        </form>
        <Button
          variant="ghost"
          size="icon-sm"
          disabled={blank}
          onClick={() => window.worky.shell.openExternal(url)}
          title="Open in your browser"
          aria-label="Open externally"
        >
          <ExternalLink className="size-3.5" />
        </Button>
      </div>

      {agent && (
        <div className="flex h-8 shrink-0 animate-in fade-in items-center gap-2 border-b border-brand/20 bg-brand/[0.07] px-3 text-xs font-medium text-brand">
          <MousePointer2 className="size-3.5" />
          {agent} is using the browser
          <span className="ml-auto flex items-center gap-1.5 text-[11px] font-normal text-brand/80">
            <span className="size-1.5 animate-pulse rounded-full bg-brand" /> Live
          </span>
        </div>
      )}

      <div ref={area} className={cn('relative flex-1 overflow-hidden bg-white', agent && 'agent-glow')}>
        {loading && <div className="loading-bar" />}
        <webview
          ref={ref as any}
          src="about:blank"
          partition="persist:worky-agent"
          className="absolute inset-0 h-full w-full"
          {...({ allowpopups: 'true' } as any)}
        />
        <AgentCursor width={size.w} height={size.h} />
        {blank && (
          <div className="absolute inset-0 z-10 flex flex-col items-center justify-center bg-background px-10 text-center">
            <span className="flex size-12 items-center justify-center rounded-2xl bg-muted">
              <Compass className="size-5 text-muted-foreground" />
            </span>
            <div className="mt-4 text-sm font-medium">Agent browser</div>
            <p className="mt-1 max-w-[280px] text-[13px] leading-relaxed text-muted-foreground">
              Worky’s own browser. When a task needs the web, you’ll watch the agent’s cursor navigate, click and type here. Sign-ins you make here are remembered.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-1.5">
              {QUICK.map((q) => (
                <button
                  key={q.url}
                  onClick={() => go(q.url)}
                  className="rounded-full border px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                >
                  {q.label}
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

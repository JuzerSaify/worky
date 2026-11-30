import { useEffect, useMemo, useState } from 'react'
import { Check, ChevronDown, ChevronLeft, ChevronRight, Copy, Download, Ellipsis, FolderOpen, Hammer, Maximize2, Minimize2, RotateCw, Trash2, TriangleAlert, X } from '@/components/icons'
import { ARTIFACT_EXT, ARTIFACT_SOURCE_LANG } from '@shared/artifacts'
import type { ArtifactType } from '@shared/types'
import { useApp } from '@/store/app'
import { useThreads, type Artifact } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { sendPrompt } from '@/lib/run'
import { slug } from '@/lib/artifacts'
import { cn, copyText } from '@/lib/utils'
import { ARTIFACT_META, ArtifactIcon } from './meta'
import { CodeView, CsvView, FrameView, MarkdownView, SvgView } from './viewers'

const FRAME_TYPES: ArtifactType[] = ['html', 'react', 'mermaid']

function ago(t: number): string {
  const s = Math.round((Date.now() - t) / 1000)
  if (s < 45) return 'just now'
  if (s < 3600) return `${Math.round(s / 60)} min ago`
  if (s < 86400) return `${Math.round(s / 3600)} h ago`
  return new Date(t).toLocaleDateString()
}

function IconButton({ label, onClick, children, disabled }: { label: string; onClick: () => void; children: React.ReactNode; disabled?: boolean }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="size-7 text-muted-foreground" onClick={onClick} disabled={disabled} aria-label={label}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  )
}

function Empty() {
  return (
    <div className="flex h-full flex-col items-center justify-center px-10 text-center">
      <div className="grid grid-cols-4 gap-2">
        {(['html', 'react', 'mermaid', 'markdown', 'csv', 'svg', 'code'] as ArtifactType[]).map((t, i) => (
          <ArtifactIcon key={t} type={t} className={cn('size-9 rounded-xl [&_svg]:size-[18px]', i === 6 && 'col-start-2')} />
        ))}
      </div>
      <div className="mt-6 text-sm font-medium">Artifacts show up here</div>
      <p className="mt-1.5 max-w-[300px] text-[13px] leading-relaxed text-muted-foreground">
        Ask for a web page, an interactive app, a diagram, a document or a table and the agent renders it live here, with every version kept.
      </p>
    </div>
  )
}

export function ArtifactsTab() {
  const thread = useThreads((s) => (s.activeId ? s.threads[s.activeId] : undefined))
  const putArtifact = useThreads((s) => s.putArtifact)
  const removeArtifact = useThreads((s) => s.removeArtifact)
  const running = useThreads((s) => Object.keys(s.runs).length)
  const sel = useApp((s) => s.artifactSel)
  const showArtifact = useApp((s) => s.showArtifact)
  const toast = useApp((s) => s.toast)
  const panelWidth = useApp((s) => s.panelWidth)
  const setPanelWidth = useApp((s) => s.setPanelWidth)
  const [restoreWidth, setRestoreWidth] = useState<number | null>(null)
  const maxWidth = Math.round(Math.max(440, window.innerWidth * 0.62))
  const maximized = restoreWidth != null && panelWidth >= maxWidth - 4

  const list = useMemo(() => Object.values(thread?.artifacts ?? {}).sort((a, b) => b.updatedAt - a.updatedAt), [thread?.artifacts])
  const current: Artifact | undefined = (sel && thread && sel.threadId === thread.id && thread.artifacts?.[sel.id]) || list[0]
  const count = current?.versions.length ?? 0

  const [index, setIndex] = useState(0)
  const [view, setView] = useState<'preview' | 'code'>('preview')
  const [reloadKey, setReloadKey] = useState(0)
  const [error, setError] = useState<string | null>(null)

  // Follow the latest version when a new one arrives, or the one the user picked from the chat.
  useEffect(() => {
    if (!current) return
    const wanted = sel && sel.id === current.id && sel.version ? sel.version - 1 : current.versions.length - 1
    setIndex(Math.min(Math.max(wanted, 0), current.versions.length - 1))
  }, [current?.id, count, sel?.nonce])
  // Each artifact opens on its preview (code-only types on their source).
  useEffect(() => {
    if (current) setView(ARTIFACT_META[current.type].preview ? 'preview' : 'code')
  }, [current?.id])
  useEffect(() => setError(null), [current?.id, index])

  // A file-backed artifact refreshes when the agent finishes a run that changed the file.
  useEffect(() => {
    if (!thread || !current?.path || running > 0) return
    let alive = true
    void window.worky.fs.read(current.path).then((r) => {
      const latest = current.versions[current.versions.length - 1]?.content
      if (alive && r.text != null && !r.binary && r.text !== latest) putArtifact(thread.id, { id: current.id, title: current.title, type: current.type, content: r.text, path: current.path, language: current.language })
    })
    return () => {
      alive = false
    }
  }, [current?.id, current?.path, running])

  if (!thread || !current) return <Empty />

  const version = current.versions[Math.min(index, count - 1)]
  const meta = ARTIFACT_META[current.type]
  const canPreview = meta.preview
  const sourceLang = current.type === 'code' ? current.language : ARTIFACT_SOURCE_LANG[current.type]
  const latest = index === count - 1

  const copy = async () => {
    if (await copyText(version.content)) toast({ title: 'Copied to clipboard', tone: 'success' })
  }
  const download = async () => {
    const ext = current.type === 'code' ? current.language || 'txt' : ARTIFACT_EXT[current.type]
    const saved = await window.worky.artifact.save(`${slug(current.title)}.${ext}`, version.content)
    if (saved) toast({ title: 'Saved', description: saved, tone: 'success' })
  }
  const fix = () => {
    if (!error) return
    void sendPrompt(`The "${current.title}" artifact (id "${current.id}") shows this error:\n\n\`\`\`\n${error.slice(0, 1500)}\n\`\`\`\n\nPlease fix it and publish a new version.`)
    setError(null)
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-12 shrink-0 items-center gap-1.5 border-b pr-2 pl-3">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg py-1 pr-2 pl-1 text-left transition-colors hover:bg-accent data-[state=open]:bg-accent">
              <ArtifactIcon type={current.type} />
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[13px] font-medium" title={current.title}>
                  {current.title}
                </span>
                <span className="block truncate text-[11px] text-muted-foreground">
                  {meta.label} · {ago(version.createdAt)}
                </span>
              </span>
              <ChevronDown className="ml-auto size-3.5 shrink-0 text-muted-foreground" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-72 rounded-xl">
            <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Artifacts in this chat</DropdownMenuLabel>
            {list.map((a) => (
              <DropdownMenuItem key={a.id} onSelect={() => showArtifact(thread.id, a.id)} className="gap-2.5 py-1.5">
                <ArtifactIcon type={a.type} className="size-6 rounded-md [&_svg]:size-3.5" />
                <span className="min-w-0 flex-1 truncate">{a.title}</span>
                <span className="text-xs text-muted-foreground">{a.versions.length > 1 ? `v${a.versions.length}` : ARTIFACT_META[a.type].label}</span>
                {a.id === current.id && <Check className="size-3.5" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        {count > 1 && (
          <div className="flex shrink-0 items-center text-xs text-muted-foreground">
            <IconButton label="Previous version" onClick={() => setIndex(index - 1)} disabled={index === 0}>
              <ChevronLeft />
            </IconButton>
            <span className="min-w-[30px] text-center tabular-nums">v{index + 1}</span>
            <IconButton label="Next version" onClick={() => setIndex(index + 1)} disabled={latest}>
              <ChevronRight />
            </IconButton>
          </div>
        )}

        {canPreview && (
          <div role="radiogroup" className="ml-1 inline-flex h-7 shrink-0 items-center rounded-lg bg-muted p-[2px]">
            {(['preview', 'code'] as const).map((v) => (
              <button
                key={v}
                role="radio"
                aria-checked={view === v}
                onClick={() => setView(v)}
                className={cn(
                  'h-full rounded-md px-2.5 text-xs font-medium capitalize transition-all',
                  view === v ? 'bg-background text-foreground shadow-xs dark:bg-accent' : 'text-muted-foreground hover:text-foreground'
                )}
              >
                {v}
              </button>
            ))}
          </div>
        )}

        <IconButton
          label={maximized ? 'Restore size' : 'Expand'}
          onClick={() => {
            if (maximized) {
              setPanelWidth(restoreWidth!)
              setRestoreWidth(null)
            } else {
              setRestoreWidth(panelWidth)
              setPanelWidth(maxWidth)
            }
          }}
        >
          {maximized ? <Minimize2 /> : <Maximize2 />}
        </IconButton>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="size-7 text-muted-foreground" aria-label="More">
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-52 rounded-xl">
            <DropdownMenuItem onSelect={() => void copy()}>
              <Copy /> Copy source
            </DropdownMenuItem>
            <DropdownMenuItem onSelect={() => void download()}>
              <Download /> Download
            </DropdownMenuItem>
            {FRAME_TYPES.includes(current.type) && (
              <DropdownMenuItem onSelect={() => setReloadKey((k) => k + 1)}>
                <RotateCw /> Reload
              </DropdownMenuItem>
            )}
            {current.path && (
              <DropdownMenuItem onSelect={() => window.worky.shell.showItem(current.path!)}>
                <FolderOpen /> Show file
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => removeArtifact(thread.id, current.id)}>
              <Trash2 /> Remove from chat
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {!latest && (
        <div className="flex h-9 shrink-0 items-center gap-2 border-b bg-muted/40 px-4 text-xs text-muted-foreground">
          Viewing version {index + 1} of {count}
          <button className="font-medium text-foreground hover:underline" onClick={() => setIndex(count - 1)}>
            Go to latest
          </button>
        </div>
      )}

      <div className="relative min-h-0 flex-1">
        {view === 'code' || !canPreview ? (
          <CodeView content={version.content} language={sourceLang} />
        ) : FRAME_TYPES.includes(current.type) ? (
          <FrameView type={current.type} content={version.content} reloadKey={reloadKey} onError={setError} />
        ) : current.type === 'markdown' ? (
          <MarkdownView content={version.content} />
        ) : current.type === 'svg' ? (
          <SvgView content={version.content} />
        ) : (
          <CsvView content={version.content} />
        )}

        {error && view === 'preview' && (
          <div className="animate-in fade-in slide-in-from-bottom-2 absolute inset-x-3 bottom-3 flex items-start gap-3 rounded-xl border border-destructive/25 bg-background/95 p-3 shadow-lg backdrop-blur">
            <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
            <div className="min-w-0 flex-1">
              <div className="text-[13px] font-medium">This artifact hit an error</div>
              <div className="mt-0.5 line-clamp-2 font-mono text-[11.5px] text-muted-foreground">{error}</div>
            </div>
            <Button size="sm" className="h-7" onClick={fix} disabled={running > 0}>
              <Hammer /> Fix
            </Button>
            <Button variant="ghost" size="icon-sm" className="size-7 text-muted-foreground" onClick={() => setError(null)} aria-label="Dismiss">
              <X />
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}

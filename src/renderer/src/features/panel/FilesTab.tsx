import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  File,
  FileBraces,
  FileCode,
  FileImage,
  FilePenLine,
  FileText,
  Folder,
  FolderOpen,
  PanelRight,
  RotateCw,
  Undo2
} from '@/components/icons'
import type { ChangedFile } from '@shared/types'
import { useApp } from '@/store/app'
import { useThreads, type Thread } from '@/store/threads'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { Spinner } from '@/components/form'
import { cn, copyText, folderName } from '@/lib/utils'
import { DiffView } from './DiffView'
import { artifactTypeForName } from '@shared/artifacts'
import { openAsArtifact } from '@/lib/artifacts'
import { langForFile } from '@/lib/highlight'
import { CodeView } from '../artifacts/viewers'
import { Markdown } from '@/components/markdown'
import { documentMarkdown } from '@shared/documents'
import { LineCounts, STATUS_LETTER, STATUS_TONE } from '../chat/ChangesBar'

type Entry = { name: string; path: string; dir: boolean }

const CODE = /\.(tsx?|jsx?|mjs|cjs|py|go|rs|java|kt|swift|cs|cpp|cc|c|h|hpp|rb|php|vue|svelte|css|scss|less|html|sql|sh|ps1|bat|lua|dart|zig)$/i
const DATA = /\.(json|jsonc|ya?ml|toml|xml|ini|env|lock)$/i
const DOC = /\.(md|mdx|txt|rst|csv|log|pdf|docx?)$/i
const IMG = /\.(png|jpe?g|gif|webp|svg|ico|bmp|avif)$/i

function iconFor(name: string) {
  if (CODE.test(name)) return <FileCode className="text-sky-500" />
  if (DATA.test(name)) return <FileBraces className="text-amber-500" />
  if (DOC.test(name)) return <FileText className="text-muted-foreground" />
  if (IMG.test(name)) return <FileImage className="text-emerald-500" />
  return <File className="text-muted-foreground" />
}

const sep = (p: string) => (p.includes('\\') ? '\\' : '/')
const isAbs = (p: string) => p.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(p) || p.startsWith('\\\\')

function relative(path: string, root: string): string {
  return path.startsWith(root) ? path.slice(root.length).replace(/^[\\/]/, '') : path
}

interface Changed {
  /** Absolute path (for previews). */
  abs: string
  /** Checkpointed change: the run and file to diff. Absent when only tool titles are known. */
  runId?: string
  file?: ChangedFile
  undone?: boolean
}

/**
 * Files the agent created or edited in this chat, newest first. Runs with a checkpoint list
 * exactly what changed on disk; older runs fall back to the agent's edit tool calls.
 */
function changedFiles(thread: Thread | undefined, root: string | null): Changed[] {
  if (!thread) return []
  const out: Changed[] = []
  const seen = new Set<string>()
  const add = (c: Changed) => {
    if (seen.has(c.abs)) return
    seen.add(c.abs)
    out.push(c)
  }
  const absOf = (f: string) => (isAbs(f) || !root ? f : root + sep(root) + f.replace(/\//g, sep(root)))
  for (const m of [...thread.messages].reverse()) {
    if (m.changes && m.runId) {
      for (const f of m.changes) add({ abs: absOf(f.path), runId: m.runId, file: f, undone: m.undone?.includes(f.path) })
      continue
    }
    for (const p of [...m.parts].reverse()) {
      if (p.kind !== 'tool' || !/edit|write/i.test(p.tool.name) || !p.tool.title || p.tool.status === 'error') continue
      for (const raw of p.tool.title.split(/,\s*/)) {
        const f = raw.trim()
        if (f) add({ abs: absOf(f) })
      }
    }
  }
  return out.slice(0, 40)
}

function Row({ depth, active, onClick, children }: { depth: number; active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      onClick={onClick}
      style={{ paddingLeft: 10 + depth * 14 }}
      className={cn(
        'flex h-7 w-full items-center gap-1.5 rounded-md pr-2 text-left text-[13px] transition-colors [&_svg]:size-4 [&_svg]:shrink-0',
        active ? 'bg-accent text-foreground' : 'text-foreground/85 hover:bg-accent/60'
      )}
    >
      {children}
    </button>
  )
}

function Dir({ path, depth, version, selected, onOpen }: { path: string; depth: number; version: number; selected: string | null; onOpen: (p: string) => void }) {
  const [entries, setEntries] = useState<Entry[] | null>(null)
  useEffect(() => {
    let alive = true
    void window.worky.fs.list(path).then((e) => alive && setEntries(e))
    return () => {
      alive = false
    }
  }, [path, version])

  if (!entries) return <div style={{ paddingLeft: 12 + depth * 14 }} className="py-1"><Spinner className="size-3.5" /></div>
  if (entries.length === 0 && depth === 0) return <p className="px-3 py-6 text-center text-[13px] text-muted-foreground">This folder is empty.</p>
  return (
    <>
      {entries.map((e) =>
        e.dir ? (
          <DirNode key={e.path} entry={e} depth={depth} version={version} selected={selected} onOpen={onOpen} />
        ) : (
          <Row key={e.path} depth={depth} active={selected === e.path} onClick={() => onOpen(e.path)}>
            <span className="w-3.5 shrink-0" />
            {iconFor(e.name)}
            <span className="truncate">{e.name}</span>
          </Row>
        )
      )}
    </>
  )
}

function DirNode({ entry, depth, version, selected, onOpen }: { entry: Entry; depth: number; version: number; selected: string | null; onOpen: (p: string) => void }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Row depth={depth} onClick={() => setOpen(!open)}>
        <ChevronRight className={cn('!size-3.5 text-muted-foreground transition-transform', open && 'rotate-90')} />
        {open ? <FolderOpen className="text-muted-foreground" /> : <Folder className="text-muted-foreground" />}
        <span className="truncate">{entry.name}</span>
      </Row>
      {open && <Dir path={entry.path} depth={depth + 1} version={version} selected={selected} onOpen={onOpen} />}
    </>
  )
}

/** Word, Excel and PDF files preview as their text, read by Worky (the same text the agent sees). */
const DOCUMENT = /\.(docx|xlsx|pdf)$/i


function Preview({ path, root, version, onBack }: { path: string; root: string; version: number; onBack: () => void }) {
  const [data, setData] = useState<Awaited<ReturnType<typeof window.worky.fs.read>> | null>(null)
  const [doc, setDoc] = useState<{ text: string; truncated?: boolean; error?: string } | null>(null)
  const [copied, setCopied] = useState(false)
  const isDoc = DOCUMENT.test(path)
  useEffect(() => {
    setData(null)
    setDoc(null)
    if (isDoc) void window.worky.fs.readDocument(path).then(setDoc)
    else void window.worky.fs.read(path).then(setData)
  }, [path, version, isDoc])
  const name = path.split(/[\\/]/).pop()
  const artifactType = artifactTypeForName(path)

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center gap-1 border-b px-2">
        <Button variant="ghost" size="icon-sm" onClick={onBack} aria-label="Back to files">
          <ArrowLeft />
        </Button>
        <span className="flex size-4 items-center [&_svg]:size-4">{iconFor(name ?? '')}</span>
        <div className="min-w-0 flex-1 px-1">
          <div className="truncate text-[13px] font-medium">{name}</div>
        </div>
        <FollowToggle compact />
        {artifactType && data?.text != null && !data.binary && (
          <Button
            variant="outline"
            size="sm"
            className="mr-1 h-7"
            onClick={() => openAsArtifact({ title: name ?? 'File', type: artifactType, content: data.text!, path })}
          >
            <PanelRight /> Preview
          </Button>
        )}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              className="text-muted-foreground"
              onClick={async () => {
                if (await copyText(path)) {
                  setCopied(true)
                  setTimeout(() => setCopied(false), 1400)
                }
              }}
              aria-label="Copy path"
            >
              {copied ? <Check /> : <Copy />}
            </Button>
          </TooltipTrigger>
          <TooltipContent>{copied ? 'Copied' : 'Copy path'}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={() => window.worky.shell.openPath(path)} aria-label="Open">
              <ExternalLink />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Open with default app</TooltipContent>
        </Tooltip>
      </div>
      <div className="truncate border-b bg-muted/30 px-4 py-1.5 font-mono text-[11px] text-muted-foreground">{relative(path, root)}</div>
      {isDoc ? (
        !doc ? (
          <div className="flex flex-1 items-center justify-center">
            <Spinner />
          </div>
        ) : doc.error ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
            <p className="max-w-[300px] text-sm text-muted-foreground">Worky couldn’t read this document: {doc.error}</p>
            <Button variant="outline" size="sm" onClick={() => window.worky.shell.openPath(path)}>
              <ExternalLink /> Open with default app
            </Button>
          </div>
        ) : (
          <div className="relative min-h-0 flex-1">
            <div className="scroll-thin selectable h-full overflow-y-auto">
              <div className="border-b bg-muted/20 px-5 py-2 text-[12px] text-muted-foreground">The text of this document, as Worky reads it. Layout and images aren’t shown.</div>
              <article className="doc-preview px-5 py-5 text-[14px]">
                <Markdown text={documentMarkdown(doc.text)} />
              </article>
              {doc.truncated && <div className="border-t px-5 py-2 text-xs text-muted-foreground">Showing the first part of a long document.</div>}
            </div>
          </div>
        )
      ) : !data ? (
        <div className="flex flex-1 items-center justify-center">
          <Spinner />
        </div>
      ) : data.error || data.binary ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 px-8 text-center">
          <p className="text-sm text-muted-foreground">{data.error ? 'This file can’t be read.' : 'Preview isn’t available for this file type.'}</p>
          <Button variant="outline" size="sm" onClick={() => window.worky.shell.openPath(path)}>
            <ExternalLink /> Open with default app
          </Button>
        </div>
      ) : (
        <div className="relative min-h-0 flex-1">
          <CodeView content={data.text ?? ''} language={langForFile(path) ?? undefined} />
          {data.truncated && <div className="absolute inset-x-0 bottom-0 border-t bg-background/95 px-4 py-2 text-xs text-muted-foreground">Showing the first 256 KB.</div>}
        </div>
      )}
    </div>
  )
}

/** Follow Worky: while this tab shows, each file the agent writes or edits opens here. */
function FollowToggle({ compact }: { compact?: boolean }) {
  const on = useApp((s) => s.followAgent)
  const set = useApp((s) => s.setFollowAgent)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          aria-pressed={on}
          onClick={() => set(!on)}
          aria-label="Follow Worky"
          className={cn('h-7 gap-1.5 rounded-full text-[12px] font-normal', compact ? 'w-7 px-0' : 'px-2.5', on ? 'bg-accent text-foreground' : 'text-muted-foreground')}
        >
          {on ? <Eye /> : <EyeOff />}
          {!compact && 'Follow'}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{on ? 'Opening each file Worky changes. Click to stop.' : 'Open each file Worky changes, as it works'}</TooltipContent>
    </Tooltip>
  )
}

export function FilesTab() {
  const defaultWorkspace = useApp((s) => s.settings?.workspace ?? null)
  const update = useApp((s) => s.update)
  const thread = useThreads((s) => (s.activeId ? s.threads[s.activeId] : undefined))
  const move = useThreads((s) => s.move)
  // The open chat's project; a new chat shows the folder it will start in.
  const started = Boolean(thread?.messages.length)
  const workspace = started ? (thread?.workspace ?? null) : defaultWorkspace
  const running = useThreads((s) => Object.keys(s.runs).length)
  const [version, setVersion] = useState(0)
  const [selected, setSelected] = useState<string | null>(null)
  const [diffSel, setDiffSel] = useState<{ runId: string; path: string } | null>(null)
  const root = workspace
  const changed = useMemo(() => changedFiles(thread, root), [thread, root])
  const preview = useApp((s) => s.preview)
  const diff = useApp((s) => s.diff)

  // The agent can ask to show a file (worky_open_file).
  useEffect(() => {
    if (preview) {
      setDiffSel(null)
      setSelected(preview.path)
      // The same file again (the agent edited it once more): read it afresh.
      setVersion((v) => v + 1)
    }
  }, [preview])
  // Review from a reply's "files changed" bar.
  useEffect(() => {
    if (diff) {
      setSelected(null)
      setDiffSel({ runId: diff.runId, path: diff.path })
    }
  }, [diff])

  // Refresh the tree whenever an agent run finishes or a change is undone — that's when files change.
  const undoneCount = changed.filter((c) => c.undone).length
  useEffect(() => {
    if (running === 0) setVersion((v) => v + 1)
  }, [running, undoneCount])
  // Leave any open preview when the workspace changes (but not on first mount).
  const lastWorkspace = useRef(workspace)
  useEffect(() => {
    if (lastWorkspace.current !== workspace) {
      setSelected(null)
      setDiffSel(null)
    }
    lastWorkspace.current = workspace
  }, [workspace])

  const diffFile = diffSel && changed.find((c) => c.runId === diffSel.runId && c.file?.path === diffSel.path)?.file
  if (diffSel && diffFile) return <DiffView runId={diffSel.runId} file={diffFile} root={root ?? ''} onBack={() => setDiffSel(null)} />

  if (selected && !workspace) return <Preview path={selected} root="" version={version} onBack={() => setSelected(null)} />

  if (!workspace) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-10 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-muted">
          <FolderOpen className="size-5 text-muted-foreground" />
        </span>
        <div className="mt-4 text-sm font-medium">{started ? 'This chat has no project' : 'No folder open'}</div>
        <p className="mt-1 max-w-[260px] text-[13px] leading-relaxed text-muted-foreground">
          {started ? 'Move it into a project folder to browse its files and see what Worky changes.' : 'Open a project folder to browse its files and see what Worky changes.'}
        </p>
        <Button
          className="mt-5"
          onClick={async () => {
            const dir = await window.worky.dialog.pickFolder()
            if (!dir) return
            if (started && thread) move(thread.id, dir)
            void update({ workspace: dir })
          }}
        >
          <FolderOpen /> Open folder
        </Button>
      </div>
    )
  }

  if (selected) return <Preview path={selected} root={workspace} version={version} onBack={() => setSelected(null)} />

  return (
    <div className="flex h-full flex-col">
      <div className="flex h-11 shrink-0 items-center gap-2 border-b pr-2 pl-4">
        <Folder className="size-4 text-muted-foreground" />
        <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={workspace}>
          {folderName(workspace)}
        </span>
        <FollowToggle />
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={() => setVersion((v) => v + 1)} aria-label="Refresh">
              <RotateCw />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Refresh</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" className="text-muted-foreground" onClick={() => window.worky.shell.openPath(workspace)} aria-label="Open in file manager">
              <ExternalLink />
            </Button>
          </TooltipTrigger>
          <TooltipContent>Open in file manager</TooltipContent>
        </Tooltip>
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
        <div className="p-2">
          {changed.length > 0 && (
            <div className="mb-3">
              <div className="px-2.5 pt-1 pb-1.5 text-xs font-medium text-muted-foreground">Changed in this chat</div>
              {changed.map((c) => (
                <Row
                  key={c.abs}
                  depth={0}
                  active={selected === c.abs}
                  onClick={() => (c.runId && c.file ? setDiffSel({ runId: c.runId, path: c.file.path }) : setSelected(c.abs))}
                >
                  {c.undone ? (
                    <Undo2 className="text-muted-foreground" />
                  ) : c.file ? (
                    <span className={cn('w-4 shrink-0 text-center font-mono text-[11px] font-semibold', STATUS_TONE[c.file.status])}>{STATUS_LETTER[c.file.status]}</span>
                  ) : (
                    <FilePenLine className="text-brand" />
                  )}
                  <span className={cn('truncate', c.undone && 'text-muted-foreground line-through')}>{c.abs.split(/[\\/]/).pop()}</span>
                  {c.file && !c.undone && <LineCounts file={c.file} className="shrink-0 pl-1 font-mono text-[11px]" />}
                  <span className="ml-auto truncate pl-2 font-mono text-[11px] text-muted-foreground">
                    {relative(c.abs, root ?? workspace).split(/[\\/]/).slice(0, -1).join('/')}
                  </span>
                </Row>
              ))}
              <div className="mx-2.5 mt-3 border-t" />
            </div>
          )}
          <Dir path={workspace} depth={0} version={version} selected={selected} onOpen={setSelected} />
        </div>
      </div>
    </div>
  )
}

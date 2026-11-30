import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowDown, ArrowUp } from '@/components/icons'
import type { ArtifactType } from '@shared/types'
import { Markdown } from '@/components/markdown'
import { Spinner } from '@/components/form'
import { useHighlight } from '@/lib/highlight'
import { isNumeric, numericValue, parseCsv } from '@/lib/csv'
import { useDark } from '@/lib/useDark'
import { cn } from '@/lib/utils'

/**
 * Web pages, React components and diagrams run in a sandboxed frame on the worky-artifact://
 * origin: scripts are allowed, but not same-origin, so the artifact can't reach Worky.
 */
export function FrameView({ type, content, reloadKey, onError }: { type: ArtifactType; content: string; reloadKey: number; onError: (message: string | null) => void }) {
  const dark = useDark()
  const [url, setUrl] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const frame = useRef<HTMLIFrameElement>(null)
  const errorRef = useRef(onError)
  errorRef.current = onError

  useEffect(() => {
    let alive = true
    setLoading(true)
    errorRef.current(null)
    window.worky.artifact.serve(type, content, dark ? 'dark' : 'light').then((u) => alive && setUrl(u))
    return () => {
      alive = false
    }
  }, [type, content, dark, reloadKey])

  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow || e.data?.source !== 'worky-artifact') return
      if (e.data.kind === 'ready') setLoading(false)
      if (e.data.kind === 'error') errorRef.current(String(e.data.message ?? 'Unknown error'))
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  return (
    <div className="relative size-full bg-background">
      {url && (
        <iframe
          ref={frame}
          key={url}
          src={url}
          title="Artifact preview"
          sandbox="allow-scripts allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads"
          className={cn('size-full border-0 transition-opacity duration-200', loading ? 'opacity-0' : 'opacity-100')}
          onLoad={() => setTimeout(() => setLoading(false), 60)}
        />
      )}
      {loading && (
        <div className="absolute inset-0 flex items-center justify-center">
          <Spinner />
        </div>
      )}
    </div>
  )
}

export function MarkdownView({ content }: { content: string }) {
  return (
    <div className="scroll-thin selectable h-full overflow-y-auto">
      <article className="mx-auto max-w-[720px] px-8 py-9 text-[15px]">
        <Markdown text={content} />
      </article>
    </div>
  )
}

export function SvgView({ content }: { content: string }) {
  // As an <img>, an SVG can't run scripts or load anything.
  const src = useMemo(() => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(content), [content])
  return (
    <div className="checkerboard flex h-full items-center justify-center overflow-auto p-8">
      <img src={src} alt="" className="max-h-full max-w-full drop-shadow-sm" />
    </div>
  )
}

export function CsvView({ content }: { content: string }) {
  const { header, rows, truncated } = useMemo(() => parseCsv(content), [content])
  const [sort, setSort] = useState<{ col: number; dir: 1 | -1 } | null>(null)
  const numericCols = useMemo(
    () => header.map((_, i) => rows.slice(0, 50).filter((r) => r[i]?.trim()).every((r) => isNumeric(r[i]))),
    [header, rows]
  )
  const sorted = useMemo(() => {
    if (!sort) return rows
    const { col, dir } = sort
    return [...rows].sort((a, b) => {
      const x = a[col] ?? ''
      const y = b[col] ?? ''
      return (numericCols[col] ? numericValue(x) - numericValue(y) : x.localeCompare(y, undefined, { numeric: true })) * dir
    })
  }, [rows, sort, numericCols])

  if (!header.length) return <p className="p-8 text-center text-sm text-muted-foreground">This table is empty.</p>
  return (
    <div className="flex h-full flex-col">
      <div className="scroll-thin selectable min-h-0 flex-1 overflow-auto">
        <table className="w-full border-separate border-spacing-0 text-[13px]">
          <thead className="sticky top-0 z-10">
            <tr>
              <th className="w-10 border-b bg-muted/70 px-2 py-2 text-right font-mono text-[11px] font-normal text-muted-foreground backdrop-blur">#</th>
              {header.map((h, i) => (
                <th key={i} className={cn('border-b bg-muted/70 p-0 font-medium backdrop-blur', numericCols[i] ? 'text-right' : 'text-left')}>
                  <button
                    className={cn('flex w-full items-center gap-1 px-3 py-2 whitespace-nowrap hover:text-foreground', numericCols[i] && 'justify-end', sort?.col === i ? 'text-foreground' : 'text-muted-foreground')}
                    onClick={() => setSort(sort?.col === i ? (sort.dir === 1 ? { col: i, dir: -1 } : null) : { col: i, dir: 1 })}
                  >
                    {h || `Column ${i + 1}`}
                    {sort?.col === i && (sort.dir === 1 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}
                  </button>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sorted.map((r, ri) => (
              <tr key={ri} className="hover:bg-muted/40">
                <td className="border-b border-border/60 px-2 py-1.5 text-right font-mono text-[11px] text-muted-foreground/70">{ri + 1}</td>
                {header.map((_, ci) => (
                  <td key={ci} className={cn('max-w-[320px] truncate border-b border-border/60 px-3 py-1.5', numericCols[ci] && 'text-right tabular-nums')} title={r[ci]}>
                    {r[ci]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex h-8 shrink-0 items-center border-t px-3 text-xs text-muted-foreground">
        {rows.length.toLocaleString()} row{rows.length === 1 ? '' : 's'} · {header.length} column{header.length === 1 ? '' : 's'}
        {truncated && ' · showing the first 5,000 rows'}
      </div>
    </div>
  )
}

/** Source with syntax highlighting and line numbers. */
export function CodeView({ content, language }: { content: string; language?: string }) {
  const html = useHighlight(content, language)
  return (
    <div className="scroll-thin selectable h-full overflow-auto">
      {html ? (
        <div className="code-hl code-lines py-3 font-mono text-[12.5px] leading-[1.65]" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre className="code-lines py-3 font-mono text-[12.5px] leading-[1.65]">
          <code>
            {content.split('\n').map((l, i) => (
              <span key={i} className="line">
                {l}
                {'\n'}
              </span>
            ))}
          </code>
        </pre>
      )}
    </div>
  )
}

import { memo, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, Copy, PanelRight } from '@/components/icons'
import { artifactTypeForFence } from '@shared/artifacts'
import { copyText } from '@/lib/utils'
import { useHighlight } from '@/lib/highlight'
import { openAsArtifact, titleFor } from '@/lib/artifacts'

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false)
  const html = useHighlight(code, lang)
  const artifactType = code.split('\n').length >= 6 ? artifactTypeForFence(lang, code) : undefined
  return (
    <div className="group/code my-4 overflow-hidden rounded-xl border bg-muted/35">
      <div className="flex h-8 items-center gap-1 pt-1 pr-1.5 pl-4">
        <span className="flex-1 font-mono text-[11px] font-medium text-muted-foreground">{lang || 'text'}</span>
        {artifactType && (
          <button
            onClick={() => openAsArtifact({ title: titleFor(artifactType, code), type: artifactType, content: code })}
            className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground opacity-70 transition-[color,background-color,opacity] group-hover/code:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100"
          >
            <PanelRight className="size-3" /> Open
          </button>
        )}
        <button
          onClick={async () => {
            if (await copyText(code)) {
              setCopied(true)
              setTimeout(() => setCopied(false), 1400)
            }
          }}
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground opacity-70 transition-[color,background-color,opacity] group-hover/code:opacity-100 hover:bg-accent hover:text-foreground focus-visible:opacity-100"
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      {html ? (
        <div className="code-hl scroll-thin overflow-x-auto px-4 pt-1 pb-3.5 font-mono text-[12.5px] leading-relaxed" dangerouslySetInnerHTML={{ __html: html }} />
      ) : (
        <pre className="scroll-thin overflow-x-auto px-4 pt-1 pb-3.5 font-mono text-[12.5px] leading-relaxed">
          <code>{code}</code>
        </pre>
      )}
    </div>
  )
}

function textOf(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (node && typeof node === 'object' && 'props' in node) return textOf((node as any).props.children)
  return ''
}

const components: Components = {
  pre({ children }) {
    const child: any = Array.isArray(children) ? children[0] : children
    const className: string = child?.props?.className ?? ''
    const lang = /language-([\w+-]+)/.exec(className)?.[1] ?? ''
    return <CodeBlock lang={lang} code={textOf(child?.props?.children).replace(/\n$/, '')} />
  },
  a({ href, children }) {
    return (
      <a
        href={href}
        onClick={(e) => {
          e.preventDefault()
          if (href && /^https?:/i.test(href)) window.worky.shell.openExternal(href)
        }}
      >
        {children}
      </a>
    )
  },
  table({ children }) {
    return (
      <div className="scroll-thin overflow-x-auto">
        <table>{children}</table>
      </div>
    )
  }
}

export const Markdown = memo(function Markdown({ text, className }: { text: string; className?: string }) {
  return (
    <div className={className ? `md ${className}` : 'md'}>
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
})

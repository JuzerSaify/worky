import { memo, useState, type ReactNode } from 'react'
import ReactMarkdown, { type Components } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { Check, Copy } from 'lucide-react'
import { copyText } from '@/lib/utils'

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div className="group my-4 overflow-hidden rounded-xl border bg-muted/40">
      <div className="flex h-9 items-center justify-between border-b px-3.5">
        <span className="font-mono text-[11px] font-medium text-muted-foreground">{lang || 'text'}</span>
        <button
          onClick={async () => {
            if (await copyText(code)) {
              setCopied(true)
              setTimeout(() => setCopied(false), 1400)
            }
          }}
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          {copied ? <Check className="size-3" /> : <Copy className="size-3" />}
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre className="scroll-thin overflow-x-auto px-4 py-3.5 font-mono text-[12.5px] leading-relaxed">
        <code>{code}</code>
      </pre>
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

export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="md">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  )
})

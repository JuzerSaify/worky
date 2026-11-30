import { useEffect, useState } from 'react'
import type { HighlighterCore } from 'shiki/core'

/**
 * Syntax highlighting with Shiki, loaded on first use. The JavaScript regex engine keeps it
 * free of WebAssembly, and dual themes are emitted as CSS variables so light/dark switch
 * without re-highlighting.
 */

const LANGS: Record<string, () => Promise<any>> = {
  typescript: () => import('@shikijs/langs/typescript'),
  tsx: () => import('@shikijs/langs/tsx'),
  javascript: () => import('@shikijs/langs/javascript'),
  jsx: () => import('@shikijs/langs/jsx'),
  json: () => import('@shikijs/langs/json'),
  html: () => import('@shikijs/langs/html'),
  css: () => import('@shikijs/langs/css'),
  python: () => import('@shikijs/langs/python'),
  bash: () => import('@shikijs/langs/bash'),
  powershell: () => import('@shikijs/langs/powershell'),
  yaml: () => import('@shikijs/langs/yaml'),
  toml: () => import('@shikijs/langs/toml'),
  markdown: () => import('@shikijs/langs/markdown'),
  sql: () => import('@shikijs/langs/sql'),
  go: () => import('@shikijs/langs/go'),
  rust: () => import('@shikijs/langs/rust'),
  java: () => import('@shikijs/langs/java'),
  kotlin: () => import('@shikijs/langs/kotlin'),
  swift: () => import('@shikijs/langs/swift'),
  c: () => import('@shikijs/langs/c'),
  cpp: () => import('@shikijs/langs/cpp'),
  csharp: () => import('@shikijs/langs/csharp'),
  php: () => import('@shikijs/langs/php'),
  ruby: () => import('@shikijs/langs/ruby'),
  diff: () => import('@shikijs/langs/diff'),
  dockerfile: () => import('@shikijs/langs/dockerfile'),
  xml: () => import('@shikijs/langs/xml'),
  mermaid: () => import('@shikijs/langs/mermaid')
}

const ALIASES: Record<string, string> = {
  ts: 'typescript',
  mts: 'typescript',
  cts: 'typescript',
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  react: 'tsx',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  console: 'bash',
  ps1: 'powershell',
  ps: 'powershell',
  yml: 'yaml',
  md: 'markdown',
  rs: 'rust',
  kt: 'kotlin',
  'c++': 'cpp',
  cc: 'cpp',
  h: 'c',
  hpp: 'cpp',
  cs: 'csharp',
  rb: 'ruby',
  patch: 'diff',
  docker: 'dockerfile',
  svg: 'xml',
  htm: 'html',
  vue: 'html',
  svelte: 'html',
  jsonc: 'json',
  mmd: 'mermaid'
}

export function langId(lang: string | undefined): string | null {
  if (!lang) return null
  const l = lang.toLowerCase()
  const id = ALIASES[l] ?? l
  return id in LANGS ? id : null
}

/** Language for a file name, by extension. */
export function langForFile(name: string): string | null {
  const ext = name.split('.').pop()?.toLowerCase()
  return langId(ext)
}

let core: Promise<HighlighterCore> | null = null
const loaded = new Set<string>()

function highlighter(): Promise<HighlighterCore> {
  core ??= (async () => {
    const [{ createHighlighterCore }, { createJavaScriptRegexEngine }, light, dark] = await Promise.all([
      import('shiki/core'),
      import('shiki/engine/javascript'),
      import('@shikijs/themes/github-light'),
      import('@shikijs/themes/github-dark-default')
    ])
    return createHighlighterCore({ themes: [light.default, dark.default], langs: [], engine: createJavaScriptRegexEngine({ forgiving: true }) })
  })()
  return core
}

const cache = new Map<string, string>()

export async function highlight(code: string, lang: string): Promise<string | null> {
  const id = langId(lang)
  if (!id || code.length > 400_000) return null
  const key = `${id}\0${code}`
  const hit = cache.get(key)
  if (hit) return hit
  const h = await highlighter()
  if (!loaded.has(id)) {
    await h.loadLanguage((await LANGS[id]()).default)
    loaded.add(id)
  }
  const html = h.codeToHtml(code, { lang: id, themes: { light: 'github-light', dark: 'github-dark-default' }, defaultColor: false })
  if (cache.size > 200) cache.delete(cache.keys().next().value!)
  cache.set(key, html)
  return html
}

/** Highlighted HTML for code, or null while loading / for unknown languages. */
export function useHighlight(code: string, lang: string | undefined): string | null {
  const [html, setHtml] = useState<string | null>(() => cache.get(`${langId(lang)}\0${code}`) ?? null)
  useEffect(() => {
    let alive = true
    if (!lang || !langId(lang)) return setHtml(null)
    const cached = cache.get(`${langId(lang)}\0${code}`)
    if (cached) return setHtml(cached)
    // Code that is still streaming changes every few ms: highlight once it settles.
    const timer = setTimeout(() => {
      highlight(code, lang)
        .then((h) => alive && setHtml(h))
        .catch(() => alive && setHtml(null))
    }, 120)
    return () => {
      alive = false
      clearTimeout(timer)
    }
  }, [code, lang])
  return html
}

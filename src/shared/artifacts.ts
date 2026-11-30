import type { ArtifactType } from './types'

/** File extensions that open as an artifact, and the type they open as. */
const EXT_TYPE: Record<string, ArtifactType> = {
  html: 'html',
  htm: 'html',
  jsx: 'react',
  tsx: 'react',
  md: 'markdown',
  markdown: 'markdown',
  mmd: 'mermaid',
  mermaid: 'mermaid',
  svg: 'svg',
  csv: 'csv'
}

export function artifactTypeForName(name: string): ArtifactType | undefined {
  const ext = name.split(/[\\/]/).pop()?.split('.').pop()?.toLowerCase()
  return ext ? EXT_TYPE[ext] : undefined
}

/** Fenced-code languages that can be opened as an artifact. */
const FENCE_TYPE: Record<string, ArtifactType> = {
  html: 'html',
  jsx: 'react',
  tsx: 'react',
  react: 'react',
  mermaid: 'mermaid',
  mmd: 'mermaid',
  svg: 'svg',
  csv: 'csv'
}

export function artifactTypeForFence(lang: string, code: string): ArtifactType | undefined {
  const t = FENCE_TYPE[lang.toLowerCase()]
  // jsx/tsx snippets are only components when they export (or define) one.
  if (t === 'react' && !/export\s+default|function\s+App\b|const\s+App\s*=/.test(code)) return undefined
  if (t === 'svg' && !/<svg[\s>]/i.test(code)) return undefined
  return t
}

/** Download file extension per type. */
export const ARTIFACT_EXT: Record<ArtifactType, string> = {
  html: 'html',
  react: 'jsx',
  markdown: 'md',
  mermaid: 'mmd',
  svg: 'svg',
  csv: 'csv',
  code: 'txt'
}

/** Source language of each type, for the Code view. */
export const ARTIFACT_SOURCE_LANG: Record<ArtifactType, string | undefined> = {
  html: 'html',
  react: 'tsx',
  markdown: 'markdown',
  mermaid: 'mermaid',
  svg: 'xml',
  csv: undefined,
  code: undefined
}

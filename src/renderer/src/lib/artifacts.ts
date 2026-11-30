import type { ArtifactPayload, ArtifactType } from '@shared/types'
import { useApp } from '@/store/app'
import { useThreads } from '@/store/threads'

export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'artifact'
  )
}

function hash(s: string): string {
  let h = 5381
  for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0
  return (h >>> 0).toString(36)
}

/** A sensible title for a snippet: an HTML <title>, a component name, or the type. */
export function titleFor(type: ArtifactType, code: string): string {
  const html = /<title>([^<]{1,80})<\/title>/i.exec(code)?.[1]?.trim()
  if (html) return html
  const comp = /export\s+default\s+function\s+([A-Z]\w*)/.exec(code)?.[1] ?? /function\s+([A-Z]\w*)\s*\(/.exec(code)?.[1]
  if (type === 'react' && comp && comp !== 'App') return comp.replace(/([a-z])([A-Z])/g, '$1 $2')
  return { html: 'Web page', react: 'App', markdown: 'Document', mermaid: 'Diagram', svg: 'Image', csv: 'Table', code: 'Code' }[type]
}

/** Open content as an artifact in the current chat (creating a chat when none is open). */
export function openAsArtifact(payload: Omit<ArtifactPayload, 'id'> & { id?: string }) {
  const settings = useApp.getState().settings
  const store = useThreads.getState()
  const threadId =
    store.activeId && store.threads[store.activeId]
      ? store.activeId
      : store.create({ workspace: settings?.workspace ?? null, mode: settings?.workMode ?? 'code' })
  const id = payload.id ?? (payload.path ? slug(payload.path.split(/[\\/]/).pop() ?? payload.title) : `${slug(payload.title)}-${hash(payload.content).slice(0, 5)}`)
  const version = useThreads.getState().putArtifact(threadId, { ...payload, id })
  useApp.getState().showArtifact(threadId, id, version)
}

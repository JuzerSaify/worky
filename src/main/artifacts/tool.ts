import { existsSync, readFileSync, statSync } from 'node:fs'
import { extname, isAbsolute, resolve } from 'node:path'
import { ARTIFACT_TYPES, type ArtifactPayload, type ArtifactType } from '@shared/types'
import { artifactTypeForName } from '@shared/artifacts'

export const MAX_ARTIFACT_BYTES = 1_500_000

/** The artifact type a file would open as, if any. */
export function typeForPath(path: string): ArtifactType | undefined {
  return artifactTypeForName(path)
}

export function slug(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'artifact'
  )
}

/** Validate a worky_artifact call into a payload, reading the file when it names one. */
export function artifactFromArgs(args: Record<string, unknown>, cwd: string): ArtifactPayload | { error: string } {
  const title = String(args.title ?? '').trim().slice(0, 120)
  if (!title) return { error: 'title is required' }
  const rawPath = typeof args.path === 'string' && args.path.trim() ? args.path.trim() : undefined
  let type = String(args.type ?? '') as ArtifactType
  let content = typeof args.content === 'string' ? args.content : undefined
  let path: string | undefined
  if (rawPath) {
    path = isAbsolute(rawPath) ? rawPath : resolve(cwd, rawPath)
    if (!existsSync(path) || !statSync(path).isFile()) return { error: `File not found: ${path}` }
    if (statSync(path).size > MAX_ARTIFACT_BYTES) return { error: 'That file is too large to show as an artifact (over 1.5 MB).' }
    content = readFileSync(path, 'utf8')
    if (!ARTIFACT_TYPES.includes(type)) type = typeForPath(path) ?? 'code'
  }
  if (!ARTIFACT_TYPES.includes(type)) return { error: `type must be one of: ${ARTIFACT_TYPES.join(', ')}` }
  if (content == null || !content.trim()) return { error: 'content is required (or pass path to show a workspace file)' }
  if (Buffer.byteLength(content) > MAX_ARTIFACT_BYTES) return { error: 'The artifact is too large (over 1.5 MB). Split it or write it to a file.' }
  const language = typeof args.language === 'string' && args.language ? args.language.slice(0, 24) : path && type === 'code' ? extname(path).slice(1) : undefined
  return {
    id: slug(typeof args.id === 'string' && args.id ? args.id : title),
    title,
    type,
    content,
    ...(language ? { language } : {}),
    ...(path ? { path } : {})
  }
}

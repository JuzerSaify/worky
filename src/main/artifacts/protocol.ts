import { app, protocol } from 'electron'
import { randomBytes } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ArtifactType } from '@shared/types'
import { ARTIFACT_CSP, composeArtifact } from './compose'

/**
 * worky-artifact:// serves artifact pages and their runtime. It is its own origin, and the
 * frame that shows it is sandboxed without allow-same-origin, so artifact code can't reach
 * Worky, the user's files or other artifacts.
 */

export const ARTIFACT_SCHEME = 'worky-artifact'
const pages = new Map<string, string>()
const RUNTIME_FILES = new Set(['runtime.js', 'mermaid.js', 'tailwind.js'])

export function registerArtifactScheme() {
  protocol.registerSchemesAsPrivileged([{ scheme: ARTIFACT_SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: true } }])
}

function runtimeDir(): string {
  return app.isPackaged ? join(process.resourcesPath, 'artifact') : join(app.getAppPath(), 'resources', 'artifact')
}

export function initArtifactProtocol() {
  protocol.handle(ARTIFACT_SCHEME, async (req) => {
    const url = new URL(req.url)
    const [, kind, name] = url.pathname.split('/')
    if (kind === 'runtime' && RUNTIME_FILES.has(name)) {
      try {
        const body = await readFile(join(runtimeDir(), name))
        return new Response(body, { headers: { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'max-age=31536000, immutable' } })
      } catch {
        return new Response('// Worky artifact runtime is missing. Run `npm run build:runtime`.', { status: 404, headers: { 'content-type': 'text/javascript' } })
      }
    }
    if (kind === 'view' && pages.has(name)) {
      return new Response(pages.get(name)!, {
        headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': ARTIFACT_CSP, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' }
      })
    }
    return new Response('Not found', { status: 404 })
  })
}

/** Compose a page for one artifact version and return the URL that shows it. */
export function serveArtifact(type: ArtifactType, content: string, theme: 'light' | 'dark'): string {
  const token = randomBytes(12).toString('hex')
  pages.set(token, composeArtifact(type, content, theme))
  // Keep the most recent pages only; a frame reloads by asking for a fresh URL.
  while (pages.size > 40) pages.delete(pages.keys().next().value!)
  return `${ARTIFACT_SCHEME}://app/view/${token}`
}

import { execFile } from 'node:child_process'
import { readdir } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { rankFiles, type FileHit } from '@shared/composer'

/**
 * The files of a project, for "@" in the composer: what git tracks (plus new files it doesn't
 * ignore), or a bounded walk of the folder when it isn't a repository. Cached briefly per folder.
 */

const cache = new Map<string, { at: number; paths: string[] }>()
const TTL = 30_000
const MAX = 50_000
const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', 'target', 'vendor', '.venv', 'venv', '__pycache__', '.cache', 'coverage', '.turbo', '.idea', '.vscode', 'release'])

function gitFiles(root: string): Promise<string[] | null> {
  return new Promise((resolve) => {
    execFile('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], { cwd: root, timeout: 4000, maxBuffer: 64 * 1024 * 1024, windowsHide: true }, (err, out) => {
      if (err) return resolve(null)
      resolve(String(out).split('\0').filter(Boolean).slice(0, MAX))
    })
  })
}

async function walk(root: string): Promise<string[]> {
  const out: string[] = []
  const queue: Array<{ dir: string; depth: number }> = [{ dir: root, depth: 0 }]
  while (queue.length && out.length < 20_000) {
    const { dir, depth } = queue.shift()!
    let entries
    try {
      entries = await readdir(dir, { withFileTypes: true })
    } catch {
      continue
    }
    for (const e of entries) {
      if (e.name.startsWith('.') && e.name !== '.github') continue
      if (e.isDirectory()) {
        if (!SKIP.has(e.name) && depth < 12) queue.push({ dir: join(dir, e.name), depth: depth + 1 })
      } else if (e.isFile()) out.push(relative(root, join(dir, e.name)))
    }
  }
  return out
}

export async function projectFiles(root: string): Promise<string[]> {
  const hit = cache.get(root)
  if (hit && Date.now() - hit.at < TTL) return hit.paths
  const paths = (await gitFiles(root)) ?? (await walk(root))
  cache.set(root, { at: Date.now(), paths })
  return paths
}

export async function searchFiles(root: string, query: string): Promise<FileHit[]> {
  if (!root) return []
  return rankFiles(await projectFiles(root), query, 30)
}

/** The checked-out branch of a project, for the composer's status line ('' when not a repository). */
export function gitBranch(root: string): Promise<string> {
  return new Promise((resolve) => {
    if (!root) return resolve('')
    execFile('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, timeout: 1500, windowsHide: true }, (err, out) => resolve(err ? '' : String(out).trim()))
  })
}

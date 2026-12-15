import { execFile } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { join } from 'node:path'

/**
 * Compact facts about the project a run works in, so agents start oriented instead of spending
 * their first turns exploring: git state, package manager and its scripts, languages, and the
 * project-notes files (AGENTS.md, CLAUDE.md, GEMINI.md) written for coding agents.
 */

export interface ProjectFacts {
  lines: string[]
}

const cache = new Map<string, { at: number; facts: ProjectFacts }>()
const TTL = 30_000

function git(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile('git', args, { cwd, timeout: 1500, windowsHide: true, maxBuffer: 256 * 1024 }, (err, out) => resolve(err ? '' : String(out).trim()))
  })
}

const MANAGERS: Array<[string, string]> = [
  ['pnpm-lock.yaml', 'pnpm'],
  ['bun.lockb', 'bun'],
  ['bun.lock', 'bun'],
  ['yarn.lock', 'yarn'],
  ['package-lock.json', 'npm']
]

const LANGS: Array<[string, string]> = [
  ['tsconfig.json', 'TypeScript'],
  ['pyproject.toml', 'Python'],
  ['requirements.txt', 'Python'],
  ['Cargo.toml', 'Rust'],
  ['go.mod', 'Go'],
  ['pom.xml', 'Java'],
  ['build.gradle', 'Java/Kotlin'],
  ['build.gradle.kts', 'Kotlin'],
  ['Gemfile', 'Ruby'],
  ['composer.json', 'PHP'],
  ['Package.swift', 'Swift'],
  ['pubspec.yaml', 'Dart/Flutter'],
  ['deno.json', 'Deno']
]

/** Pure part, for tests: facts from what's in the folder. */
export function factsFromFiles(has: (f: string) => boolean, read: (f: string) => string | null): string[] {
  const lines: string[] = []
  const pm = MANAGERS.find(([f]) => has(f))?.[1]
  const langs = [...new Set(LANGS.filter(([f]) => has(f)).map(([, l]) => l))]
  if (has('package.json')) {
    let scripts: Record<string, string> = {}
    let deps: string[] = []
    try {
      const pkg = JSON.parse(read('package.json') ?? '{}')
      scripts = pkg.scripts ?? {}
      deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies })
    } catch {
      /* unreadable package.json */
    }
    const run = pm ?? 'npm'
    const wanted = ['dev', 'build', 'test', 'lint', 'typecheck', 'format'].filter((s) => scripts[s])
    if (wanted.length) lines.push(`Commands: ${wanted.map((s) => (s === 'test' && run === 'npm' ? 'npm test' : `${run} ${s === 'test' ? 'test' : `run ${s}`}`)).join(', ')}`)
    const stack = ['next', 'react', 'vue', 'svelte', 'astro', 'electron', 'express', 'vite', 'tailwindcss', 'vitest', 'jest', 'playwright'].filter((d) => deps.includes(d))
    if (stack.length) langs.push(stack.join(', '))
    if (!langs.includes('TypeScript')) langs.unshift('JavaScript')
  }
  if (pm) lines.unshift(`Package manager: ${pm}`)
  if (langs.length) lines.unshift(`Stack: ${langs.join(', ')}`)
  const notes = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md', '.cursorrules'].filter((f) => has(f))
  if (notes.length) lines.push(`Project notes to read first: ${notes.join(', ')} (the project's conventions for coding agents)`)
  return lines
}

export interface LayoutEntry {
  name: string
  dir: boolean
  children?: LayoutEntry[]
}

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'out', '.next', '.nuxt', '.venv', 'venv', '__pycache__', 'target', '.turbo', '.cache', 'coverage', '.idea', '.vscode', 'vendor', 'release', '.DS_Store'])
/** Folders whose insides say most about where code lives. */
const OPEN = new Set(['src', 'app', 'apps', 'lib', 'packages', 'server', 'client', 'components', 'pages', 'api', 'cmd', 'internal', 'pkg', 'tests', 'test', 'scripts'])

/**
 * The project's layout in one or two lines: top-level folders and files, with a look inside the
 * folders that hold the code. Saves the first exploring turns, and keeps the agent from guessing
 * paths. Pure, for tests.
 */
export function describeLayout(entries: LayoutEntry[], max = 48): string {
  const sorted = [...entries].filter((e) => !SKIP.has(e.name)).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
  let budget = max
  const parts: string[] = []
  for (const e of sorted) {
    if (budget <= 0) {
      parts.push(`… ${sorted.length - parts.length} more`)
      break
    }
    budget--
    if (!e.dir) {
      parts.push(e.name)
      continue
    }
    const kids = (e.children ?? []).filter((c) => !SKIP.has(c.name)).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name))
    if (!OPEN.has(e.name) || !kids.length) {
      parts.push(`${e.name}/`)
      continue
    }
    const room = Math.max(3, Math.min(kids.length, Math.floor(budget / 2), 14))
    const shown = kids.slice(0, room).map((c) => (c.dir ? `${c.name}/` : c.name))
    budget -= shown.length
    parts.push(`${e.name}/ (${shown.join(', ')}${kids.length > shown.length ? `, … ${kids.length - shown.length} more` : ''})`)
  }
  return parts.join(', ')
}

function readLayout(cwd: string): LayoutEntry[] {
  const list = (dir: string): LayoutEntry[] => {
    try {
      return readdirSync(dir, { withFileTypes: true })
        .filter((d) => !d.name.startsWith('.') || d.name === '.github')
        .slice(0, 200)
        .map((d) => ({ name: d.name, dir: d.isDirectory() }))
    } catch {
      return []
    }
  }
  return list(cwd).map((e) => (e.dir && OPEN.has(e.name) ? { ...e, children: list(join(cwd, e.name)) } : e))
}

/** Whether a folder looks like a code project (and not, say, Downloads). */
function isCodeProject(has: (f: string) => boolean): boolean {
  return has('.git') || has('package.json') || LANGS.some(([f]) => has(f)) || has('Makefile') || has('CMakeLists.txt')
}

export async function projectFacts(cwd: string): Promise<ProjectFacts> {
  const k = cwd
  const hit = cache.get(k)
  if (hit && Date.now() - hit.at < TTL) return hit.facts
  const lines: string[] = []
  if (cwd && cwd !== homedir() && existsSync(cwd)) {
    const has = (f: string) => existsSync(join(cwd, f))
    const read = (f: string) => {
      try {
        return readFileSync(join(cwd, f), 'utf8').slice(0, 64_000)
      } catch {
        return null
      }
    }
    lines.push(...factsFromFiles(has, read))
    if (isCodeProject(has)) {
      const layout = describeLayout(readLayout(cwd))
      if (layout) lines.push(`Layout: ${layout}`)
    }
    if (has('.git')) {
      const [branch, status, last] = await Promise.all([git(cwd, ['rev-parse', '--abbrev-ref', 'HEAD']), git(cwd, ['status', '--porcelain']), git(cwd, ['log', '-1', '--format=%s (%cr)'])])
      const dirty = status ? status.split('\n').length : 0
      if (branch) lines.push(`Git: on ${branch}${dirty ? `, ${dirty} uncommitted change${dirty === 1 ? '' : 's'}` : ', clean'}${last ? `; last commit "${last.slice(0, 90)}"` : ''}`)
    }
  }
  const facts = { lines }
  cache.set(k, { at: Date.now(), facts })
  return facts
}

/** Today's date and the machine, which agents otherwise guess. */
export function environmentLine(now = new Date()): string {
  const os = platform() === 'darwin' ? 'macOS' : platform() === 'win32' ? 'Windows' : 'Linux'
  const date = now.toLocaleDateString('en-US', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone
  return `Today is ${date} (${tz}). The user's computer runs ${os}.`
}

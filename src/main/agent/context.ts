import { execFile } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { homedir, platform } from 'node:os'
import { join } from 'node:path'
import type { ProviderId } from '@shared/types'

/**
 * Compact facts about the project a run works in, so agents start oriented instead of spending
 * their first turns exploring: git state, package manager and its scripts, languages, and the
 * project-notes files (AGENTS.md, CLAUDE.md, GEMINI.md) the running agent wouldn't read by itself.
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

/** Which notes file each agent reads natively. */
const NATIVE_NOTES: Record<ProviderId, string[]> = {
  claude: ['CLAUDE.md'],
  codex: ['AGENTS.md'],
  opencode: ['AGENTS.md', 'CLAUDE.md'],
  agy: ['GEMINI.md', 'AGENTS.md'],
  deepseek: []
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
export function factsFromFiles(has: (f: string) => boolean, read: (f: string) => string | null, provider: ProviderId): string[] {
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
  const notes = ['AGENTS.md', 'CLAUDE.md', 'GEMINI.md'].filter((f) => has(f) && !NATIVE_NOTES[provider].includes(f))
  if (notes.length) lines.push(`Project notes to read first: ${notes.join(', ')} (conventions written for other agents)`)
  return lines
}

export async function projectFacts(cwd: string, provider: ProviderId): Promise<ProjectFacts> {
  const k = `${cwd}\u0000${provider}`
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
    lines.push(...factsFromFiles(has, read, provider))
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

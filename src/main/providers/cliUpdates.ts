import type { ProviderId } from '@shared/types'
import { parseVersion } from '@shared/update'
import { spawnCli, childEnv } from '../util/exec'
import { detectProvider } from './detect'

/**
 * Keeping the agent CLIs current. An outdated CLI misses flags and fixes Worky relies on, which
 * makes the agent weaker, so Settings → Agents shows the newest version and updates with the
 * CLI's own updater (it knows how it was installed: native installer, npm, Homebrew…).
 */

/** Where each CLI's newest version is published. Antigravity updates itself in the background. */
function packageFor(id: ProviderId, installed?: string): string | null {
  if (id === 'claude') return '@anthropic-ai/claude-code'
  if (id === 'codex') return '@openai/codex'
  // OpenCode 2 moved from the opencode-ai package to @opencode/cli.
  if (id === 'opencode') return parseVersion(installed)?.major === 1 ? 'opencode-ai' : '@opencode/cli'
  return null
}

/** The CLI's own update command. */
export const UPDATE_ARGS: Record<ProviderId, string[]> = {
  claude: ['update'],
  codex: ['update'],
  agy: ['update'],
  opencode: ['upgrade'],
  deepseek: []
}

/** The manual command when the CLI can't update itself (an old version, or a package manager it doesn't know). */
export const MANUAL_UPDATE: Record<ProviderId, string> = {
  claude: 'claude update',
  codex: 'npm install -g @openai/codex@latest',
  agy: 'agy update',
  opencode: 'opencode upgrade',
  deepseek: ''
}

export { isNewerVersionText as isNewerVersion } from '@shared/update'

const cache = new Map<string, { at: number; version?: string }>()
const TTL = 6 * 60 * 60_000

/** The newest published version of an agent's CLI, from the npm registry. */
export async function latestVersion(id: ProviderId, installed?: string, force = false): Promise<string | undefined> {
  const pkg = packageFor(id, installed)
  if (!pkg) return undefined
  const hit = cache.get(pkg)
  if (hit && !force && Date.now() - hit.at < TTL) return hit.version
  try {
    const r = await fetch(`https://registry.npmjs.org/-/package/${pkg.replace('/', '%2f')}/dist-tags`, { signal: AbortSignal.timeout(6000) })
    const version = r.ok ? ((await r.json()) as { latest?: string }).latest : undefined
    cache.set(pkg, { at: Date.now(), version })
    return version
  } catch {
    return hit?.version
  }
}

export interface CliUpdateResult {
  ok: boolean
  version?: string
  output: string
  manual?: string
}

/** Run the CLI's updater, then read its version again. */
export async function updateCli(id: ProviderId, path: string, before?: string): Promise<CliUpdateResult> {
  const output = await new Promise<{ code: number | null; text: string }>((resolve) => {
    let text = ''
    let done = false
    const finish = (code: number | null) => {
      if (done) return
      done = true
      resolve({ code, text })
    }
    try {
      const { child } = spawnCli(path, UPDATE_ARGS[id], { env: childEnv({ CI: '1' }), stdio: ['ignore', 'pipe', 'pipe'] })
      child.stdout?.on('data', (d) => (text = (text + String(d)).slice(-8000)))
      child.stderr?.on('data', (d) => (text = (text + String(d)).slice(-8000)))
      child.on('error', (e) => ((text += String(e.message)), finish(null)))
      child.on('close', (code) => finish(code))
      setTimeout(() => {
        child.kill()
        text += '\nTimed out after 5 minutes.'
        finish(null)
      }, 5 * 60_000).unref()
    } catch (e) {
      text = String((e as Error).message)
      finish(null)
    }
  })
  const after = await detectProvider(id)
  const changed = Boolean(after.version && after.version !== before)
  const ok = output.code === 0 || changed
  return { ok, version: after.version, output: output.text.trim().split('\n').slice(-6).join('\n'), manual: ok ? undefined : MANUAL_UPDATE[id] }
}

import { homedir } from 'node:os'
import { PROVIDERS } from '@shared/providers'
import { PROVIDER_IDS, type DoctorCheck, type DoctorReport, type ProviderId, type RunPlan } from '@shared/types'
import { canPassArgsSafely, childEnv, killTree, probe, resolveCommand, spawnCli } from '../util/exec'
import { getSettings } from '../settings'
import { ADAPTERS } from './adapters'
import { detectProvider } from './detect'
import { classifyFailure, clearLimit, formatReset, markLimited } from '../agent/limits'
import { HELP, hasFlag } from './capabilities'
import { hasDeepSeekKey } from '../deepseek/key'
import { verifyKey } from '../deepseek/api'
import { getDeepSeekKey } from '../deepseek/key'

/**
 * Agent doctor: answers "will this agent work from Worky right now?" with concrete checks and a
 * one-line fix for anything that fails. The cheap checks (install, version, headless support,
 * effort support) run locally from --version/--help. The sign-in check sends one tiny prompt,
 * so it only runs when the user asks for it.
 */

export { hasFlag } from './capabilities'

function installCmd(id: ProviderId): string {
  const os = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'mac' : 'linux'
  return PROVIDERS[id].installCommand[os]
}

/** DeepSeek has no CLI: the checks are the saved key and, on request, one call to the API. */
function diagnoseDeepSeek(): DoctorReport {
  const has = hasDeepSeekKey()
  const checks: DoctorCheck[] = [
    has
      ? { id: 'installed', label: 'API key', status: 'pass', detail: 'Saved in your system keychain' }
      : { id: 'installed', label: 'API key', status: 'fail', detail: 'No key saved', fix: 'Create a key at platform.deepseek.com and paste it above.' },
    { id: 'headless', label: 'Runs in Worky', status: 'pass', detail: 'No install needed: Worky runs the agent itself' },
    { id: 'effort', label: 'Effort control', status: 'pass', detail: 'High effort switches to the reasoning model' },
    { id: 'signin', label: 'Key works', status: 'skip', detail: has ? 'Not tested yet — lists your models, costs nothing' : 'Needs a key first' }
  ]
  return { id: 'deepseek', checks, checkedAt: Date.now() }
}

export async function diagnose(id: ProviderId): Promise<DoctorReport> {
  if (id === 'deepseek') return diagnoseDeepSeek()
  const info = PROVIDERS[id]
  const checks: DoctorCheck[] = []
  const status = await detectProvider(id)

  if (!status.installed || !status.path) {
    checks.push({ id: 'installed', label: 'Installed', status: 'fail', detail: `“${info.command}” was not found`, fix: `Install it: ${installCmd(id)}` })
    for (const [cid, label] of [['version', 'Version'], ['headless', 'Headless mode'], ['effort', 'Effort control'], ['signin', 'Signed in']] as const) {
      checks.push({ id: cid, label, status: 'skip', detail: 'Needs the CLI installed first' })
    }
    return { id, checks, checkedAt: Date.now() }
  }

  checks.push({ id: 'installed', label: 'Installed', status: 'pass', detail: status.path })
  checks.push(
    status.version
      ? { id: 'version', label: 'Version', status: 'pass', detail: `v${status.version}` }
      : { id: 'version', label: 'Version', status: 'warn', detail: 'Could not read the version', fix: `Reinstall or update: ${installCmd(id)}` }
  )

  const spec = HELP[id]
  const help = await probe(status.path, spec.args, 15000)
  if (!help.out) {
    checks.push({ id: 'headless', label: 'Headless mode', status: 'warn', detail: 'Could not read the help output' })
    checks.push({ id: 'effort', label: 'Effort control', status: 'skip' })
  } else {
    const missing = spec.required.filter((alts) => !alts.some((f) => hasFlag(help.out, f))).map((alts) => alts[0])
    checks.push(
      missing.length === 0
        ? { id: 'headless', label: 'Headless mode', status: 'pass', detail: 'Supports streaming JSON output' }
        : { id: 'headless', label: 'Headless mode', status: 'fail', detail: `Missing ${missing.join(', ')} — this version is too old`, fix: `Update it: ${installCmd(id)}` }
    )
    checks.push(
      hasFlag(help.out, spec.effort)
        ? { id: 'effort', label: 'Effort control', status: 'pass', detail: 'Reasoning effort can be set per task' }
        : { id: 'effort', label: 'Effort control', status: 'warn', detail: 'This version ignores Worky’s effort setting', fix: `Update to the latest version: ${installCmd(id)}` }
    )
  }

  checks.push({ id: 'signin', label: 'Signed in', status: 'skip', detail: 'Not tested yet — sends one short prompt' })
  return { id, checks, checkedAt: Date.now() }
}

export async function diagnoseAll(): Promise<DoctorReport[]> {
  return Promise.all(PROVIDER_IDS.map(diagnose))
}

/** Send one tiny prompt through the agent's headless mode and classify what comes back. */
export async function testSignIn(id: ProviderId, timeoutMs = 90_000): Promise<DoctorCheck> {
  if (id === 'deepseek') {
    const key = getDeepSeekKey()
    if (!key) return { id: 'signin', label: 'Key works', status: 'fail', detail: 'No key saved', fix: 'Paste a DeepSeek API key above.' }
    try {
      const n = await verifyKey(key)
      clearLimit('deepseek')
      return { id: 'signin', label: 'Key works', status: 'pass', detail: `DeepSeek answered with ${n} model${n === 1 ? '' : 's'}` }
    } catch (err) {
      return { id: 'signin', label: 'Key works', status: 'fail', detail: (err as Error).message, fix: 'Check the key at platform.deepseek.com, or your balance.' }
    }
  }
  const info = PROVIDERS[id]
  const override = getSettings().providers[id].binPath
  const bin = resolveCommand(info.command, override || undefined)
  if (!bin) return { id: 'signin', label: 'Signed in', status: 'fail', detail: 'CLI not installed', fix: `Install it: ${installCmd(id)}` }

  const adapter = ADAPTERS[id]
  const plan: RunPlan = { provider: id, effort: info.efforts[0], category: 'quick', reason: 'sign-in check', browserTools: false }
  const inv = adapter.build({
    runId: 'doctor',
    prompt: 'Reply with the single word READY and nothing else.',
    instructions: '',
    foldInstructions: true,
    plan,
    cwd: homedir(),
    autonomy: 'readonly',
    argsSafe: canPassArgsSafely(bin),
    flags: (await detectProvider(id)).flags
  })

  let text = ''
  const problems: string[] = []
  const parser = adapter.parser('doctor', (e) => {
    if (e.type === 'text') text += e.delta
    if (e.type === 'error') problems.push(e.message)
  })
  const started = Date.now()

  return new Promise((resolve) => {
    let buf = ''
    let stderr = ''
    let finished = false
    const proc = spawnCli(bin, inv.args, { cwd: homedir(), env: childEnv(inv.env), stdio: ['pipe', 'pipe', 'pipe'] })
    const finish = (check: DoctorCheck) => {
      if (finished) return
      finished = true
      clearTimeout(timer)
      resolve(check)
    }
    const timer = setTimeout(() => {
      killTree(proc.child)
      finish({ id: 'signin', label: 'Signed in', status: 'warn', detail: `No reply within ${Math.round(timeoutMs / 1000)}s`, fix: `Run \`${info.command}\` in a terminal to see what it is waiting for.` })
    }, timeoutMs)

    proc.child.stdout?.setEncoding('utf8')
    proc.child.stdout?.on('data', (c: string) => {
      buf += c
      let nl: number
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl)
        buf = buf.slice(nl + 1)
        if (line.trim()) parser.line(line)
      }
    })
    proc.child.stderr?.setEncoding('utf8')
    proc.child.stderr?.on('data', (c: string) => (stderr = (stderr + c).slice(-4000)))
    proc.child.on('error', (err) => finish({ id: 'signin', label: 'Signed in', status: 'fail', detail: err.message, fix: `Install it: ${installCmd(id)}` }))
    if (inv.stdin !== undefined) {
      proc.child.stdin?.on('error', () => {})
      proc.child.stdin?.write(inv.stdin)
    }
    proc.child.stdin?.end()

    proc.child.on('close', (code) => {
      if (buf.trim()) parser.line(buf)
      parser.end()
      const secs = ((Date.now() - started) / 1000).toFixed(1)
      if (code === 0 && problems.length === 0 && text.trim()) {
        clearLimit(id)
        return finish({ id: 'signin', label: 'Signed in', status: 'pass', detail: `Responded in ${secs}s` })
      }
      const all = [...problems, stderr].join('\n')
      const kind = classifyFailure(all)
      const first = (problems[0] ?? stderr.trim().split('\n').pop() ?? `exit code ${code}`).slice(0, 180)
      if (kind === 'limit') {
        const until = markLimited(id, all)
        return finish({ id: 'signin', label: 'Signed in', status: 'warn', detail: `Signed in, but at its usage limit until about ${formatReset(until)}`, fix: 'Worky routes work to your other agents until then.' })
      }
      if (kind === 'auth') return finish({ id: 'signin', label: 'Signed in', status: 'fail', detail: 'Not signed in', fix: info.loginHint })
      if (kind === 'network') return finish({ id: 'signin', label: 'Signed in', status: 'fail', detail: first, fix: 'Check your internet connection and try again.' })
      finish({ id: 'signin', label: 'Signed in', status: 'fail', detail: first, fix: `Run \`${info.command}\` once in a terminal to finish its setup.` })
    })
  })
}

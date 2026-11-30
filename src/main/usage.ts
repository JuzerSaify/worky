import { app } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ProviderId } from '@shared/types'
import {
  mergeWindows,
  parseAgyUsage,
  parseCodexRateLimits,
  versionAtLeast,
  AGY_USAGE_MIN,
  RANGE_DAYS,
  summarize,
  type LimitWindow,
  type ProviderLimits,
  type UsageRange,
  type UsageRecord,
  type UsageSnapshot
} from '@shared/usage'
import { ensureStatus } from './providers/detect'
import { childEnv, killTree, spawnCli } from './util/exec'

/**
 * Usage in the main process: a ledger of every run Worky made (kept 90 days) and the plan limits
 * each agent last reported. Limits arrive from runs (Claude Code's rate_limit_event) and from
 * cheap direct reads that cost no quota: Codex's app-server and Antigravity's /usage command.
 */

interface Saved {
  version: 1
  records: UsageRecord[]
  limits: Partial<Record<ProviderId, ProviderLimits>>
}

const KEEP_MS = 90 * 86_400_000
const MAX_RECORDS = 20_000
/** Direct reads at most this often per agent, unless the person asks. */
const PROBE_EVERY = 2 * 60_000

let saved: Saved = { version: 1, records: [], limits: {} }
let loaded = false
const probedAt: Partial<Record<ProviderId, number>> = {}
const probing = new Map<ProviderId, Promise<void>>()
let notify: (s: UsageSnapshot) => void = () => {}

const file = () => join(app.getPath('userData'), 'usage.json')

function load() {
  if (loaded) return
  loaded = true
  try {
    if (existsSync(file())) {
      const j = JSON.parse(readFileSync(file(), 'utf8')) as Saved
      if (j?.version === 1) saved = { version: 1, records: Array.isArray(j.records) ? j.records : [], limits: j.limits ?? {} }
    }
  } catch {
    /* start fresh */
  }
}

let timer: ReturnType<typeof setTimeout> | null = null
function persist() {
  if (timer) return
  timer = setTimeout(() => {
    timer = null
    const cutoff = Date.now() - KEEP_MS
    saved.records = saved.records.filter((r) => r.at >= cutoff).slice(-MAX_RECORDS)
    const tmp = file() + '.tmp'
    void writeFile(tmp, JSON.stringify(saved))
      .then(() => rename(tmp, file()))
      .catch(() => {})
  }, 1500)
}

export function usageSnapshot(): UsageSnapshot {
  load()
  const ranges = {} as UsageSnapshot['ranges']
  for (const r of Object.keys(RANGE_DAYS) as UsageRange[]) ranges[r] = summarize(saved.records, RANGE_DAYS[r])
  return { limits: saved.limits, ranges, probedAt: { ...probedAt } }
}

const changed = () => notify(usageSnapshot())

export function recordRun(r: UsageRecord) {
  load()
  saved.records.push(r)
  persist()
  changed()
}

export function setLimits(provider: ProviderId, windows: LimitWindow[], replace = false) {
  if (!windows.length) return
  load()
  const prev = saved.limits[provider]?.windows ?? []
  saved.limits[provider] = { windows: replace ? windows : mergeWindows(prev, windows), updatedAt: Date.now() }
  persist()
  changed()
}

export function limitsFor(provider: ProviderId): ProviderLimits | undefined {
  load()
  return saved.limits[provider]
}

/** Codex: `account/rateLimits/read` over the app-server (no model turn, about a second). */
function readCodex(bin: string, timeoutMs = 15_000): Promise<LimitWindow[] | null> {
  return new Promise((resolve) => {
    let done = false
    let buf = ''
    const proc = spawnCli(bin, ['app-server'], { env: childEnv(), stdio: ['pipe', 'pipe', 'ignore'] })
    const finish = (v: LimitWindow[] | null) => {
      if (done) return
      done = true
      clearTimeout(t)
      killTree(proc.child)
      resolve(v)
    }
    const t = setTimeout(() => finish(null), timeoutMs)
    const send = (msg: object) => proc.child.stdin?.write(JSON.stringify(msg) + '\n')
    proc.child.on('error', () => finish(null))
    proc.child.on('close', () => finish(null))
    proc.child.stdin?.on('error', () => finish(null))
    proc.child.stdout?.setEncoding('utf8')
    proc.child.stdout?.on('data', (chunk: string) => {
      buf += chunk
      let nl: number
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim()
        buf = buf.slice(nl + 1)
        if (!line.startsWith('{')) continue
        let msg: any
        try {
          msg = JSON.parse(line)
        } catch {
          continue
        }
        if (msg.id === 1) {
          if (msg.error) return finish(null)
          send({ method: 'initialized' })
          send({ method: 'account/rateLimits/read', id: 2, params: { excludeResetCreditDetails: true } })
        } else if (msg.id === 2) {
          finish(msg.error ? null : parseCodexRateLimits(msg.result))
        }
      }
    })
    send({ method: 'initialize', id: 1, params: { clientInfo: { name: 'worky', title: 'Worky', version: app.getVersion() } } })
  })
}

/**
 * Antigravity: `agy -p /usage --output-format json`. From 1.1.11 the CLI answers this without a
 * model turn; older versions would spend quota on it, so they're never asked.
 */
function readAgy(bin: string, timeoutMs = 30_000): Promise<LimitWindow[] | null> {
  return new Promise((resolve) => {
    let out = ''
    let done = false
    const proc = spawnCli(bin, ['-p', '/usage', '--output-format', 'json', '--print-timeout', '20s'], {
      env: { ...childEnv(), AGY_CLI_DISABLE_AUTO_UPDATE: 'true' },
      stdio: ['ignore', 'pipe', 'ignore']
    })
    const finish = () => {
      if (done) return
      done = true
      clearTimeout(t)
      killTree(proc.child)
      const windows = parseAgyUsage(out)
      resolve(windows.length ? windows : null)
    }
    const t = setTimeout(finish, timeoutMs)
    proc.child.stdout?.on('data', (d) => {
      if (out.length < 512 * 1024) out += d.toString()
    })
    proc.child.on('error', finish)
    proc.child.on('close', finish)
  })
}

/** Ask the agents that can report limits without spending quota. */
export function refreshLimits(providers: ProviderId[] = ['codex', 'agy'], force = false): Promise<void> {
  load()
  return Promise.all(
    providers.map((p) => {
      if (p !== 'codex' && p !== 'agy') return Promise.resolve()
      if (!force && Date.now() - (probedAt[p] ?? 0) < PROBE_EVERY) return Promise.resolve()
      const running = probing.get(p)
      if (running) return running
      const job = (async () => {
        const status = await ensureStatus(p)
        if (!status.installed || !status.path) return
        if (p === 'agy' && !versionAtLeast(status.version, AGY_USAGE_MIN)) return
        const windows = p === 'codex' ? await readCodex(status.path) : await readAgy(status.path)
        probedAt[p] = Date.now()
        if (windows?.length) setLimits(p, windows, true)
        else changed()
      })()
        .catch(() => {})
        .finally(() => probing.delete(p))
      probing.set(p, job)
      return job
    })
  ).then(() => {})
}

export function initUsage(onChange: (s: UsageSnapshot) => void) {
  notify = onChange
  load()
}

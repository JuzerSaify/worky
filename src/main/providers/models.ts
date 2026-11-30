import { PROVIDERS } from '@shared/providers'
import { EFFORT_LEVELS, PROVIDER_IDS, type EffortLevel, type ModelOption, type ProviderId, type ProviderModels } from '@shared/types'
import { childEnv, killTree, probe, spawnCli } from '../util/exec'
import { ensureStatus } from './detect'

/**
 * The models each agent offers and the reasoning efforts each model accepts.
 *
 * Model line-ups change monthly, so Worky asks the installed CLI wherever it can:
 *  - Codex: `codex app-server` → `model/list` (per-account models + supportedReasoningEfforts)
 *  - Antigravity: `agy models` (one id per effort variant, e.g. gemini-4-neon-high)
 *  - OpenCode: `opencode models` (provider/model ids from the user's configured providers)
 * Claude Code has no listing command; its catalog follows the Claude Code model docs, where the
 * aliases always resolve to the newest version.
 */

const ALL: EffortLevel[] = ['low', 'medium', 'high', 'xhigh', 'max']
const isEffort = (v: unknown): v is EffortLevel => typeof v === 'string' && (EFFORT_LEVELS as string[]).includes(v)
const sortEfforts = (list: EffortLevel[]) => EFFORT_LEVELS.filter((e) => list.includes(e))

export const CLAUDE_CATALOG: ModelOption[] = [
  { id: '', label: 'Default', description: "Your plan's default model", efforts: ALL, defaultEffort: 'medium', isDefault: true },
  { id: 'opus', label: 'Opus 5.5', description: 'Complex reasoning and large changes', efforts: ALL, defaultEffort: 'medium' },
  { id: 'sonnet', label: 'Sonnet 5.5', description: 'Everyday coding', efforts: ALL, defaultEffort: 'medium' },
  { id: 'haiku', label: 'Haiku 5.5', description: 'Fast, simple tasks', efforts: ALL, defaultEffort: 'medium' },
  { id: 'fable', label: 'Fable 5.2', description: 'Long, autonomous work', efforts: ALL, defaultEffort: 'medium' }
]

/** Used only when `codex app-server` can't be asked (ids from the Codex model docs). */
export const CODEX_FALLBACK: ModelOption[] = [
  { id: '', label: 'Default', description: 'The model Codex recommends for your plan', efforts: ['low', 'medium', 'high', 'xhigh'], isDefault: true },
  { id: 'gpt-6.2-sol', label: 'GPT-6.2 Sol', description: 'Everyday coding and writing', efforts: ['low', 'medium', 'high', 'xhigh'] },
  { id: 'gpt-6.1-terra', label: 'GPT-6.1 Terra', description: 'Fast writing and visual work', efforts: ['low', 'medium', 'high', 'xhigh'] },
  { id: 'gpt-6.1-sol', label: 'GPT-6.1 Sol', description: 'Everyday work', efforts: ['low', 'medium', 'high', 'xhigh'] },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna', description: 'Focused, repeatable tasks', efforts: ALL, defaultEffort: 'high' }
]

const DEFAULT_ONLY = (efforts: EffortLevel[], description: string): ModelOption[] => [{ id: '', label: 'Default', description, efforts, isDefault: true }]

/** Parse `codex app-server` model/list results into model options. */
export function parseCodexModels(data: any[]): ModelOption[] {
  const models: ModelOption[] = data
    .filter((m) => m && !m.hidden)
    .map((m) => ({
      id: String(m.model ?? m.id),
      label: String(m.displayName ?? m.model ?? m.id),
      description: typeof m.description === 'string' ? m.description : undefined,
      efforts: sortEfforts((m.supportedReasoningEfforts ?? []).map((e: any) => e?.reasoningEffort ?? e).filter(isEffort)),
      defaultEffort: isEffort(m.defaultReasoningEffort) ? m.defaultReasoningEffort : undefined,
      isDefault: Boolean(m.isDefault)
    }))
  const def = models.find((m) => m.isDefault) ?? models[0]
  if (!def) return []
  return [{ ...def, id: '', label: 'Default', description: `Uses ${def.label}`, isDefault: true }, ...models.map((m) => ({ ...m, isDefault: false }))]
}

/** Ask `codex app-server` over JSON-RPC for the account's models. */
function fetchCodex(bin: string, timeoutMs = 20_000): Promise<ModelOption[] | null> {
  return new Promise((resolve) => {
    let done = false
    let buf = ''
    const proc = spawnCli(bin, ['app-server'], { env: childEnv(), stdio: ['pipe', 'pipe', 'ignore'] })
    const finish = (v: ModelOption[] | null) => {
      if (done) return
      done = true
      clearTimeout(timer)
      killTree(proc.child)
      resolve(v)
    }
    const timer = setTimeout(() => finish(null), timeoutMs)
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
          send({ method: 'model/list', id: 2, params: { limit: 50, includeHidden: false } })
        } else if (msg.id === 2) {
          const list = msg.result?.data
          finish(Array.isArray(list) ? parseCodexModels(list) : null)
        }
      }
    })
    send({ method: 'initialize', id: 1, params: { clientInfo: { name: 'worky', title: 'Worky', version: '0.2.0' } } })
  })
}

const EFFORT_WORD: Record<string, EffortLevel> = { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' }

/** Parse `agy models` ("gemini-4-neon-high   Gemini 4 Neon (High)") into one option per model. */
export function parseAgyModels(out: string): ModelOption[] {
  const groups = new Map<string, ModelOption>()
  for (const raw of out.split(/\r?\n/)) {
    const m = raw.match(/^\s*([a-z0-9][\w.-]*)\s{2,}(.+?)\s*$/i)
    if (!m) continue
    const [, slug, name] = m
    const paren = name.match(/^(.*?)\s*\(([^)]+)\)\s*$/)
    const effort = paren ? EFFORT_WORD[paren[2].trim().toLowerCase()] : undefined
    if (effort && slug.toLowerCase().endsWith('-' + effort)) {
      const base = slug.slice(0, -(effort.length + 1))
      const g = groups.get(base) ?? { id: base, label: paren![1].trim(), efforts: [], variants: {} }
      g.efforts = sortEfforts([...g.efforts, effort])
      g.variants![effort] = slug
      groups.set(base, g)
    } else if (!groups.has(slug)) {
      groups.set(slug, { id: slug, label: name.trim(), efforts: [], description: 'Sets its own reasoning effort' })
    }
  }
  const models = [...groups.values()]
  for (const g of models) if (g.efforts.length) g.defaultEffort = g.efforts.includes('medium') ? 'medium' : g.efforts.at(-1)
  return models.length ? [{ id: '', label: 'Default', description: 'Your Antigravity default model', efforts: ['low', 'medium', 'high'], isDefault: true }, ...models] : []
}

/** Parse `opencode models` ("anthropic/claude-sonnet-5-5") into options; effort only on CLIs with --variant. */
export function parseOpenCodeModels(out: string, efforts: EffortLevel[]): ModelOption[] {
  const ids = [...new Set(out.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[\w.-]+\/[\w.:@/-]+$/.test(l)))].slice(0, 80)
  if (!ids.length) return []
  return [
    { id: '', label: 'Default', description: 'The model in your OpenCode config', efforts, isDefault: true },
    ...ids.map((id) => ({ id, label: id.slice(id.indexOf('/') + 1), description: id.slice(0, id.indexOf('/')), efforts }))
  ]
}

const cache = new Map<ProviderId, ProviderModels>()
const TTL = 60 * 60 * 1000

async function fetchFor(id: ProviderId): Promise<ProviderModels | null> {
  const status = await ensureStatus(id)
  if (!status.installed || !status.path) return null
  const now = Date.now()
  const pack = (models: ModelOption[], source: ProviderModels['source']): ProviderModels => ({ provider: id, models, source, fetchedAt: now })
  switch (id) {
    case 'claude':
      return pack(CLAUDE_CATALOG, 'catalog')
    case 'codex': {
      const live = await fetchCodex(status.path)
      return live?.length ? pack(live, 'cli') : pack(CODEX_FALLBACK, 'catalog')
    }
    case 'agy': {
      const res = await probe(status.path, ['models'], 20_000)
      const live = res.ok ? parseAgyModels(res.out) : []
      return live.length ? pack(live, 'cli') : pack(DEFAULT_ONLY(['low', 'medium', 'high'], 'Your Antigravity default model'), 'catalog')
    }
    case 'opencode': {
      const efforts: EffortLevel[] = status.flags?.includes('--variant') ? ['medium', 'high', 'max'] : []
      const res = await probe(status.path, ['models'], 20_000)
      const live = res.ok ? parseOpenCodeModels(res.out, efforts) : []
      return live.length ? pack(live, 'cli') : pack(DEFAULT_ONLY(efforts, 'The model in your OpenCode config'), 'catalog')
    }
  }
}

export async function listModels(force = false): Promise<ProviderModels[]> {
  const out = await Promise.all(
    PROVIDER_IDS.map(async (id) => {
      const hit = cache.get(id)
      if (hit && !force && Date.now() - hit.fetchedAt < TTL) return hit
      const fresh = await fetchFor(id).catch(() => null)
      if (fresh) cache.set(id, fresh)
      return fresh
    })
  )
  return out.filter((m): m is ProviderModels => Boolean(m))
}

export function modelOption(provider: ProviderId, id: string): ModelOption | undefined {
  return cache.get(provider)?.models.find((m) => m.id === id)
}

/** Efforts a provider/model accepts: the model's list when known, else the agent's documented range. */
export function effortsFor(provider: ProviderId, model: string): EffortLevel[] {
  return modelOption(provider, model)?.efforts ?? PROVIDERS[provider].efforts
}

/**
 * What to pass to the CLI for a run: the --model value and whether to send --effort.
 * Antigravity encodes effort in the model id, so its variant id replaces --effort.
 */
export function resolveRunModel(provider: ProviderId, model: string, effort: EffortLevel): { model?: string; label?: string; passEffort: boolean } {
  const opt = modelOption(provider, model)
  if (!opt) return { model: model || undefined, passEffort: true }
  const label = opt.id ? opt.label : undefined
  if (opt.variants && opt.variants[effort]) return { model: opt.variants[effort], label, passEffort: false }
  return { model: opt.id || undefined, label, passEffort: opt.efforts.length > 0 }
}

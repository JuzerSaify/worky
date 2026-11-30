import { PROVIDERS } from '@shared/providers'
import { EFFORT_LEVELS, PROVIDER_IDS, type EffortLevel, type ModelOption, type ProviderId, type ProviderModels } from '@shared/types'
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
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

const EFFORT_ALIASES: Record<string, EffortLevel> = {
  minimal: 'low',
  low: 'low',
  medium: 'medium',
  med: 'medium',
  high: 'high',
  xhigh: 'xhigh',
  'x-high': 'xhigh',
  x_high: 'xhigh',
  extrahigh: 'xhigh',
  'extra-high': 'xhigh',
  extra_high: 'xhigh',
  max: 'max',
  maximum: 'max'
}

/** One effort from a CLI's model metadata: "high", "xHigh", "extra_high", { reasoningEffort: "low" }… */
export function toEffort(v: unknown): EffortLevel | undefined {
  const raw = typeof v === 'string' ? v : v && typeof v === 'object' ? ((v as any).reasoningEffort ?? (v as any).effort ?? (v as any).value ?? (v as any).id) : undefined
  return typeof raw === 'string' ? EFFORT_ALIASES[raw.trim().toLowerCase().replace(/\s+/g, '')] : undefined
}

/** Parse `codex app-server` model/list results into model options. */
export function parseCodexModels(data: any[]): ModelOption[] {
  const models: ModelOption[] = data
    .filter((m) => m && !m.hidden && (m.model ?? m.id))
    .map((m) => {
      const listed = m.supportedReasoningEfforts ?? m.reasoningEfforts ?? m.supported_reasoning_efforts ?? []
      const efforts = sortEfforts([...new Set((Array.isArray(listed) ? listed : []).map(toEffort).filter(isEffort))])
      const def = toEffort(m.defaultReasoningEffort ?? m.default_reasoning_effort)
      return {
        id: String(m.model ?? m.id),
        label: String(m.displayName ?? m.display_name ?? m.model ?? m.id),
        description: typeof m.description === 'string' ? m.description : undefined,
        // Codex takes model_reasoning_effort for every model; an unlisted range means "the usual one".
        efforts: efforts.length ? efforts : PROVIDERS.codex.efforts,
        defaultEffort: def,
        isDefault: Boolean(m.isDefault ?? m.is_default)
      }
    })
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
          const r = msg.result
          const list = r?.data ?? r?.models ?? r?.items ?? (Array.isArray(r) ? r : null)
          finish(Array.isArray(list) ? parseCodexModels(list) : null)
        }
      }
    })
    send({ method: 'initialize', id: 1, params: { clientInfo: { name: 'worky', title: 'Worky', version: '0.2.0' } } })
  })
}

const EFFORT_WORD: Record<string, EffortLevel> = { low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', max: 'max' }

/**
 * Parse `agy models` ("gemini-4-neon-high   Gemini 4 Neon (High)") into one option per model.
 * Models without effort variants take `--effort` when the installed CLI has it (flagEfforts).
 */
export function parseAgyModels(out: string, flagEfforts: EffortLevel[] = []): ModelOption[] {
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
      groups.set(slug, flagEfforts.length ? { id: slug, label: name.trim(), efforts: flagEfforts, defaultEffort: 'medium' } : { id: slug, label: name.trim(), efforts: [], effortNote: 'This model sets its own reasoning effort.' })
    }
  }
  const models = [...groups.values()]
  for (const g of models) if (g.efforts.length) g.defaultEffort = g.efforts.includes('medium') ? 'medium' : g.efforts.at(-1)
  return models.length ? [{ id: '', label: 'Default', description: 'Your Antigravity default model', efforts: flagEfforts.length ? flagEfforts : ['low', 'medium', 'high'], isDefault: true }, ...models] : []
}

/** OpenCode effort: v1 takes --variant; v2 takes a "#variant" suffix on the model id. */
export const OPENCODE_EFFORTS: EffortLevel[] = ['low', 'medium', 'high', 'max']

/** Parse `opencode models` ("anthropic/claude-sonnet-5-5") into options. */
export function parseOpenCodeModels(out: string, efforts: EffortLevel[], defaultModel?: string): ModelOption[] {
  const ids = [...new Set(out.split(/\r?\n/).map((l) => l.trim()).filter((l) => /^[\w.-]+\/[\w.:@/-]+$/.test(l)))].slice(0, 80)
  if (!ids.length) return []
  return [openCodeDefault(efforts, defaultModel), ...ids.map((id) => ({ id, label: id.slice(id.indexOf('/') + 1), description: id.slice(0, id.indexOf('/')), efforts }))]
}

function openCodeDefault(efforts: EffortLevel[], defaultModel?: string): ModelOption {
  if (defaultModel) return { id: '', label: 'Default', description: `Uses ${defaultModel}`, efforts, isDefault: true, baseModel: defaultModel }
  // Without a configured default there is no model id to put the effort variant on.
  return { id: '', label: 'Default', description: 'The model in your OpenCode config', efforts: [], isDefault: true, effortNote: 'Pick a specific OpenCode model to choose its effort.' }
}

/** Remove line and block comments and trailing commas so an opencode.jsonc file parses as JSON. */
export function stripJsonc(text: string): string {
  let out = ''
  let inString = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (inString) {
      out += c
      if (c === '\\') out += text[++i] ?? ''
      else if (c === '"') inString = false
    } else if (c === '"') {
      inString = true
      out += c
    } else if (c === '/' && text[i + 1] === '/') {
      while (i < text.length && text[i] !== '\n') i++
      out += '\n'
    } else if (c === '/' && text[i + 1] === '*') {
      i += 2
      while (i < text.length && !(text[i] === '*' && text[i + 1] === '/')) i++
      i++
    } else out += c
  }
  return out.replace(/,(\s*[}\]])/g, '$1')
}

/** The default model in the user's global OpenCode config, if one is set. */
export function openCodeConfiguredModel(): string | undefined {
  const dirs = [process.env.XDG_CONFIG_HOME, join(homedir(), '.config')].filter(Boolean) as string[]
  for (const dir of dirs) {
    for (const name of ['opencode.jsonc', 'opencode.json']) {
      try {
        const cfg = JSON.parse(stripJsonc(readFileSync(join(dir, 'opencode', name), 'utf8')))
        const m = cfg?.model
        if (typeof m === 'string' && m.includes('/')) return m.split('#')[0]
        if (m && typeof m === 'object' && m.providerID && m.model) return `${m.providerID}/${m.model}`
      } catch {
        /* not there */
      }
    }
  }
  return undefined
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
      const flagEfforts: EffortLevel[] = !status.flags || status.flags.includes('--effort') ? ['low', 'medium', 'high'] : []
      const res = await probe(status.path, ['models'], 20_000)
      const live = res.ok ? parseAgyModels(res.out, flagEfforts) : []
      return live.length ? pack(live, 'cli') : pack(DEFAULT_ONLY(['low', 'medium', 'high'], 'Your Antigravity default model'), 'catalog')
    }
    case 'opencode': {
      const configured = openCodeConfiguredModel()
      const res = await probe(status.path, ['models'], 20_000)
      const live = res.ok ? parseOpenCodeModels(res.out, OPENCODE_EFFORTS, configured) : []
      return live.length ? pack(live, 'cli') : pack([openCodeDefault(OPENCODE_EFFORTS, configured)], 'catalog')
    }
  }
}

const inflight = new Map<ProviderId, Promise<ProviderModels | null>>()

function refresh(id: ProviderId): Promise<ProviderModels | null> {
  const running = inflight.get(id)
  if (running) return running
  const p = fetchFor(id)
    .catch(() => null)
    .then((fresh) => {
      if (fresh) cache.set(id, fresh)
      inflight.delete(id)
      return fresh
    })
  inflight.set(id, p)
  return p
}

/**
 * Models for every installed agent. Cached lists are returned at once, even when older than the
 * TTL (they're refreshed in the background), so a run never waits on a CLI's model listing.
 */
export async function listModels(force = false): Promise<ProviderModels[]> {
  const out = await Promise.all(
    PROVIDER_IDS.map(async (id) => {
      const hit = cache.get(id)
      if (hit && !force) {
        if (Date.now() - hit.fetchedAt > TTL) void refresh(id)
        return hit
      }
      return refresh(id)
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
 *  - Antigravity encodes effort in the model id, so its variant id replaces --effort.
 *  - OpenCode v2 selects effort with a "#variant" suffix (v1 had a --variant flag).
 */
export function resolveRunModel(
  provider: ProviderId,
  model: string,
  effort: EffortLevel,
  opts: { flags?: string[]; noVariant?: boolean } = {}
): { model?: string; label?: string; passEffort: boolean } {
  const opt = modelOption(provider, model)
  const label = opt?.id ? opt.label : undefined
  if (provider === 'opencode' && !opts.flags?.includes('--variant') && opts.flags) {
    const base = opt ? opt.id || opt.baseModel : model || undefined
    const canVary = Boolean(base) && !opts.noVariant && (opt ? opt.efforts.length > 0 : true)
    return { model: base ? (canVary ? `${base}#${effort}` : base) : undefined, label, passEffort: false }
  }
  if (!opt) return { model: model || undefined, passEffort: true }
  if (opt.variants && opt.variants[effort]) return { model: opt.variants[effort], label, passEffort: false }
  return { model: opt.id || undefined, label, passEffort: opt.efforts.length > 0 }
}

/** Whether a failed OpenCode run was rejected for a "#variant" the model doesn't have. */
export function isVariantError(text: string): boolean {
  return /variant/i.test(text) && /(unknown|not found|invalid|unsupported|resolution|unavailable|no such|does not)/i.test(text)
}

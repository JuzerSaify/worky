import { PROVIDERS } from '@shared/providers'
import { getSettings } from '../settings'
import { cachedLocalServers, localServers } from '../local'
import { localModelOptions, localOption, parseLocalModelId } from '@shared/local'
import { listDeepSeekModels } from '../deepseek/api'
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

const EFFORT_WORD: Record<string, EffortLevel> = { minimal: 'low', low: 'low', medium: 'medium', high: 'high', xhigh: 'xhigh', 'x-high': 'xhigh', 'extra high': 'xhigh', extra: 'xhigh', max: 'max' }
const SLUG_EFFORT = /-(minimal|low|medium|high|xhigh|max)$/i
const AGY_ID = /^[a-z0-9][\w.:/-]*$/i
const UPPER_WORDS = new Set(['gpt', 'oss', 'ai', 'llm'])

/** "gemini-3.1-pro" → "Gemini 3.1 Pro", "claude-opus-4-6" → "Claude Opus 4.6". */
function prettyModel(id: string): string {
  const words: string[] = []
  for (const part of id.split(/[-_]/).filter(Boolean)) {
    const prev = words.at(-1)
    if (/^\d+$/.test(part) && prev && /^\d+(\.\d+)*$/.test(prev)) words[words.length - 1] = `${prev}.${part}`
    else words.push(UPPER_WORDS.has(part.toLowerCase()) ? part.toUpperCase() : part.charAt(0).toUpperCase() + part.slice(1))
  }
  return words.join(' ')
}

/** One row of `agy models`: id, display name and the note after "·", or null for a status line. */
function agyRow(raw: string): { id: string; name: string; note?: string } | null {
  const line = raw.replace(/^\s*(?:[-*•>]|\d+\.)\s+/, '').trimEnd()
  if (!line.trim()) return null
  let id: string
  let rest = ''
  const tab = line.indexOf('\t')
  const cols = line.match(/^\s*(\S+)\s{2,}(.+)$/)
  if (tab > 0) [id, rest] = [line.slice(0, tab).trim(), line.slice(tab + 1).trim()]
  else if (cols) [id, rest] = [cols[1], cols[2].trim()]
  else [id, rest] = [line.trim(), '']
  // A bare word with no digit or dash is a status line ("Models", "OK"), not a model id.
  if (!AGY_ID.test(id) || !/[\d-]/.test(id) || id.endsWith(':')) return null
  const [name, ...notes] = rest.split(/\s+[·•|]\s+/)
  return { id, name: name.trim(), note: notes.join(' · ').trim() || undefined }
}

/**
 * Parse `agy models`: an optional status line, then one "<id>\t<Display name> · <note>" row per model
 * ("gemini-3.1-pro-high\tGemini 3.1 Pro (High) · Advanced reasoning"). Older CLIs print bare ids or
 * pad the columns with spaces. Effort variants of one model (gemini-4-neon-low … -xhigh) become one
 * option whose variants pick the id to run. Models without variants take `--effort` when the
 * installed CLI has it (flagEfforts); the Orchestrator sets its own.
 */
export function parseAgyModels(out: string, flagEfforts: EffortLevel[] = []): ModelOption[] {
  const groups = new Map<string, ModelOption>()
  const single = (id: string, label: string, note?: string): ModelOption =>
    /orchestrator/i.test(id + label)
      ? { id, label, description: note, efforts: [], effortNote: 'The planner sets its own reasoning effort.' }
      : flagEfforts.length
        ? { id, label, description: note, efforts: flagEfforts, defaultEffort: 'medium' }
        : { id, label, description: note, efforts: [], effortNote: 'This model sets its own reasoning effort.' }
  for (const raw of out.split(/\r?\n/)) {
    const row = agyRow(raw)
    if (!row) continue
    const paren = row.name.match(/^(.*?)\s*\(([^)]+)\)\s*$/)
    const slugEffort = row.id.match(SLUG_EFFORT)
    const effort = slugEffort ? EFFORT_WORD[slugEffort[1].toLowerCase()] : undefined
    if (effort) {
      const base = row.id.slice(0, -slugEffort![0].length)
      const named = paren && EFFORT_WORD[paren[2].trim().toLowerCase()] ? paren[1].trim() : row.name
      const g = groups.get(base) ?? { id: base, label: named || prettyModel(base), description: row.note, efforts: [], variants: {} }
      if (!g.efforts.includes(effort)) g.efforts = sortEfforts([...g.efforts, effort])
      g.variants![effort] = row.id
      groups.set(base, g)
    } else if (!groups.has(row.id)) {
      groups.set(row.id, single(row.id, row.name || prettyModel(row.id), row.note))
    }
  }
  const models = [...groups.values()].map((g) => {
    if (!g.variants) return g
    const efforts = Object.keys(g.variants) as EffortLevel[]
    // One fixed variant ("gpt-oss-120b-medium") is a model with a set effort, not a choice.
    if (efforts.length === 1) return { id: g.variants[efforts[0]]!, label: g.label, description: g.description, efforts: [], effortNote: `Runs at ${efforts[0]} effort.` }
    return { ...g, defaultEffort: g.efforts.includes('medium') ? 'medium' : g.efforts.at(-1) }
  })
  return models.length ? [{ id: '', label: 'Default', description: 'Your Antigravity default model', efforts: flagEfforts.length ? flagEfforts : ['low', 'medium', 'high'], isDefault: true }, ...models] : []
}

/** Used only when `agy models` can't be asked: the line-up in the Antigravity model docs. */
export const AGY_FALLBACK: ModelOption[] = [
  ...parseAgyModels(
    [
      ...['low', 'medium', 'high', 'xhigh'].map((e) => `gemini-4-neon-${e}\tGemini 4 Neon · Deepest reasoning`),
      ...['low', 'medium', 'high'].map((e) => `gemini-4-carbon-${e}\tGemini 4 Carbon · Balanced`),
      ...['low', 'medium', 'high', 'xhigh'].map((e) => `gemini-4-hydrogen-${e}\tGemini 4 Hydrogen · Fast, on every plan`),
      ...['low', 'medium', 'high'].map((e) => `gemini-3.7-flash-${e}\tGemini 3.7 Flash`),
      ...['low', 'high'].map((e) => `gemini-3.1-pro-${e}\tGemini 3.1 Pro`)
    ].join('\n'),
    ['low', 'medium', 'high']
  ),
  // The CLI takes the Orchestrator by its display name (agy --model "Orchestrator (Neon)").
  ...['Neon', 'Carbon'].map((p) => ({ id: `Orchestrator (${p})`, label: `Orchestrator (${p})`, description: `Plans with ${p}, builds with Hydrogen`, efforts: [], effortNote: 'The planner sets its own reasoning effort.' }))
]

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

/**
 * DeepSeek: "Auto" picks the chat model for everyday effort and the reasoning model for high
 * effort. The live list (GET /models) adds any model the account has.
 */
export const DEEPSEEK_CATALOG: ModelOption[] = [
  {
    id: '',
    label: 'Auto',
    description: 'Chat for everyday work, reasoning for hard problems',
    efforts: ['low', 'medium', 'high'],
    defaultEffort: 'medium',
    isDefault: true,
    variants: { low: 'deepseek-chat', medium: 'deepseek-chat', high: 'deepseek-reasoner' }
  },
  { id: 'deepseek-chat', label: 'DeepSeek Chat', description: 'Fast and inexpensive, calls tools', efforts: [], effortNote: 'Uses its own effort' },
  { id: 'deepseek-reasoner', label: 'DeepSeek Reasoner', description: 'Thinks step by step before it answers', efforts: [], effortNote: 'Always reasons' }
]

export function deepSeekModels(live: string[]): ModelOption[] {
  const known = new Set(DEEPSEEK_CATALOG.map((m) => m.id))
  const extra = live
    .filter((id) => !known.has(id))
    .map((id) => ({ id, label: id.replace(/^deepseek-/, 'DeepSeek ').replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()), efforts: [], effortNote: 'Uses its own effort' }))
  return [...DEEPSEEK_CATALOG, ...extra]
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
      const res = await probe(status.path, ['models'], 30_000)
      // Parse even on a non-zero exit: agy can print the list and then complain about something else.
      const live = parseAgyModels(res.out, flagEfforts)
      if (live.length > 1) return pack(live, 'cli')
      console.warn(`[models] agy models gave no models (ok=${res.ok}): ${res.out.slice(0, 400)}`)
      return pack(AGY_FALLBACK, 'catalog')
    }
    case 'deepseek': {
      const live = await listDeepSeekModels().catch(() => [] as string[])
      return pack(deepSeekModels(live), live.length ? 'cli' : 'catalog')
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
  const [cloud, servers] = await Promise.all([listCloudModels(force), localServers(getSettings().local, force).catch(() => [])])
  // Models on this computer join the menus of the agents that can run them.
  return cloud.map((m) => {
    const local = localModelOptions(servers, m.provider)
    return local.length ? { ...m, models: [...m.models, ...local] } : m
  })
}

async function listCloudModels(force: boolean): Promise<ProviderModels[]> {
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
  const local = parseLocalModelId(id)
  if (local) {
    const known = cachedLocalServers()
      .find((s) => s.server === local.server)
      ?.models.find((m) => m.name === local.name)
    return localOption(known ?? { id, name: local.name, server: local.server })
  }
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
  // A model on this computer: the adapter points the agent at the local server; effort doesn't apply.
  const local = parseLocalModelId(model)
  if (local) return { model, label: local.name, passEffort: false }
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

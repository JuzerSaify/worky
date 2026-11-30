import type { ModelOption, ProviderId } from './types'
import { versionAtLeast } from './usage'

/**
 * Local models: Ollama and LM Studio running on the person's computer. Worky runs them through
 * the agents that support local providers, so they keep the agent's tools (files, commands,
 * browser, connectors):
 *  - OpenCode: an OpenAI-compatible provider passed in OPENCODE_CONFIG_CONTENT
 *  - Codex: `codex exec --oss --local-provider ollama|lmstudio -m <model>`
 *  - Claude Code: Ollama's Anthropic-compatible API (Ollama 0.14+), via ANTHROPIC_BASE_URL
 */

export type LocalServerId = 'ollama' | 'lmstudio'

export interface LocalModel {
  /** "local:ollama:qwen3-coder:30b" — what a model setting holds. */
  id: string
  server: LocalServerId
  /** The name the server knows it by ("qwen3-coder:30b"). */
  name: string
  /** Bytes on disk, when known. */
  size?: number
  /** "30.5B", "8B". */
  params?: string
  quant?: string
  /** Supports tool calls. Agents can't run a model without them. Undefined = unknown. */
  tools?: boolean
  /** Reads images. */
  vision?: boolean
  /** Longest context the model accepts, in tokens. */
  context?: number
}

export interface LocalServer {
  server: LocalServerId
  url: string
  running: boolean
  version?: string
  models: LocalModel[]
  error?: string
}

export const LOCAL_LABEL: Record<LocalServerId, string> = { ollama: 'Ollama', lmstudio: 'LM Studio' }
export const OLLAMA_ANTHROPIC_MIN = '0.14.0'

export const localModelId = (server: LocalServerId, name: string) => `local:${server}:${name}`

export function parseLocalModelId(id: string | undefined): { server: LocalServerId; name: string } | null {
  const m = id?.match(/^local:(ollama|lmstudio):(.+)$/)
  return m ? { server: m[1] as LocalServerId, name: m[2] } : null
}

/** Agents that can run a model from this server. */
export function agentsForServer(server: LocalServer): ProviderId[] {
  if (!server.running) return []
  if (server.server === 'lmstudio') return ['opencode', 'codex']
  return versionAtLeast(server.version, OLLAMA_ANTHROPIC_MIN) ? ['opencode', 'codex', 'claude'] : ['opencode', 'codex']
}

const isEmbedding = (name: string) => /embed|bge-|nomic-embed|minilm|rerank/i.test(name)

/** Ollama `GET /api/tags`. */
export function parseOllamaTags(json: any): LocalModel[] {
  const list = Array.isArray(json?.models) ? json.models : []
  return list
    .filter((m: any) => typeof m?.name === 'string' && !isEmbedding(m.name) && !(m.details?.family ?? '').match(/bert/i))
    .map((m: any) => ({
      id: localModelId('ollama', m.name),
      server: 'ollama' as const,
      name: m.name,
      size: typeof m.size === 'number' ? m.size : undefined,
      params: m.details?.parameter_size || undefined,
      quant: m.details?.quantization_level || undefined
    }))
}

/** Ollama `POST /api/show`: what the model can do (Ollama 0.6+ lists capabilities). */
export function parseOllamaShow(json: any): Pick<LocalModel, 'tools' | 'vision' | 'context'> {
  const caps: string[] = Array.isArray(json?.capabilities) ? json.capabilities : []
  const info = json?.model_info ?? {}
  const ctxKey = Object.keys(info).find((k) => k.endsWith('.context_length'))
  return {
    tools: caps.length ? caps.includes('tools') : undefined,
    vision: caps.length ? caps.includes('vision') : undefined,
    context: ctxKey && typeof info[ctxKey] === 'number' ? info[ctxKey] : undefined
  }
}

/** LM Studio `GET /v1/models` (OpenAI-style) or `/api/v0/models` (with type, quantization and capabilities). */
export function parseLmStudioModels(json: any): LocalModel[] {
  const list = Array.isArray(json?.data) ? json.data : []
  return list
    .filter((m: any) => typeof m?.id === 'string' && m.type !== 'embeddings' && !isEmbedding(m.id))
    .map((m: any) => ({
      id: localModelId('lmstudio', m.id),
      server: 'lmstudio' as const,
      name: m.id,
      quant: m.quantization || undefined,
      tools: Array.isArray(m.capabilities) ? m.capabilities.includes('tool_use') : undefined,
      vision: m.type === 'vlm' ? true : m.type === 'llm' ? false : undefined,
      context: typeof m.max_context_length === 'number' ? m.max_context_length : undefined
    }))
}

/** Local models an agent can run, as entries for its model menu. Models without tool calls are left out. */
export function localModelOptions(servers: LocalServer[], provider: ProviderId): ModelOption[] {
  return servers
    .filter((s) => agentsForServer(s).includes(provider))
    .flatMap((s) => s.models.filter((m) => m.tools !== false).map((m) => localOption(m)))
}

export function localOption(m: Pick<LocalModel, 'id' | 'name' | 'server'> & Partial<LocalModel>): ModelOption {
  return {
    id: m.id,
    label: m.name,
    description: localDetail(m as LocalModel),
    efforts: [],
    effortNote: 'Local models run at their own settings.',
    local: m.server
  }
}

/** "128K" for a context length. */
export function contextLabel(tokens?: number): string | undefined {
  if (!tokens) return undefined
  return tokens >= 1000 ? `${Math.round(tokens / 1024)}K` : String(tokens)
}

/** Agents that can run local models, best first: OpenCode speaks to them natively and stays lightest. */
export const LOCAL_AGENT_ORDER: ProviderId[] = ['opencode', 'codex', 'claude']

/** "18 GB", "4.7 GB". */
export function sizeLabel(bytes?: number): string | undefined {
  if (!bytes) return undefined
  const gb = bytes / 1e9
  return gb >= 10 ? `${Math.round(gb)} GB` : `${gb.toFixed(1)} GB`
}

/** One line for a model menu: "Ollama · 30.5B · Q4_K_M". */
export function localDetail(m: LocalModel): string {
  return [LOCAL_LABEL[m.server], m.params, m.quant ?? sizeLabel(m.size)].filter(Boolean).join(' · ')
}

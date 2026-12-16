import { getSettings } from '../settings'
import { parseBalance, type Balance } from '@shared/balance'
import { getDeepSeekKey } from './key'
import { apiModel, type Thinking } from '@shared/models'

/**
 * A small client for DeepSeek's OpenAI-compatible Chat Completions API: streaming with tool
 * calls and reasoning, a model list, and one-shot JSON answers for Worky's own features.
 */

export interface ToolCallOut {
  id: string
  type: 'function'
  function: { name: string; arguments: string }
}

/** A part of a user message: text, or an image DeepSeek Flash can see (base64 data URL; detail low is 512×512). */
export type ContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string; detail?: 'low' | 'original' } }

export type ChatMessage =
  | { role: 'system'; content: string }
  | { role: 'user'; content: string | ContentPart[] }
  | { role: 'assistant'; content: string | null; tool_calls?: ToolCallOut[]; reasoning_content?: string }
  | { role: 'tool'; tool_call_id: string; content: string }

export interface ToolSpec {
  type: 'function'
  function: { name: string; description: string; parameters: Record<string, unknown> }
}

export interface StreamResult {
  content: string
  reasoning: string
  toolCalls: ToolCallOut[]
  finish: string | null
  usage?: { prompt_tokens?: number; completion_tokens?: number; prompt_cache_hit_tokens?: number }
}

export class DeepSeekError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly kind: 'auth' | 'balance' | 'rate' | 'server' | 'bad_request' | 'network'
  ) {
    super(message)
  }
}

export function baseUrl(): string {
  return (getSettings().deepseek?.baseUrl || 'https://api.deepseek.com').replace(/\/+$/, '')
}

/**
 * DeepSeek's thinking switch (thinking mode is on by default, at high effort). Thinking ignores
 * temperature, so it's only sent with thinking off.
 */
export function thinkingParams(thinking: Thinking | undefined, temperature?: number): Record<string, unknown> {
  if (!thinking || thinking === 'off') return { thinking: { type: 'disabled' }, ...(temperature !== undefined ? { temperature } : {}) }
  return { thinking: { type: 'enabled' }, reasoning_effort: thinking }
}

function headers(key: string): Record<string, string> {
  return { authorization: `Bearer ${key}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
}

function requireKey(): string {
  const key = getDeepSeekKey()
  if (!key) throw new DeepSeekError('No DeepSeek API key is saved. Add one in Settings → Agent.', 401, 'auth')
  return key
}

async function failure(r: Response): Promise<DeepSeekError> {
  let detail = ''
  try {
    const j = (await r.json()) as { error?: { message?: string } }
    detail = j.error?.message ?? ''
  } catch {
    /* not JSON */
  }
  const msg = (base: string) => (detail ? `${base} (${detail})` : base)
  switch (r.status) {
    case 401:
      return new DeepSeekError(msg('DeepSeek didn’t accept the API key. Check it in Settings → Agent.'), 401, 'auth')
    case 402:
      return new DeepSeekError(msg('Your DeepSeek balance is empty. Top up at platform.deepseek.com.'), 402, 'balance')
    case 429:
      return new DeepSeekError(msg('DeepSeek is rate limiting requests right now.'), 429, 'rate')
    case 400:
    case 422:
      return new DeepSeekError(msg('DeepSeek rejected the request.'), r.status, 'bad_request')
    default:
      return new DeepSeekError(msg(`DeepSeek answered ${r.status}.`), r.status, 'server')
  }
}

/** Models the account can use (GET /models). */
export async function listDeepSeekModels(key = getDeepSeekKey()): Promise<string[]> {
  if (!key) return []
  const r = await fetch(`${baseUrl()}/models`, { headers: headers(key), signal: AbortSignal.timeout(10_000) })
  if (!r.ok) throw await failure(r)
  const j = (await r.json()) as { data?: Array<{ id?: string }> }
  return (j.data ?? []).map((m) => String(m.id ?? '')).filter(Boolean)
}

/** The account's balance (GET /user/balance), or null when DeepSeek doesn't say. Throws a DeepSeekError. */
export async function getBalance(key = getDeepSeekKey()): Promise<Balance | null> {
  if (!key) return null
  let r: Response
  try {
    r = await fetch(`${baseUrl()}/user/balance`, { headers: headers(key), signal: AbortSignal.timeout(10_000) })
  } catch (err) {
    throw new DeepSeekError(`Couldn’t reach DeepSeek: ${(err as Error).message}`, 0, 'network')
  }
  if (!r.ok) throw await failure(r)
  return parseBalance(await r.json().catch(() => null))
}

/** Checks a key by listing models: resolves with the model count, or throws a DeepSeekError. */
export async function verifyKey(key: string): Promise<number> {
  try {
    return (await listDeepSeekModels(key)).length
  } catch (err) {
    if (err instanceof DeepSeekError) throw err
    throw new DeepSeekError(`Couldn’t reach DeepSeek: ${(err as Error).message}`, 0, 'network')
  }
}

/**
 * One streamed completion. Text and reasoning arrive through the callbacks as they stream. Tool
 * calls are assembled from their fragments; each is handed to `on.call` as soon as it is complete
 * (the next one starts, or the reply ends), so the agent can act on the first while the model is
 * still writing the rest. All of them are also returned at the end, with the same ids.
 */
export async function streamChat(
  body: { model: string; messages: ChatMessage[]; tools?: ToolSpec[]; tool_choice?: 'auto' | 'none'; temperature?: number; max_tokens?: number; thinking?: Thinking },
  on: { text(delta: string): void; reasoning(delta: string): void; call?(c: ToolCallOut): void },
  signal: AbortSignal
): Promise<StreamResult> {
  const key = requireKey()
  let r: Response
  try {
    r = await fetch(`${baseUrl()}/chat/completions`, {
      method: 'POST',
      headers: headers(key),
      body: JSON.stringify({
        model: apiModel(body.model),
        messages: body.messages,
        ...(body.tools?.length ? { tools: body.tools, ...(body.tool_choice ? { tool_choice: body.tool_choice } : {}) } : {}),
        ...(body.max_tokens ? { max_tokens: body.max_tokens } : {}),
        ...thinkingParams(body.thinking, body.temperature),
        stream: true,
        stream_options: { include_usage: true }
      }),
      signal
    })
  } catch (err) {
    if (signal.aborted) throw err
    throw new DeepSeekError(`Couldn’t reach DeepSeek: ${(err as Error).message}`, 0, 'network')
  }
  if (!r.ok || !r.body) throw await failure(r)

  const out: StreamResult = { content: '', reasoning: '', toolCalls: [], finish: null }
  const calls: Array<{ id: string; name: string; args: string }> = []
  const stamp = Date.now()
  const finished = (i: number): ToolCallOut => {
    const c = calls[i]
    c.id ||= `call_${stamp}_${i}`
    return { id: c.id, type: 'function', function: { name: c.name, arguments: c.args || '{}' } }
  }
  // Calls handed out so far, in order: a call is complete once a later one starts.
  let handed = 0
  const handOut = (upTo: number) => {
    for (; handed < Math.min(upTo, calls.length); handed++) if (calls[handed]?.name) on.call?.(finished(handed))
  }
  const reader = r.body.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  for (;;) {
    const { value, done } = await reader.read()
    if (done) break
    buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
    let nl: number
    while ((nl = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, nl).trim()
      buf = buf.slice(nl + 1)
      if (!line.startsWith('data:')) continue
      const data = line.slice(5).trim()
      if (!data || data === '[DONE]') continue
      let chunk: any
      try {
        chunk = JSON.parse(data)
      } catch {
        continue
      }
      if (chunk.usage) out.usage = chunk.usage
      const choice = chunk.choices?.[0]
      if (!choice) continue
      const d = choice.delta ?? {}
      if (typeof d.reasoning_content === 'string' && d.reasoning_content) {
        out.reasoning += d.reasoning_content
        on.reasoning(d.reasoning_content)
      }
      if (typeof d.content === 'string' && d.content) {
        out.content += d.content
        on.text(d.content)
      }
      for (const tc of d.tool_calls ?? []) {
        const i = typeof tc.index === 'number' ? tc.index : calls.length
        if (i > handed) handOut(i)
        calls[i] ??= { id: '', name: '', args: '' }
        if (tc.id) calls[i].id = tc.id
        if (tc.function?.name) calls[i].name += tc.function.name
        if (tc.function?.arguments) calls[i].args += tc.function.arguments
      }
      if (choice.finish_reason) {
        out.finish = choice.finish_reason
        handOut(calls.length)
      }
    }
  }
  handOut(calls.length)
  out.toolCalls = calls.flatMap((c, i) => (c?.name ? [finished(i)] : []))
  return out
}

/** A short, non-streamed answer parsed as JSON (Worky's proactive brief uses it). */
export async function completeJson<T>(model: string, system: string, user: string, timeoutMs = 30_000): Promise<T> {
  const key = requireKey()
  const r = await fetch(`${baseUrl()}/chat/completions`, {
    method: 'POST',
    headers: headers(key),
    body: JSON.stringify({
      model: apiModel(model),
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: user }
      ],
      response_format: { type: 'json_object' },
      ...thinkingParams('off', 0.7),
      max_tokens: 900
    }),
    signal: AbortSignal.timeout(timeoutMs)
  })
  if (!r.ok) throw await failure(r)
  const j = (await r.json()) as { choices?: Array<{ message?: { content?: string } }> }
  const text = j.choices?.[0]?.message?.content ?? '{}'
  return JSON.parse(text.replace(/^```(?:json)?\s*|\s*```$/g, '')) as T
}

/** One non-streamed completion (the fact-checker): returns the reply text. */
export async function complete(
  body: { model: string; messages: ChatMessage[]; temperature?: number; max_tokens?: number; json?: boolean },
  signal: AbortSignal
): Promise<{ text: string; usage?: StreamResult['usage'] }> {
  const key = requireKey()
  let r: Response
  try {
    r = await fetch(`${baseUrl()}/chat/completions`, {
      method: 'POST',
      headers: headers(key),
      body: JSON.stringify({
        model: apiModel(body.model),
        messages: body.messages,
        ...thinkingParams('off', body.temperature ?? 0),
        max_tokens: body.max_tokens ?? 800,
        ...(body.json ? { response_format: { type: 'json_object' } } : {})
      }),
      signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)])
    })
  } catch (err) {
    if (signal.aborted) throw err
    throw new DeepSeekError(`Couldn’t reach DeepSeek: ${(err as Error).message}`, 0, 'network')
  }
  if (!r.ok) throw await failure(r)
  const j = (await r.json()) as { choices?: Array<{ message?: { content?: string } }>; usage?: StreamResult['usage'] }
  return { text: j.choices?.[0]?.message?.content ?? '', usage: j.usage }
}

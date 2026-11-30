import type { LocalSettings } from '@shared/types'
import { parseLmStudioModels, parseOllamaShow, parseOllamaTags, type LocalModel, type LocalServer } from '@shared/local'

/** Ask the local model servers what they have. Quick, read-only, and cached for a few seconds. */

let cache: { at: number; key: string; servers: LocalServer[] } | null = null
const TTL = 15_000

async function getJson(url: string, timeoutMs = 1500): Promise<any> {
  const r = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) })
  if (!r.ok) throw new Error(`${r.status}`)
  return r.json()
}

const trim = (u: string) => u.replace(/\/+$/, '')

/** What each model can do (tools, vision, context). Remembered per model digest-free name + size. */
const shown = new Map<string, Pick<LocalModel, 'tools' | 'vision' | 'context'>>()

async function show(base: string, m: LocalModel): Promise<LocalModel> {
  const k = `${base}|${m.name}|${m.size ?? ''}`
  let caps = shown.get(k)
  if (!caps) {
    try {
      const r = await fetch(`${base}/api/show`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ model: m.name }),
        signal: AbortSignal.timeout(2500)
      })
      if (!r.ok) return m
      caps = parseOllamaShow(await r.json())
      shown.set(k, caps)
    } catch {
      return m
    }
  }
  return { ...m, ...caps }
}

async function ollama(url: string): Promise<LocalServer> {
  const base = trim(url)
  try {
    const [tags, version] = await Promise.all([getJson(`${base}/api/tags`), getJson(`${base}/api/version`).catch(() => null)])
    const models = await Promise.all(parseOllamaTags(tags).slice(0, 60).map((m) => show(base, m)))
    return { server: 'ollama', url: base, running: true, version: version?.version, models }
  } catch (e) {
    return { server: 'ollama', url: base, running: false, models: [], error: (e as Error).message }
  }
}

async function lmstudio(url: string): Promise<LocalServer> {
  const base = trim(url)
  try {
    const json = await getJson(`${base}/api/v0/models`).catch(() => getJson(`${base}/v1/models`))
    return { server: 'lmstudio', url: base, running: true, models: parseLmStudioModels(json) }
  } catch (e) {
    return { server: 'lmstudio', url: base, running: false, models: [], error: (e as Error).message }
  }
}

export async function localServers(settings: LocalSettings | undefined, force = false): Promise<LocalServer[]> {
  if (settings && !settings.enabled) return []
  const urls = { ollama: settings?.ollamaUrl || 'http://127.0.0.1:11434', lmstudio: settings?.lmstudioUrl || 'http://127.0.0.1:1234' }
  const key = `${urls.ollama}|${urls.lmstudio}`
  if (!force && cache && cache.key === key && Date.now() - cache.at < TTL) return cache.servers
  const servers = await Promise.all([ollama(urls.ollama), lmstudio(urls.lmstudio)])
  cache = { at: Date.now(), key, servers }
  return servers
}

/** The last known servers, without waiting (for routing). */
export function cachedLocalServers(): LocalServer[] {
  return cache?.servers ?? []
}

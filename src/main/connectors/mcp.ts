import { INIT_REQUEST, OAuthError, type Fetch } from './oauth'

/** Read one JSON-RPC response (by id) from a Streamable HTTP reply: plain JSON or an SSE stream. */
export async function readRpc(r: Response, id: number, timeoutMs = 20_000): Promise<Record<string, unknown>> {
  const type = r.headers.get('content-type') ?? ''
  if (!type.includes('text/event-stream')) {
    const j = (await r.json()) as Record<string, unknown> | Array<Record<string, unknown>>
    const msg = Array.isArray(j) ? j.find((m) => m.id === id) : j
    if (!msg) throw new Error('The server answered without a result.')
    return msg
  }
  const reader = r.body!.getReader()
  const decoder = new TextDecoder()
  let buf = ''
  const deadline = Date.now() + timeoutMs
  try {
    while (Date.now() < deadline) {
      const { value, done } = await reader.read()
      if (done) break
      buf += decoder.decode(value, { stream: true }).replace(/\r\n/g, '\n')
      let cut: number
      while ((cut = buf.indexOf('\n\n')) >= 0) {
        const event = buf.slice(0, cut)
        buf = buf.slice(cut + 2)
        const data = event
          .split('\n')
          .filter((l) => l.startsWith('data:'))
          .map((l) => l.slice(5).replace(/^ /, ''))
          .join('\n')
        if (!data) continue
        try {
          const msg = JSON.parse(data) as Record<string, unknown>
          if (msg.id === id) return msg
        } catch {
          /* not JSON: keep reading */
        }
      }
    }
  } finally {
    void reader.cancel().catch(() => {})
  }
  throw new Error('The server didn’t answer in time.')
}

export interface ServerInfo {
  server?: string
  tools: string[]
}

/**
 * Connect, list the server's tools and hang up: proof that the connector works and the number
 * people see in Settings. Throws an OAuthError('unauthorized') on 401, ('not_found') on 404/405.
 */
export async function listTools(url: string, token: string | undefined, fetchFn: Fetch): Promise<ServerInfo> {
  const base: Record<string, string> = { 'content-type': 'application/json', accept: 'application/json, text/event-stream' }
  if (token) base.authorization = `Bearer ${token}`
  const post = (body: unknown, extra: Record<string, string> = {}) => fetchFn(url, { method: 'POST', headers: { ...base, ...extra }, body: JSON.stringify(body) })

  const r1 = await post(INIT_REQUEST)
  if (r1.status === 401 || r1.status === 403) throw new OAuthError('The sign-in was not accepted.', 'unauthorized')
  if (r1.status === 404 || r1.status === 405) throw new OAuthError('No MCP server at this address.', 'not_found')
  if (!r1.ok) throw new Error(`The server answered ${r1.status}.`)
  const init = await readRpc(r1, 1)
  if (init.error) throw new Error(String((init.error as { message?: string }).message ?? 'initialize failed'))
  const result = (init.result ?? {}) as { protocolVersion?: string; serverInfo?: { name?: string; title?: string } }
  const session: Record<string, string> = {}
  const sid = r1.headers.get('mcp-session-id')
  if (sid) session['mcp-session-id'] = sid
  if (result.protocolVersion) session['mcp-protocol-version'] = result.protocolVersion

  const note = await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, session)
  void note.body?.cancel()

  const tools: string[] = []
  let cursor: string | undefined
  for (let page = 0, id = 2; page < 10; page++, id++) {
    const r = await post({ jsonrpc: '2.0', id, method: 'tools/list', params: cursor ? { cursor } : {} }, session)
    if (!r.ok) throw new Error(`Listing tools failed (${r.status}).`)
    const msg = await readRpc(r, id)
    if (msg.error) throw new Error(String((msg.error as { message?: string }).message ?? 'tools/list failed'))
    const res = (msg.result ?? {}) as { tools?: Array<{ name?: string }>; nextCursor?: string }
    for (const t of res.tools ?? []) if (t.name) tools.push(t.name)
    cursor = res.nextCursor
    if (!cursor) break
  }
  if (sid) void fetchFn(url, { method: 'DELETE', headers: { ...base, ...session } }).then((r) => r.body?.cancel(), () => {})
  return { server: result.serverInfo?.title ?? result.serverInfo?.name, tools }
}

/** Other spellings of an MCP endpoint to try when the listed one isn't there (…/sse → …/mcp, / → /mcp). */
export function endpointCandidates(url: string): string[] {
  const u = new URL(url)
  const list = [url]
  const path = u.pathname.replace(/\/+$/, '')
  if (/\/sse$/.test(path)) list.push(`${u.origin}${path.replace(/\/sse$/, '/mcp')}`)
  if (!/\/mcp$/.test(path)) list.push(`${u.origin}${path}/mcp`)
  return [...new Set(list)]
}

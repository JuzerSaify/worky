import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import type { Fetch } from './oauth'

/**
 * A loopback MCP proxy. Agents talk to http://127.0.0.1:<port>/<secret>/<connector>; Worky
 * forwards each request to the real server with a current access token, refreshing it when it
 * expires mid-run. Tokens stay in Worky, and a long run never stops on an expired sign-in.
 */

export interface ProxyTarget {
  url: string
  /** A current access token, refreshed first if it's about to expire (undefined for public servers). */
  token(): Promise<string | undefined>
  /** The server refused the token: refresh it now. Resolves to the new token, or null if sign-in is needed. */
  unauthorized(): Promise<string | null>
  /** Shown to the agent when the connector can't be used. */
  name: string
}

const PASS_UP = ['content-type', 'accept', 'mcp-session-id', 'mcp-protocol-version', 'last-event-id']
const PASS_DOWN = ['content-type', 'mcp-session-id', 'cache-control', 'mcp-protocol-version']

export interface ConnectorProxy {
  /** The URL an agent uses for a connector. */
  urlFor(id: string): string
  close(): void
}

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    req.on('data', (c: Buffer) => chunks.push(c))
    req.on('end', () => resolve(Buffer.concat(chunks)))
    req.on('error', reject)
  })
}

function rpcError(res: ServerResponse, status: number, message: string, id: unknown = null) {
  res.writeHead(status, { 'content-type': 'application/json' })
  res.end(JSON.stringify({ jsonrpc: '2.0', id, error: { code: -32001, message } }))
}

export async function startProxy(resolve: (id: string) => ProxyTarget | undefined, fetchFn: Fetch): Promise<ConnectorProxy> {
  const secret = randomBytes(16).toString('hex')

  const server: Server = createServer(async (req, res) => {
    const m = (req.url ?? '').match(/^\/([0-9a-f]{32})\/([a-z0-9_-]+)\/?(?:\?.*)?$/)
    if (!m || m[1] !== secret) return rpcError(res, 404, 'Unknown connector.')
    const target = resolve(m[2])
    if (!target) return rpcError(res, 404, `The ${m[2]} connector isn't connected in Worky.`)

    const abort = new AbortController()
    res.on('close', () => abort.abort())
    try {
      const body = req.method === 'GET' || req.method === 'HEAD' ? undefined : await readBody(req)
      const headers: Record<string, string> = { 'user-agent': 'Worky' }
      for (const h of PASS_UP) {
        const v = req.headers[h]
        if (typeof v === 'string') headers[h] = v
      }
      const send = (token: string | undefined) =>
        fetchFn(target.url, { method: req.method, headers: token ? { ...headers, authorization: `Bearer ${token}` } : headers, body, signal: abort.signal })

      const token = await target.token()
      let up = await send(token)
      if (up.status === 401 && token !== undefined) {
        void up.body?.cancel()
        const fresh = await target.unauthorized()
        if (!fresh) return rpcError(res, 401, `${target.name}'s sign-in has expired. Ask the person to reconnect ${target.name} in Worky (Connect apps, beside their profile).`)
        up = await send(fresh)
      }
      const out: Record<string, string> = {}
      for (const h of PASS_DOWN) {
        const v = up.headers.get(h)
        if (v) out[h] = v
      }
      res.writeHead(up.status, out)
      if (!up.body) return res.end()
      res.flushHeaders()
      for await (const chunk of up.body as unknown as AsyncIterable<Uint8Array>) {
        if (abort.signal.aborted) break
        res.write(chunk)
      }
      res.end()
    } catch (e) {
      if (abort.signal.aborted) return
      if (!res.headersSent) rpcError(res, 502, `Couldn't reach ${target.name}: ${(e as Error).message}`)
      else res.end()
    }
  })
  // Long-lived event streams are normal for MCP; don't let Node time them out.
  server.requestTimeout = 0
  server.headersTimeout = 60_000
  server.keepAliveTimeout = 30_000

  await new Promise<void>((ok, fail) => {
    server.once('error', fail)
    server.listen(0, '127.0.0.1', () => ok())
  })
  const port = (server.address() as AddressInfo).port
  return {
    urlFor: (id) => `http://127.0.0.1:${port}/${secret}/${id}`,
    close: () => {
      server.close()
      server.closeAllConnections?.()
    }
  }
}

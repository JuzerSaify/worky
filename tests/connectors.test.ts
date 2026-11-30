import { createHash } from 'node:crypto'
import { createServer, type IncomingMessage, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { CONNECTORS, connectorsMentioned } from '@shared/connectors'
import { DEFAULT_SETTINGS } from '@shared/types'
import { asmCandidates, authorizeUrl, discover, exchangeCode, isExpiring, listenForCallback, parseWwwAuthenticate, pkce, prmCandidates, refreshTokens, register } from '../src/main/connectors/oauth'
import { endpointCandidates, listTools } from '../src/main/connectors/mcp'
import { startProxy } from '../src/main/connectors/proxy'
import { planRun } from '../src/main/agent/router'

describe('connector catalog', () => {
  it('has at least 50 connectors with unique, safe ids and https endpoints', () => {
    expect(CONNECTORS.length).toBeGreaterThanOrEqual(50)
    expect(CONNECTORS.filter((c) => c.auth === 'oauth').length).toBeGreaterThanOrEqual(50)
    const ids = CONNECTORS.map((c) => c.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const c of CONNECTORS) {
      expect(c.id).toMatch(/^[a-z0-9_]+$/)
      expect(c.id).not.toBe('worky')
      expect(new URL(c.url).protocol).toBe('https:')
      expect(new URL(c.docs).protocol).toBe('https:')
    }
  })

  it('finds the apps a request names, but not everyday words', () => {
    const names = (t: string) => connectorsMentioned(t, CONNECTORS).map((c) => c.id)
    expect(names('Create a Linear issue for the login bug')).toContain('linear')
    expect(names('summarize the open jira tickets')).toContain('atlassian')
    expect(names('check stripe for failed payments today')).toContain('stripe')
    expect(names('close the file and draw a square')).toEqual([])
    expect(names('fix the linear regression in model.py')).toEqual([])
  })
})

describe('OAuth helpers', () => {
  it('reads the resource metadata URL and scope from WWW-Authenticate', () => {
    expect(parseWwwAuthenticate('Bearer error="invalid_token", resource_metadata="https://x.dev/.well-known/oauth-protected-resource/mcp", scope="read write"')).toEqual({
      error: 'invalid_token',
      resourceMetadata: 'https://x.dev/.well-known/oauth-protected-resource/mcp',
      scope: 'read write'
    })
    expect(parseWwwAuthenticate(null)).toEqual({})
  })

  it('looks for metadata path-first, as the spec orders it', () => {
    expect(prmCandidates('https://mcp.x.dev/v1/mcp')).toEqual(['https://mcp.x.dev/.well-known/oauth-protected-resource/v1/mcp', 'https://mcp.x.dev/.well-known/oauth-protected-resource'])
    expect(asmCandidates('https://auth.x.dev')).toEqual(['https://auth.x.dev/.well-known/oauth-authorization-server', 'https://auth.x.dev/.well-known/openid-configuration'])
    expect(asmCandidates('https://auth.x.dev/tenant')[0]).toBe('https://auth.x.dev/.well-known/oauth-authorization-server/tenant')
    expect(endpointCandidates('https://x.dev/sse')).toEqual(['https://x.dev/sse', 'https://x.dev/mcp', 'https://x.dev/sse/mcp'])
  })

  it('makes an S256 PKCE pair', () => {
    const { verifier, challenge } = pkce()
    expect(verifier).toMatch(/^[\w-]{43}$/)
    expect(challenge).toBe(createHash('sha256').update(verifier).digest('base64url'))
  })

  it('treats a token as expiring a minute early', () => {
    expect(isExpiring({ access_token: 'a', expires_at: Date.now() + 30_000 })).toBe(true)
    expect(isExpiring({ access_token: 'a', expires_at: Date.now() + 600_000 })).toBe(false)
    expect(isExpiring({ access_token: 'a' })).toBe(false)
  })
})

/** A fake service: an authorization server and an MCP server that wants a bearer token. */
function fakeService() {
  let origin = ''
  const state = { clients: new Map<string, string>(), codes: new Map<string, string>(), valid: new Set<string>(), issued: 0, refreshes: 0 }
  const body = (req: IncomingMessage) => new Promise<string>((r) => {
    let b = ''
    req.on('data', (c) => (b += c))
    req.on('end', () => r(b))
  })
  const server: Server = createServer(async (req, res) => {
    const url = new URL(req.url!, origin)
    const json = (status: number, j: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers })
      res.end(JSON.stringify(j))
    }
    if (url.pathname === '/.well-known/oauth-protected-resource/mcp') return json(200, { resource: `${origin}/mcp`, authorization_servers: [origin], scopes_supported: ['read'] })
    if (url.pathname === '/.well-known/oauth-authorization-server')
      return json(200, {
        issuer: origin,
        authorization_endpoint: `${origin}/authorize`,
        token_endpoint: `${origin}/token`,
        registration_endpoint: `${origin}/register`,
        token_endpoint_auth_methods_supported: ['none'],
        code_challenge_methods_supported: ['S256'],
        scopes_supported: ['read', 'offline_access']
      })
    if (url.pathname === '/register') {
      const reg = JSON.parse(await body(req))
      const id = `client-${state.clients.size + 1}`
      state.clients.set(id, reg.redirect_uris[0])
      return json(201, { client_id: id, token_endpoint_auth_method: 'none', redirect_uris: reg.redirect_uris })
    }
    if (url.pathname === '/authorize') {
      // The person approves in their browser: redirect back with a code bound to the PKCE challenge.
      const q = url.searchParams
      expect(q.get('resource')).toBe(`${origin}/mcp`)
      expect(q.get('scope')).toBe('read offline_access')
      const code = `code-${Math.random().toString(36).slice(2)}`
      state.codes.set(code, q.get('code_challenge')!)
      res.writeHead(302, { location: `${state.clients.get(q.get('client_id')!)}?code=${code}&state=${q.get('state')}` })
      return res.end()
    }
    if (url.pathname === '/token') {
      const p = new URLSearchParams(await body(req))
      if (p.get('grant_type') === 'authorization_code') {
        const challenge = state.codes.get(p.get('code')!)
        if (!challenge || createHash('sha256').update(p.get('code_verifier')!).digest('base64url') !== challenge) return json(400, { error: 'invalid_grant' })
      } else if (p.get('grant_type') === 'refresh_token') {
        if (p.get('refresh_token') !== 'refresh-1') return json(400, { error: 'invalid_grant' })
        state.refreshes++
      }
      const token = `token-${++state.issued}`
      state.valid.add(token)
      return json(200, { access_token: token, token_type: 'Bearer', expires_in: 3600, refresh_token: 'refresh-1' })
    }
    if (url.pathname === '/mcp') {
      const auth = req.headers.authorization?.replace(/^Bearer /, '')
      if (!auth || !state.valid.has(auth))
        return json(401, { error: 'unauthorized' }, { 'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"` })
      if (req.method === 'DELETE') {
        res.writeHead(204)
        return res.end()
      }
      const msg = JSON.parse(await body(req))
      if (msg.method === 'initialize') return json(200, { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'fake-tracker' }, capabilities: {} } }, { 'mcp-session-id': 's1' })
      if (!msg.id) {
        res.writeHead(202)
        return res.end()
      }
      if (msg.method === 'tools/list') {
        // Answer as an event stream, the way many servers do.
        res.writeHead(200, { 'content-type': 'text/event-stream' })
        res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: msg.id, result: { tools: [{ name: 'create_issue' }, { name: 'search' }] } })}\n\n`)
        return res.end()
      }
    }
    json(404, { error: 'not found' })
  })
  return {
    state,
    get origin() {
      return origin
    },
    async start() {
      await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()))
      origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    },
    stop: () => {
      server.close()
      server.closeAllConnections()
    },
    /** Invalidate every access token, as an expiry would. */
    expireAll: () => state.valid.clear()
  }
}

describe('sign-in and proxy against a fake service', () => {
  const svc = fakeService()
  beforeAll(() => svc.start())
  afterAll(() => svc.stop())

  it('discovers, registers, signs in with PKCE and lists tools', async () => {
    const d = await discover(`${svc.origin}/mcp`, fetch)
    expect(d).toMatchObject({ resource: `${svc.origin}/mcp`, scope: 'read offline_access', as: { token_endpoint: `${svc.origin}/token` } })

    const cb = await listenForCallback('state-1', 'Fake Tracker')
    expect(cb.redirectUri).toMatch(/^http:\/\/localhost:\d+\/callback$/)
    const client = await register(d!, cb.redirectUri.replace('localhost', '127.0.0.1'), fetch)
    expect(client).toMatchObject({ client_id: 'client-1', token_endpoint_auth_method: 'none' })
    const { verifier, challenge } = pkce()
    // Stand in for the browser: follow the sign-in redirect back to Worky's listener.
    const page = await fetch(authorizeUrl(d!, client, challenge, 'state-1'))
    expect(await page.text()).toContain('Fake Tracker is connected')
    const { code } = await cb.result

    const tokens = await exchangeCode(d!, client, code, verifier, fetch)
    expect(tokens).toMatchObject({ access_token: 'token-1', refresh_token: 'refresh-1' })
    expect(tokens.expires_at).toBeGreaterThan(Date.now())
    await expect(exchangeCode(d!, client, code, 'wrong-verifier', fetch)).rejects.toThrow(/invalid_grant/)

    const info = await listTools(`${svc.origin}/mcp`, tokens.access_token, fetch)
    expect(info).toEqual({ server: 'fake-tracker', tools: ['create_issue', 'search'] })
    await expect(listTools(`${svc.origin}/mcp`, 'bad-token', fetch)).rejects.toMatchObject({ code: 'unauthorized' })

    const next = await refreshTokens({ discovery: d!, client, tokens }, fetch)
    expect(next.access_token).not.toBe(tokens.access_token)
    expect(next.refresh_token).toBe('refresh-1')
  })

  it('rejects a callback with the wrong state and reports a cancelled sign-in', async () => {
    const cb = await listenForCallback('good', 'Fake')
    const bad = await fetch(`${cb.redirectUri.replace('localhost', '127.0.0.1')}?code=x&state=evil`)
    expect(bad.status).toBe(400)
    const denied = await fetch(`${cb.redirectUri.replace('localhost', '127.0.0.1')}?error=access_denied&state=good`)
    expect(await denied.text()).toContain('wasn')
    await expect(cb.result).rejects.toThrow(/cancelled/)
  })

  it('proxies agents to the service and refreshes an expired token mid-run', async () => {
    let token = 'token-1'
    svc.state.valid.add(token)
    const proxy = await startProxy(
      (id) =>
        id === 'fake'
          ? {
              url: `${svc.origin}/mcp`,
              name: 'Fake',
              token: async () => token,
              unauthorized: async () => {
                const r = await fetch(`${svc.origin}/token`, { method: 'POST', body: new URLSearchParams({ grant_type: 'refresh_token', refresh_token: 'refresh-1' }) })
                token = ((await r.json()) as { access_token: string }).access_token
                return token
              }
            }
          : undefined,
      fetch
    )
    try {
      const url = proxy.urlFor('fake')
      expect(url).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\/fake$/)
      // The agent never holds a token; the proxy adds it.
      expect((await listTools(url, undefined, fetch)).tools).toEqual(['create_issue', 'search'])

      // Let the first session's closing DELETE land before the tokens expire.
      await new Promise((r) => setTimeout(r, 50))
      svc.expireAll()
      const before = svc.state.refreshes
      expect((await listTools(url, undefined, fetch)).tools).toHaveLength(2)
      expect(svc.state.refreshes).toBe(before + 1)

      // Unknown connectors and a wrong secret are refused.
      expect((await fetch(url.replace(/fake$/, 'other'), { method: 'POST', body: '{}' })).status).toBe(404)
      expect((await fetch(url.replace(/\/[0-9a-f]{32}\//, '/' + '0'.repeat(32) + '/'), { method: 'POST', body: '{}' })).status).toBe(404)
    } finally {
      proxy.close()
    }
  })

  it('tells the agent to ask for a reconnect when the refresh is refused', async () => {
    const proxy = await startProxy(() => ({ url: `${svc.origin}/mcp`, name: 'Fake', token: async () => 'stale', unauthorized: async () => null }), fetch)
    try {
      const r = await fetch(proxy.urlFor('fake'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize' }) })
      expect(r.status).toBe(401)
      expect(((await r.json()) as { error: { message: string } }).error.message).toMatch(/reconnect Fake/)
    } finally {
      proxy.close()
    }
  })
})

describe('routing with connectors', () => {
  const req = { runId: 'r', threadId: 't', prompt: 'Create a Linear issue for this bug' }
  it('picks an agent that can use connectors when the request names one', () => {
    const settings = { ...DEFAULT_SETTINGS, defaultProvider: 'auto' as const }
    expect(planRun(req, settings, ['agy', 'codex'], [], undefined, { connectors: true })!.provider).toBe('codex')
    expect(planRun({ ...req, lastProvider: 'agy' }, settings, ['agy', 'claude'], [], undefined, { connectors: true })!.provider).toBe('claude')
  })
  it('keeps the person’s own pick', () => {
    const settings = { ...DEFAULT_SETTINGS, defaultProvider: 'agy' as const }
    expect(planRun(req, settings, ['agy', 'codex'], [], undefined, { connectors: true })!.provider).toBe('agy')
  })
})

import { createHash, randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'

/**
 * OAuth for remote MCP servers, as the MCP authorization spec describes it:
 *  1. Ask the server without a token; a 401 points at its protected-resource metadata (RFC 9728).
 *  2. That names the authorization server; read its metadata (RFC 8414 / OpenID discovery).
 *  3. Register Worky as a client on the spot (dynamic client registration, RFC 7591).
 *  4. Open the sign-in page in the person's browser with PKCE (S256) and the resource
 *     indicator (RFC 8707); the browser comes back to a one-shot loopback listener.
 *  5. Trade the code for tokens, and refresh them before they expire.
 */

export type Fetch = (input: string, init?: RequestInit) => Promise<Response>

export interface AuthServerMeta {
  issuer?: string
  authorization_endpoint: string
  token_endpoint: string
  registration_endpoint?: string
  revocation_endpoint?: string
  scopes_supported?: string[]
  token_endpoint_auth_methods_supported?: string[]
  code_challenge_methods_supported?: string[]
}

export interface Discovery {
  /** The canonical MCP server URL tokens are bound to. */
  resource: string
  /** Scopes to ask for, space separated; undefined lets the server choose. */
  scope?: string
  as: AuthServerMeta
}

export interface ClientInfo {
  client_id: string
  client_secret?: string
  token_endpoint_auth_method: 'none' | 'client_secret_post' | 'client_secret_basic'
  redirect_uri: string
}

export interface TokenSet {
  access_token: string
  refresh_token?: string
  /** Epoch ms; undefined = the server didn't say. */
  expires_at?: number
  scope?: string
}

export interface Grant {
  discovery: Discovery
  client: ClientInfo
  tokens: TokenSet
}

export class OAuthError extends Error {
  constructor(
    message: string,
    readonly code?: string
  ) {
    super(message)
  }
}

const MCP_PROTOCOL = '2025-06-18'
const JSON_HEADERS = { 'content-type': 'application/json', accept: 'application/json, text/event-stream', 'mcp-protocol-version': MCP_PROTOCOL }

export const INIT_REQUEST = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: { protocolVersion: MCP_PROTOCOL, capabilities: {}, clientInfo: { name: 'worky', title: 'Worky', version: '1.0.0' } }
}

/** Parse `WWW-Authenticate: Bearer resource_metadata="…", scope="…", error="…"`. */
export function parseWwwAuthenticate(header: string | null | undefined): { resourceMetadata?: string; scope?: string; error?: string } {
  if (!header) return {}
  const out: Record<string, string> = {}
  for (const m of header.matchAll(/([a-z_]+)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|([^\s,]+))/gi)) out[m[1].toLowerCase()] = (m[2] ?? m[3]).replace(/\\(.)/g, '$1')
  return { resourceMetadata: out.resource_metadata, scope: out.scope, error: out.error }
}

/** Where protected-resource metadata may live for an MCP URL (path-aware first). */
export function prmCandidates(mcpUrl: string): string[] {
  const u = new URL(mcpUrl)
  const path = u.pathname.replace(/\/+$/, '')
  const list = path ? [`${u.origin}/.well-known/oauth-protected-resource${path}`] : []
  list.push(`${u.origin}/.well-known/oauth-protected-resource`)
  return list
}

/** Where authorization-server metadata may live for an issuer URL. */
export function asmCandidates(issuer: string): string[] {
  const u = new URL(issuer)
  const path = u.pathname.replace(/\/+$/, '')
  if (!path) return [`${u.origin}/.well-known/oauth-authorization-server`, `${u.origin}/.well-known/openid-configuration`]
  return [
    `${u.origin}/.well-known/oauth-authorization-server${path}`,
    `${u.origin}/.well-known/openid-configuration${path}`,
    `${u.origin}${path}/.well-known/openid-configuration`,
    `${u.origin}${path}/.well-known/oauth-authorization-server`
  ]
}

async function getJson(fetchFn: Fetch, url: string): Promise<Record<string, unknown> | null> {
  try {
    const r = await fetchFn(url, { headers: { accept: 'application/json', 'mcp-protocol-version': MCP_PROTOCOL } })
    if (!r.ok) return null
    const j = await r.json()
    return j && typeof j === 'object' ? (j as Record<string, unknown>) : null
  } catch {
    return null
  }
}

/**
 * Find how to sign in to an MCP server. Returns null when the server answers without a token
 * (a public server), or throws when it needs sign-in Worky can't do on its own.
 */
export async function discover(mcpUrl: string, fetchFn: Fetch, requireAuth = false): Promise<Discovery | null> {
  let challenge: ReturnType<typeof parseWwwAuthenticate> = {}
  try {
    const r = await fetchFn(mcpUrl, { method: 'POST', headers: JSON_HEADERS, body: JSON.stringify(INIT_REQUEST) })
    // A server that answers without a token is public, unless the catalog says it signs people in
    // (some only ask for a token after initialize).
    if (r.status !== 401 && r.status !== 403 && r.ok && !requireAuth) {
      void r.body?.cancel()
      return null
    }
    challenge = parseWwwAuthenticate(r.headers.get('www-authenticate'))
    void r.body?.cancel()
  } catch (e) {
    throw new OAuthError(`Couldn't reach ${new URL(mcpUrl).host}: ${(e as Error).message}`, 'unreachable')
  }

  let prm: Record<string, unknown> | null = null
  for (const url of challenge.resourceMetadata ? [challenge.resourceMetadata, ...prmCandidates(mcpUrl)] : prmCandidates(mcpUrl)) {
    prm = await getJson(fetchFn, url)
    if (prm && Array.isArray(prm.authorization_servers)) break
    prm = null
  }
  // Servers from before RFC 9728 act as their own authorization server.
  const issuer = (prm?.authorization_servers as string[] | undefined)?.[0] ?? new URL(mcpUrl).origin
  let as: AuthServerMeta | null = null
  for (const url of asmCandidates(issuer)) {
    const j = await getJson(fetchFn, url)
    if (j && typeof j.authorization_endpoint === 'string' && typeof j.token_endpoint === 'string') {
      as = j as unknown as AuthServerMeta
      break
    }
  }
  if (!as && !prm) {
    const o = new URL(mcpUrl).origin
    as = { authorization_endpoint: `${o}/authorize`, token_endpoint: `${o}/token`, registration_endpoint: `${o}/register` }
  }
  if (!as) throw new OAuthError(`${new URL(mcpUrl).host} didn't publish how to sign in.`, 'no_metadata')
  if (as.code_challenge_methods_supported && !as.code_challenge_methods_supported.includes('S256')) {
    throw new OAuthError(`${new URL(mcpUrl).host} doesn't support secure sign-in (PKCE) for desktop apps.`, 'no_pkce')
  }

  const prmScopes = Array.isArray(prm?.scopes_supported) ? (prm!.scopes_supported as string[]) : undefined
  let scope = challenge.scope ?? (prmScopes?.length ? prmScopes.join(' ') : undefined)
  // Ask to stay signed in where the server offers it.
  if (scope && as.scopes_supported?.includes('offline_access') && !scope.split(' ').includes('offline_access')) scope += ' offline_access'
  const resource = typeof prm?.resource === 'string' ? prm.resource : mcpUrl
  return { resource, scope, as }
}

/** Register Worky with the authorization server (RFC 7591). */
export async function register(d: Discovery, redirectUri: string, fetchFn: Fetch): Promise<ClientInfo> {
  if (!d.as.registration_endpoint) throw new OAuthError(`This service only lets approved apps sign in, so Worky can't connect to it yet.`, 'no_registration')
  const methods = d.as.token_endpoint_auth_methods_supported ?? ['client_secret_basic']
  const method: ClientInfo['token_endpoint_auth_method'] = methods.includes('none') ? 'none' : methods.includes('client_secret_post') ? 'client_secret_post' : 'client_secret_basic'
  const body = {
    client_name: 'Worky',
    client_uri: 'https://github.com/JuzerSaify/worky',
    redirect_uris: [redirectUri],
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: method,
    ...(d.scope ? { scope: d.scope } : {})
  }
  const r = await fetchFn(d.as.registration_endpoint, { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) })
  const j = (await r.json().catch(() => ({}))) as Record<string, unknown>
  if (!r.ok || typeof j.client_id !== 'string') {
    throw new OAuthError(`Registering Worky failed (${r.status}): ${String(j.error_description ?? j.error ?? 'no client id returned')}`, 'registration_failed')
  }
  const secret = typeof j.client_secret === 'string' ? j.client_secret : undefined
  const granted = typeof j.token_endpoint_auth_method === 'string' ? (j.token_endpoint_auth_method as ClientInfo['token_endpoint_auth_method']) : secret ? (method === 'none' ? 'client_secret_basic' : method) : 'none'
  return { client_id: j.client_id, client_secret: secret, token_endpoint_auth_method: granted, redirect_uri: redirectUri }
}

const b64url = (b: Buffer) => b.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')

export function pkce(): { verifier: string; challenge: string } {
  const verifier = b64url(randomBytes(32))
  return { verifier, challenge: b64url(createHash('sha256').update(verifier).digest()) }
}

export function authorizeUrl(d: Discovery, c: ClientInfo, challenge: string, state: string): string {
  const u = new URL(d.as.authorization_endpoint)
  const q = u.searchParams
  q.set('response_type', 'code')
  q.set('client_id', c.client_id)
  q.set('redirect_uri', c.redirect_uri)
  q.set('code_challenge', challenge)
  q.set('code_challenge_method', 'S256')
  q.set('state', state)
  q.set('resource', d.resource)
  if (d.scope) q.set('scope', d.scope)
  return u.toString()
}

async function tokenRequest(d: Discovery, c: ClientInfo, params: Record<string, string>, fetchFn: Fetch): Promise<TokenSet> {
  const body = new URLSearchParams({ ...params, resource: d.resource })
  const headers: Record<string, string> = { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }
  if (c.client_secret && c.token_endpoint_auth_method === 'client_secret_basic') {
    headers.authorization = 'Basic ' + Buffer.from(`${encodeURIComponent(c.client_id)}:${encodeURIComponent(c.client_secret)}`).toString('base64')
  } else {
    body.set('client_id', c.client_id)
    if (c.client_secret) body.set('client_secret', c.client_secret)
  }
  const r = await fetchFn(d.as.token_endpoint, { method: 'POST', headers, body: body.toString() })
  const text = await r.text()
  let j: Record<string, unknown> = {}
  try {
    j = JSON.parse(text)
  } catch {
    // GitHub-style form-encoded token responses.
    j = Object.fromEntries(new URLSearchParams(text))
  }
  if (!r.ok || typeof j.access_token !== 'string') {
    throw new OAuthError(String(j.error_description ?? j.error ?? `The token request failed (${r.status}).`), String(j.error ?? 'token_failed'))
  }
  const expiresIn = Number(j.expires_in)
  return {
    access_token: j.access_token,
    refresh_token: typeof j.refresh_token === 'string' ? j.refresh_token : undefined,
    expires_at: Number.isFinite(expiresIn) && expiresIn > 0 ? Date.now() + expiresIn * 1000 : undefined,
    scope: typeof j.scope === 'string' ? j.scope : undefined
  }
}

export function exchangeCode(d: Discovery, c: ClientInfo, code: string, verifier: string, fetchFn: Fetch): Promise<TokenSet> {
  return tokenRequest(d, c, { grant_type: 'authorization_code', code, redirect_uri: c.redirect_uri, code_verifier: verifier }, fetchFn)
}

/** New tokens from the refresh token; keeps the old refresh token when the server doesn't rotate it. */
export async function refreshTokens(g: Grant, fetchFn: Fetch): Promise<TokenSet> {
  if (!g.tokens.refresh_token) throw new OAuthError('The sign-in has expired.', 'invalid_grant')
  const next = await tokenRequest(g.discovery, g.client, { grant_type: 'refresh_token', refresh_token: g.tokens.refresh_token }, fetchFn)
  return { ...next, refresh_token: next.refresh_token ?? g.tokens.refresh_token }
}

/** Whether the access token is past (or within a minute of) its expiry. */
export function isExpiring(t: TokenSet, now = Date.now()): boolean {
  return t.expires_at !== undefined && t.expires_at - 60_000 <= now
}

const page = (title: string, body: string) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>:root{color-scheme:light dark;--bg:#fdfdfe;--ink:#101214;--muted:#606368}@media(prefers-color-scheme:dark){:root{--bg:#121314;--ink:#f1f2f3;--muted:#9c9fa2}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:15px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif}
main{max-width:380px;padding:24px;text-align:center}svg{width:40px;height:40px;border-radius:10px;background:var(--ink)}h1{font-size:19px;font-weight:600;letter-spacing:-.01em;margin:18px 0 6px}p{margin:0;color:var(--muted)}</style></head>
<body><main><svg viewBox="0 0 32 32"><path d="M8 11.5l3.2 9.5 4.8-9 4.8 9L26 7" fill="none" stroke="var(--bg)" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg><h1>${title}</h1><p>${body}</p></main></body></html>`

const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)

export interface Callback {
  redirectUri: string
  /** Resolves with the code once the browser comes back with the right state. */
  result: Promise<{ code: string }>
  close(): void
}

/**
 * A one-shot listener on 127.0.0.1 for the browser's redirect. The redirect URI uses
 * "localhost", which every registration endpoint we checked accepts for desktop apps.
 */
export async function listenForCallback(state: string, serviceName: string, timeoutMs = 5 * 60_000): Promise<Callback> {
  let settle!: { resolve: (v: { code: string }) => void; reject: (e: Error) => void }
  const result = new Promise<{ code: string }>((resolve, reject) => (settle = { resolve, reject }))
  const handler = (req: IncomingMessage, res: ServerResponse) => {
    const url = new URL(req.url ?? '/', 'http://localhost')
    if (url.pathname !== '/callback') {
      res.writeHead(404).end()
      return
    }
    const send = (status: number, title: string, body: string) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' })
      res.end(page(title, body))
    }
    if (url.searchParams.get('state') !== state) return send(400, 'This sign-in link has expired', 'Start again from Worky.')
    const err = url.searchParams.get('error')
    if (err) {
      const desc = url.searchParams.get('error_description') ?? err
      send(200, `${escapeHtml(serviceName)} wasn't connected`, `${escapeHtml(desc)}. You can close this tab.`)
      settle.reject(new OAuthError(err === 'access_denied' ? 'Sign-in was cancelled.' : desc, err))
    } else {
      const code = url.searchParams.get('code')
      if (!code) return send(400, 'Something went wrong', 'The sign-in came back without a code. Try again from Worky.')
      send(200, `${escapeHtml(serviceName)} is connected`, 'You can close this tab and go back to Worky.')
      settle.resolve({ code })
    }
    setTimeout(close, 500)
  }
  const server: Server = createServer(handler)
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => resolve())
  })
  const port = (server.address() as AddressInfo).port
  // Browsers may resolve "localhost" to ::1 first; listen there too when IPv6 is available.
  const v6: Server = createServer(handler)
  v6.on('error', () => {})
  v6.listen(port, '::1')
  const timer = setTimeout(() => {
    settle.reject(new OAuthError('Sign-in timed out. Try again when you’re ready.', 'timeout'))
    close()
  }, timeoutMs)
  function close() {
    clearTimeout(timer)
    for (const s of [server, v6]) {
      s.close()
      s.closeAllConnections?.()
    }
  }
  result.catch(() => {})
  return {
    redirectUri: `http://localhost:${port}/callback`,
    result,
    close: () => {
      settle.reject(new OAuthError('Sign-in was cancelled.', 'cancelled'))
      close()
    }
  }
}

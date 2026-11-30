import { app, safeStorage, shell } from 'electron'
import { existsSync, readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { CONNECTORS, connectorById, connectorSlug, type ConnectorDef, type ConnectorState, type ConnectorsSnapshot } from '@shared/connectors'
import { authorizeUrl, discover, exchangeCode, isExpiring, listenForCallback, OAuthError, pkce, refreshTokens, register, type Callback, type Fetch, type Grant } from './oauth'
import { endpointCandidates, listTools } from './mcp'
import { startProxy, type ConnectorProxy } from './proxy'
import { randomBytes } from 'node:crypto'

/**
 * Connectors in the main process: sign-in, encrypted token storage, refresh, and the loopback
 * proxy agents reach them through. The renderer only ever sees ConnectorState.
 */

interface Entry {
  enabled: boolean
  connectedAt: number
  /** The endpoint that answered (may differ from the catalog's spelling). */
  url: string
  tools: string[]
  server?: string
  /** Encrypted Grant (base64); absent for public servers. */
  grant?: string
  /** True when the OS had no keychain and the grant is only base64-encoded. */
  plain?: boolean
  expired?: boolean
}

interface Saved {
  version: 1
  entries: Record<string, Entry>
  custom: ConnectorDef[]
}

/** Network calls during sign-in give up after this long. */
const timed: Fetch = (input, init) => fetch(input, { ...init, signal: init?.signal ?? AbortSignal.timeout(30_000) })

let saved: Saved = { version: 1, entries: {}, custom: [] }
let loaded = false
const grants = new Map<string, Grant>()
const pending = new Map<string, { callback?: Callback; canceled: boolean }>()
const errors = new Map<string, string>()
const refreshing = new Map<string, Promise<string | null>>()
let proxy: Promise<ConnectorProxy> | null = null
let notify: (s: ConnectorsSnapshot) => void = () => {}

const file = () => join(app.getPath('userData'), 'connectors.json')

function seal(g: Grant): { grant: string; plain?: boolean } {
  const json = JSON.stringify(g)
  if (safeStorage.isEncryptionAvailable()) return { grant: safeStorage.encryptString(json).toString('base64') }
  return { grant: Buffer.from(json).toString('base64'), plain: true }
}

function unseal(e: Entry): Grant | null {
  if (!e.grant) return null
  try {
    const buf = Buffer.from(e.grant, 'base64')
    return JSON.parse(e.plain ? buf.toString('utf8') : safeStorage.decryptString(buf)) as Grant
  } catch {
    return null
  }
}

function load() {
  if (loaded) return
  loaded = true
  try {
    if (existsSync(file())) {
      const j = JSON.parse(readFileSync(file(), 'utf8')) as Saved
      if (j?.version === 1) saved = { version: 1, entries: j.entries ?? {}, custom: Array.isArray(j.custom) ? j.custom : [] }
    }
  } catch {
    /* a broken file starts fresh rather than blocking the app */
  }
}

let writing = Promise.resolve()
function persist() {
  const data = JSON.stringify(saved, null, 1)
  writing = writing.then(async () => {
    const tmp = file() + '.tmp'
    await writeFile(tmp, data, { mode: 0o600 })
    await rename(tmp, file())
  }).catch(() => {})
}

function grantFor(id: string): Grant | null {
  if (grants.has(id)) return grants.get(id)!
  const e = saved.entries[id]
  const g = e ? unseal(e) : null
  if (g) grants.set(id, g)
  return g
}

function setGrant(id: string, g: Grant) {
  grants.set(id, g)
  const e = saved.entries[id]
  if (e) Object.assign(e, seal(g), { expired: false })
  persist()
}

const def = (id: string) => connectorById(id, saved.custom)

export function snapshot(): ConnectorsSnapshot {
  load()
  const states: Record<string, ConnectorState> = {}
  for (const d of [...CONNECTORS, ...saved.custom]) {
    const e = saved.entries[d.id]
    const error = errors.get(d.id)
    states[d.id] = {
      id: d.id,
      status: pending.has(d.id) ? 'connecting' : e ? (e.expired ? 'expired' : 'connected') : error ? 'error' : 'disconnected',
      enabled: e ? e.enabled : false,
      tools: e?.tools,
      server: e?.server,
      connectedAt: e?.connectedAt,
      error
    }
  }
  return { states, custom: saved.custom }
}

const changed = () => notify(snapshot())

/** A current token for a connector, refreshing it first if it's about to expire. */
async function currentToken(id: string): Promise<string | undefined> {
  const g = grantFor(id)
  if (!g) return undefined
  if (isExpiring(g.tokens) && g.tokens.refresh_token) return (await forceRefresh(id)) ?? g.tokens.access_token
  return g.tokens.access_token
}

/** Refresh once at a time per connector; null when the person has to sign in again. */
function forceRefresh(id: string): Promise<string | null> {
  const running = refreshing.get(id)
  if (running) return running
  const p = (async () => {
    const g = grantFor(id)
    if (!g?.tokens.refresh_token) return markExpired(id)
    try {
      const tokens = await refreshTokens(g, timed)
      setGrant(id, { ...g, tokens })
      return tokens.access_token
    } catch (e) {
      // A network blip keeps the old token; a refused refresh token means signing in again.
      if (e instanceof OAuthError && /invalid_grant|unauthorized_client|invalid_client/.test(e.code ?? '')) return markExpired(id)
      return null
    }
  })().finally(() => refreshing.delete(id))
  refreshing.set(id, p)
  return p
}

function markExpired(id: string): null {
  const e = saved.entries[id]
  if (e && !e.expired) {
    e.expired = true
    persist()
    changed()
  }
  return null
}

function getProxy(): Promise<ConnectorProxy> {
  proxy ??= startProxy((id) => {
    const e = saved.entries[id]
    const d = def(id)
    if (!e || !d || e.expired) return undefined
    return {
      url: e.url,
      name: d.name,
      token: () => currentToken(id),
      unauthorized: () => (e.grant ? forceRefresh(id) : Promise.resolve(null))
    }
  }, fetch)
  return proxy
}

/** Check the connection by listing tools, trying the other endpoint spellings if needed. */
async function probeTools(url: string, token: string | undefined) {
  let lastErr: unknown
  for (const candidate of endpointCandidates(url)) {
    try {
      const info = await listTools(candidate, token, timed)
      return { ...info, url: candidate }
    } catch (e) {
      lastErr = e
      if (!(e instanceof OAuthError && e.code === 'not_found')) throw e
    }
  }
  throw lastErr
}

function friendly(e: unknown): string {
  const msg = e instanceof Error ? e.message : String(e)
  if (/fetch failed|ENOTFOUND|ECONNREFUSED|ETIMEDOUT|network/i.test(msg)) return 'Worky couldn’t reach the service. Check your connection and try again.'
  if (/aborted|timeout/i.test(msg)) return 'The service took too long to answer. Try again.'
  return msg
}

export async function connect(id: string): Promise<ConnectorState> {
  load()
  const d = def(id)
  if (!d) throw new Error('Unknown connector.')
  if (pending.has(id)) return snapshot().states[id]
  const job = { canceled: false } as { callback?: Callback; canceled: boolean }
  pending.set(id, job)
  errors.delete(id)
  changed()
  try {
    const discovery = await discover(d.url, timed, d.auth === 'oauth' && !d.custom)
    if (job.canceled) throw new OAuthError('Sign-in was cancelled.', 'cancelled')
    if (!discovery) {
      // Public server: nothing to sign in to.
      const info = await probeTools(d.url, undefined)
      saved.entries[id] = { enabled: true, connectedAt: Date.now(), url: info.url, tools: info.tools, server: info.server }
    } else {
      const state = randomBytes(16).toString('hex')
      const callback = await listenForCallback(state, d.name)
      job.callback = callback
      const client = await register(discovery, callback.redirectUri, timed)
      const { verifier, challenge } = pkce()
      if (job.canceled) throw new OAuthError('Sign-in was cancelled.', 'cancelled')
      await shell.openExternal(authorizeUrl(discovery, client, challenge, state))
      const { code } = await callback.result
      const tokens = await exchangeCode(discovery, client, code, verifier, timed)
      const grant: Grant = { discovery, client, tokens }
      const info = await probeTools(d.url, tokens.access_token)
      grants.set(id, grant)
      saved.entries[id] = { enabled: true, connectedAt: Date.now(), url: info.url, tools: info.tools, server: info.server, ...seal(grant) }
    }
    persist()
    return snapshot().states[id]
  } catch (e) {
    if (!(e instanceof OAuthError && e.code === 'cancelled')) errors.set(id, friendly(e))
    throw e
  } finally {
    job.callback?.close()
    pending.delete(id)
    changed()
  }
}

export function cancel(id: string) {
  const job = pending.get(id)
  if (!job) return
  job.canceled = true
  job.callback?.close()
}

/** Sign out: revoke the tokens where the service allows it, then forget them. */
export async function disconnect(id: string) {
  load()
  const g = grantFor(id)
  const revoke = g?.discovery.as.revocation_endpoint
  if (g && revoke) {
    const body = new URLSearchParams({ token: g.tokens.refresh_token ?? g.tokens.access_token, client_id: g.client.client_id })
    if (g.client.client_secret) body.set('client_secret', g.client.client_secret)
    void timed(revoke, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: body.toString() }).catch(() => {})
  }
  delete saved.entries[id]
  grants.delete(id)
  errors.delete(id)
  persist()
  changed()
}

export function setEnabled(id: string, enabled: boolean) {
  load()
  const e = saved.entries[id]
  if (!e) return
  e.enabled = enabled
  persist()
  changed()
}

/** Re-list the tools (refreshing the sign-in first if needed): the "is it still working" check. */
export async function test(id: string): Promise<ConnectorState> {
  load()
  const e = saved.entries[id]
  if (!e) throw new Error('Not connected.')
  try {
    let token = await currentToken(id)
    let info
    try {
      info = await probeTools(e.url, token)
    } catch (err) {
      if (!(err instanceof OAuthError && err.code === 'unauthorized') || !e.grant) throw err
      token = (await forceRefresh(id)) ?? undefined
      if (!token) throw new OAuthError('The sign-in has expired. Reconnect to keep using it.', 'expired')
      info = await probeTools(e.url, token)
    }
    Object.assign(e, { tools: info.tools, server: info.server ?? e.server, url: info.url, expired: false })
    errors.delete(id)
    persist()
  } catch (err) {
    errors.set(id, friendly(err))
  }
  changed()
  return snapshot().states[id]
}

export async function addCustom(name: string, url: string): Promise<ConnectorState> {
  load()
  const clean = name.trim()
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    throw new Error('Enter the server’s full URL, starting with https://')
  }
  if (parsed.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(parsed.hostname)) throw new Error('Use an https:// address.')
  let id = connectorSlug(clean || parsed.hostname)
  while (def(id)) id = `${id}_2`
  saved.custom.push({ id, name: clean || parsed.hostname, category: 'automation', description: parsed.host, url: parsed.toString(), auth: 'oauth', docs: parsed.origin, custom: true })
  persist()
  try {
    return await connect(id)
  } catch (e) {
    // Keep the entry so the person can retry or remove it.
    changed()
    throw e
  }
}

export async function removeCustom(id: string) {
  load()
  await disconnect(id)
  saved.custom = saved.custom.filter((c) => c.id !== id)
  errors.delete(id)
  persist()
  changed()
}

export interface RunConnector {
  id: string
  name: string
  url: string
  tools: string[]
}

/** The connected, switched-on connectors for a run, as proxy URLs agents can use. */
export async function connectorsForRun(): Promise<RunConnector[]> {
  load()
  const ids = Object.entries(saved.entries)
    .filter(([id, e]) => e.enabled && !e.expired && def(id))
    .map(([id]) => id)
  if (!ids.length) return []
  const p = await getProxy()
  return ids.map((id) => ({ id, name: def(id)!.name, url: p.urlFor(id), tools: saved.entries[id].tools }))
}

/** Connected, switched-on connector definitions (for routing). */
export function activeConnectorDefs(): ConnectorDef[] {
  load()
  return Object.entries(saved.entries)
    .filter(([id, e]) => e.enabled && !e.expired && def(id))
    .map(([id]) => def(id)!)
}

export function initConnectors(onChange: (s: ConnectorsSnapshot) => void) {
  notify = onChange
  load()
}

export function shutdownConnectors() {
  for (const id of pending.keys()) cancel(id)
  void proxy?.then((p) => p.close())
}

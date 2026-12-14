import { PROVIDERS } from '@shared/providers'
import { PROVIDER_IDS, type ProviderId, type ProviderStatus } from '@shared/types'
import { getSettings } from '../settings'
import { probe, resolveCommand } from '../util/exec'
import { limitFor } from '../agent/limits'
import { HELP, flagsFromHelp } from './capabilities'
import { hasDeepSeekKey } from '../deepseek/key'

const cache = new Map<ProviderId, ProviderStatus>()

function parseVersion(out: string): string | undefined {
  const m = out.match(/\d+\.\d+(?:\.\d+)?(?:[-.][\w.]+)?/)
  return m?.[0]
}

export async function detectProvider(id: ProviderId): Promise<ProviderStatus> {
  // DeepSeek runs inside Worky: it's "installed" once an API key is saved.
  if (id === 'deepseek') {
    const status: ProviderStatus = hasDeepSeekKey()
      ? { id, installed: true, path: 'api', version: 'API' }
      : { id, installed: false, error: 'No API key yet' }
    cache.set(id, status)
    return status
  }
  const info = PROVIDERS[id]
  const override = getSettings().providers[id].binPath
  const path = resolveCommand(info.command, override || undefined)
  if (!path) {
    const status: ProviderStatus = { id, installed: false, error: `“${info.command}” was not found on PATH` }
    cache.set(id, status)
    return status
  }
  const [res, help] = await Promise.all([probe(path, ['--version']), probe(path, HELP[id].args, 15000)])
  const flags = help.out ? flagsFromHelp(id, help.out) : undefined
  const status: ProviderStatus = res.ok
    ? { id, installed: true, path, version: parseVersion(res.out), flags }
    : { id, installed: true, path, version: parseVersion(res.out), flags, error: res.out.split('\n')[0]?.slice(0, 200) }
  cache.set(id, status)
  return status
}

export async function detectAll(): Promise<ProviderStatus[]> {
  return Promise.all(PROVIDER_IDS.map(detectProvider))
}

/** A status with its current usage-limit pause, if any (for the UI). */
export function withLimit(status: ProviderStatus): ProviderStatus {
  const limit = limitFor(status.id)
  return limit ? { ...status, limitedUntil: limit.until, limitReason: limit.reason } : { ...status, limitedUntil: undefined, limitReason: undefined }
}

export function cachedAll(): ProviderStatus[] {
  return PROVIDER_IDS.map((id) => cache.get(id)).filter((s): s is ProviderStatus => Boolean(s))
}

export function cachedStatus(id: ProviderId): ProviderStatus | undefined {
  return cache.get(id)
}

export async function ensureStatus(id: ProviderId): Promise<ProviderStatus> {
  return cache.get(id) ?? detectProvider(id)
}

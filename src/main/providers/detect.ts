import { PROVIDERS } from '@shared/providers'
import { PROVIDER_IDS, type ProviderId, type ProviderStatus } from '@shared/types'
import { getSettings } from '../settings'
import { probe, resolveCommand } from '../util/exec'

const cache = new Map<ProviderId, ProviderStatus>()

function parseVersion(out: string): string | undefined {
  const m = out.match(/\d+\.\d+(?:\.\d+)?(?:[-.][\w.]+)?/)
  return m?.[0]
}

export async function detectProvider(id: ProviderId): Promise<ProviderStatus> {
  const info = PROVIDERS[id]
  const override = getSettings().providers[id].binPath
  const path = resolveCommand(info.command, override || undefined)
  if (!path) {
    const status: ProviderStatus = { id, installed: false, error: `“${info.command}” was not found on PATH` }
    cache.set(id, status)
    return status
  }
  const res = await probe(path, ['--version'])
  const status: ProviderStatus = res.ok
    ? { id, installed: true, path, version: parseVersion(res.out) }
    : { id, installed: true, path, version: parseVersion(res.out), error: res.out.split('\n')[0]?.slice(0, 200) }
  cache.set(id, status)
  return status
}

export async function detectAll(): Promise<ProviderStatus[]> {
  return Promise.all(PROVIDER_IDS.map(detectProvider))
}

export function cachedStatus(id: ProviderId): ProviderStatus | undefined {
  return cache.get(id)
}

export async function ensureStatus(id: ProviderId): Promise<ProviderStatus> {
  return cache.get(id) ?? detectProvider(id)
}

import { app } from 'electron'
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { DEFAULT_SETTINGS, PROVIDER_IDS, type Settings } from '@shared/types'

let cache: Settings | null = null

function file(): string {
  return join(app.getPath('userData'), 'settings.json')
}

function merge(raw: Partial<Settings>): Settings {
  const providers = { ...DEFAULT_SETTINGS.providers }
  for (const id of PROVIDER_IDS) {
    providers[id] = { ...DEFAULT_SETTINGS.providers[id], ...(raw.providers?.[id] ?? {}) }
  }
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    providers,
    memory: { ...DEFAULT_SETTINGS.memory, ...(raw.memory ?? {}) },
    computerUse: { ...DEFAULT_SETTINGS.computerUse, ...(raw.computerUse ?? {}) },
    skills: { ...DEFAULT_SETTINGS.skills, ...(raw.skills ?? {}) },
    local: { ...DEFAULT_SETTINGS.local, ...(raw.local ?? {}) },
    prefs: { ...DEFAULT_SETTINGS.prefs, ...(raw.prefs ?? {}) },
    deepseek: { ...DEFAULT_SETTINGS.deepseek, ...(raw.deepseek ?? {}) },
    proactive: { ...DEFAULT_SETTINGS.proactive, ...(raw.proactive ?? {}) }
  }
}

export function getSettings(): Settings {
  if (cache) return cache
  try {
    cache = merge(JSON.parse(readFileSync(file(), 'utf8')))
  } catch {
    cache = merge({})
  }
  return cache
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next = merge({ ...getSettings(), ...patch, providers: { ...getSettings().providers, ...(patch.providers ?? {}) } })
  if (next.workspace) {
    next.recentWorkspaces = [next.workspace, ...next.recentWorkspaces.filter((w) => w !== next.workspace)].slice(0, 8)
  }
  cache = next
  const target = file()
  mkdirSync(dirname(target), { recursive: true })
  const tmp = target + '.tmp'
  writeFileSync(tmp, JSON.stringify(next, null, 2))
  renameSync(tmp, target)
  return next
}

export function resetSettings(): Settings {
  cache = null
  return updateSettings({ ...DEFAULT_SETTINGS })
}

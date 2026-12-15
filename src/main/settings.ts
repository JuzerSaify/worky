import { app } from 'electron'
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { DEFAULT_SETTINGS, type Settings } from '@shared/types'
import { normalizeChoice } from '@shared/models'

let cache: Settings | null = null

function file(): string {
  return join(app.getPath('userData'), 'settings.json')
}

/** Settings from before 0.9.1 that no longer exist (other agents, local models). */
const RETIRED = ['providers', 'defaultProvider', 'autoFallback', 'local'] as const

function merge(raw: Partial<Settings>): Settings {
  const clean = { ...raw } as Record<string, unknown>
  for (const k of RETIRED) delete clean[k]
  return {
    ...DEFAULT_SETTINGS,
    ...(clean as Partial<Settings>),
    memory: { ...DEFAULT_SETTINGS.memory, ...(raw.memory ?? {}) },
    computerUse: { ...DEFAULT_SETTINGS.computerUse, ...(raw.computerUse ?? {}) },
    skills: { ...DEFAULT_SETTINGS.skills, ...(raw.skills ?? {}) },
    prefs: { ...DEFAULT_SETTINGS.prefs, ...(raw.prefs ?? {}) },
    // DeepSeek retired deepseek-chat and deepseek-reasoner: a saved pick of either reads as Auto.
    deepseek: { ...DEFAULT_SETTINGS.deepseek, ...(raw.deepseek ?? {}), model: normalizeChoice((raw.deepseek as { model?: string } | undefined)?.model ?? DEFAULT_SETTINGS.deepseek.model) },
    proactive: { ...DEFAULT_SETTINGS.proactive, ...(raw.proactive ?? {}) },
    quickAsk: { ...DEFAULT_SETTINGS.quickAsk, ...(raw.quickAsk ?? {}) }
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
  const next = merge({ ...getSettings(), ...patch })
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

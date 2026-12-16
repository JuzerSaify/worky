import { app } from 'electron'
import { readFileSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { DEFAULT_SETTINGS, type Settings } from '@shared/types'
import { migrateEffort } from '@shared/models'

let cache: Settings | null = null

function file(): string {
  return join(app.getPath('userData'), 'settings.json')
}

/** Settings from before 0.9.1 that no longer exist (other agents, local models). */
const RETIRED = ['providers', 'defaultProvider', 'autoFallback', 'local'] as const

function withoutKeys<T extends object>(o: T, keys: string[]): T {
  const out = { ...o } as Record<string, unknown>
  for (const k of keys) delete out[k]
  return out as T
}

export function liveFromVoice(voice: Partial<Settings['voice']> | undefined): Partial<Settings['live']> {
  if (!voice) return {}
  return { ...(voice.hotkey ? { hotkey: voice.hotkey } : {}), ...(voice.enabled === false ? { enabled: false } : {}) }
}

export function mergeSettings(raw: Partial<Settings>): Settings {
  const clean = { ...raw } as Record<string, unknown>
  for (const k of RETIRED) delete clean[k]
  return {
    ...DEFAULT_SETTINGS,
    ...(clean as Partial<Settings>),
    memory: { ...DEFAULT_SETTINGS.memory, ...(raw.memory ?? {}) },
    computerUse: { ...DEFAULT_SETTINGS.computerUse, ...(raw.computerUse ?? {}) },
    skills: { ...DEFAULT_SETTINGS.skills, ...(raw.skills ?? {}) },
    prefs: { ...DEFAULT_SETTINGS.prefs, ...(raw.prefs ?? {}) },
    // One effort control since 0.9.5: Auto and the separate model pin are read into it.
    effort: migrateEffort(raw.effort as string | undefined, (raw.deepseek as { model?: string } | undefined)?.model),
    deepseek: withoutKeys({ ...DEFAULT_SETTINGS.deepseek, ...(raw.deepseek ?? {}) }, ['model', 'planFirst']),
    proactive: { ...DEFAULT_SETTINGS.proactive, ...(raw.proactive ?? {}) },
    quickAsk: { ...DEFAULT_SETTINGS.quickAsk, ...(raw.quickAsk ?? {}) },
    voice: { ...DEFAULT_SETTINGS.voice, ...(raw.voice ?? {}) },
    // Since 0.9.6 the voice shortcut opens Live (type or talk): a shortcut someone picked carries over.
    live: { ...DEFAULT_SETTINGS.live, ...(raw.live ? {} : liveFromVoice(raw.voice)), ...(raw.live ?? {}) }
  }
}

export function getSettings(): Settings {
  if (cache) return cache
  try {
    cache = mergeSettings(JSON.parse(readFileSync(file(), 'utf8')))
  } catch {
    cache = mergeSettings({})
  }
  return cache
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const next = mergeSettings({ ...getSettings(), ...patch })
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

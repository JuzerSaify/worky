import { app, safeStorage } from 'electron'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

/**
 * The DeepSeek API key, sealed with the system keychain (Electron safeStorage) in Worky's data
 * folder. It never goes into settings.json, the renderer, or an agent's environment.
 */

let cached: string | null | undefined

function file(): string {
  return join(app.getPath('userData'), 'deepseek.key')
}

export function getDeepSeekKey(): string | null {
  if (cached !== undefined) return cached
  try {
    if (!existsSync(file())) return (cached = null)
    const raw = JSON.parse(readFileSync(file(), 'utf8')) as { sealed?: string; plain?: boolean }
    if (!raw.sealed) return (cached = null)
    const buf = Buffer.from(raw.sealed, 'base64')
    cached = raw.plain ? buf.toString('utf8') : safeStorage.decryptString(buf)
  } catch {
    cached = null
  }
  return cached
}

export function hasDeepSeekKey(): boolean {
  return Boolean(getDeepSeekKey())
}

export function setDeepSeekKey(key: string): void {
  const k = key.trim()
  if (!k) return clearDeepSeekKey()
  const sealed = safeStorage.isEncryptionAvailable()
    ? { sealed: safeStorage.encryptString(k).toString('base64') }
    : { sealed: Buffer.from(k, 'utf8').toString('base64'), plain: true }
  mkdirSync(dirname(file()), { recursive: true })
  writeFileSync(file(), JSON.stringify(sealed), { mode: 0o600 })
  cached = k
}

export function clearDeepSeekKey(): void {
  rmSync(file(), { force: true })
  cached = null
}

/** The last four characters, so Settings can show which key is saved without showing it. */
export function keyHint(): string | null {
  const k = getDeepSeekKey()
  return k ? `…${k.slice(-4)}` : null
}

import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function uid(prefix = ''): string {
  const rnd = crypto.getRandomValues(new Uint32Array(2))
  return prefix + Date.now().toString(36) + rnd[0].toString(36) + rnd[1].toString(36).slice(0, 4)
}

export const isMac = typeof navigator !== 'undefined' && /Mac/i.test(navigator.platform)
export const modKey = isMac ? '⌘' : 'Ctrl'
export const hotkey = (key: string) => (isMac ? `⌘${key}` : `Ctrl+${key}`)

export function folderName(path: string | null | undefined): string {
  if (!path) return 'No folder'
  const parts = path.split(/[\\/]/).filter(Boolean)
  return parts[parts.length - 1] ?? path
}

export function shortPath(path: string, max = 42): string {
  if (path.length <= max) return path
  const parts = path.split(/[\\/]/)
  const sep = path.includes('\\') ? '\\' : '/'
  return parts[0] + sep + '…' + sep + parts.slice(-2).join(sep)
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`
  const s = Math.round(ms / 1000)
  if (s < 60) return `${s}s`
  const m = Math.floor(s / 60)
  return `${m}m ${s % 60}s`
}

export function formatTokens(n?: number): string {
  if (!n) return '0'
  if (n < 1000) return String(n)
  if (n < 1_000_000) return (n / 1000).toFixed(n < 10_000 ? 1 : 0) + 'k'
  return (n / 1_000_000).toFixed(1) + 'M'
}

export function greeting(name?: string): string {
  const h = new Date().getHours()
  const part = h < 5 ? 'Working late' : h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening'
  return name ? `${part}, ${name.split(' ')[0]}` : part
}

export function dayBucket(ts: number): 'Today' | 'Yesterday' | 'Previous 7 days' | 'Older' {
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const day = 86_400_000
  if (ts >= start.getTime()) return 'Today'
  if (ts >= start.getTime() - day) return 'Yesterday'
  if (ts >= start.getTime() - 7 * day) return 'Previous 7 days'
  return 'Older'
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

export function osKey(): 'windows' | 'mac' | 'linux' {
  const p = window.worky?.platform
  return p === 'win32' ? 'windows' : p === 'darwin' ? 'mac' : 'linux'
}

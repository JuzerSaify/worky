/**
 * App update rules, kept pure so they're unit-tested without Electron.
 *
 *  - Small updates (a patch release: 0.6.0 → 0.6.1) are fixes. They download and install
 *    silently: when Worky quits, or while the person is away and no agent is working, after which
 *    Worky reopens in the background where it was.
 *  - Normal updates (0.6 → 0.7, 1.x → 2.x, any prerelease) bring new features. They show what's
 *    new, ask before restarting, never stop running work, and say what changed afterwards.
 */

export type UpdateKind = 'small' | 'normal'

export interface Version {
  major: number
  minor: number
  patch: number
  pre?: string
}

export function parseVersion(v: string | undefined): Version | null {
  const m = v?.trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/)
  return m ? { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] } : null
}

/** Small when only the patch number goes up and neither side is a prerelease. */
export function updateKind(current: string | undefined, next: string | undefined): UpdateKind {
  const a = parseVersion(current)
  const b = parseVersion(next)
  if (!a || !b || a.pre || b.pre) return 'normal'
  return a.major === b.major && a.minor === b.minor && b.patch > a.patch ? 'small' : 'normal'
}

/** How long the person has to be away before a small update installs while Worky is open. */
export const AWAY_SECONDS = 10 * 60
/** With Worky minimized, a shorter pause is enough: nobody is looking at it. */
export const MINIMIZED_AWAY_SECONDS = 2 * 60

export interface QuietInstallCheck {
  kind: UpdateKind | undefined
  silentOn: boolean
  activeRuns: number
  waitingOnPerson: boolean
  /** Seconds since the last keyboard or mouse input anywhere on the computer. */
  idleSeconds: number
  locked: boolean
  minimized: boolean
  /** This version already failed to install silently once. */
  failedBefore: boolean
}

/** Whether a downloaded update may install now without asking anyone. */
export function canInstallQuietly(c: QuietInstallCheck): boolean {
  if (c.kind !== 'small' || !c.silentOn || c.failedBefore) return false
  if (c.activeRuns > 0 || c.waitingOnPerson) return false
  return c.locked || c.idleSeconds >= AWAY_SECONDS || (c.minimized && c.idleSeconds >= MINIMIZED_AWAY_SECONDS)
}

/** The section for one version in CHANGELOG.md ("## 0.6.0" or "## [0.6.0] - date"), without its heading. */
export function releaseNotesFor(changelog: string, version: string): string | null {
  const v = version.replace(/^v/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const head = new RegExp(`^##[ \\t]+\\[?v?${v}\\]?(?:[ \\t].*)?$`, 'm')
  const m = head.exec(changelog)
  if (!m) return null
  const rest = changelog.slice(m.index + m[0].length)
  const next = rest.search(/^##\s/m)
  const body = (next >= 0 ? rest.slice(0, next) : rest).trim()
  return body || null
}

/** A GitHub release body, without the download instructions every release repeats. */
export function notesFromReleaseBody(body: string | undefined | null): string | null {
  if (!body) return null
  const cut = body.search(/^-{3,}\s*$|^##\s+Download\b/m)
  const notes = (cut >= 0 ? body.slice(0, cut) : body).trim()
  return notes || null
}

/** electron-updater's release notes (HTML from the release feed) as plain Markdown-ish text. */
export function htmlToText(html: string): string {
  return html
    .replace(/<\s*br\s*\/?>/gi, '\n')
    .replace(/<\s*li[^>]*>/gi, '\n- ')
    .replace(/<\s*h[1-6][^>]*>/gi, '\n\n### ')
    .replace(/<\/\s*(p|div|h[1-6]|ul|ol)\s*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** "98 MB", "4.2 MB", "820 KB". */
export function formatBytes(n?: number): string {
  if (!n || n < 0) return '0 KB'
  if (n >= 1e9) return `${(n / 1e9).toFixed(1)} GB`
  if (n >= 1e7) return `${Math.round(n / 1e6)} MB`
  if (n >= 1e6) return `${(n / 1e6).toFixed(1)} MB`
  return `${Math.max(1, Math.round(n / 1e3))} KB`
}

/** "12 of 98 MB · 3.1 MB/s": the amount so far in the same unit as the total. */
export function progressText(transferred?: number, total?: number, bytesPerSecond?: number): string {
  const parts: string[] = []
  if (total) {
    const [div, unit] = total >= 1e9 ? [1e9, 'GB'] : total >= 1e6 ? [1e6, 'MB'] : [1e3, 'KB']
    const done = (transferred ?? 0) / div
    parts.push(`${done >= 10 || done === 0 ? Math.round(done) : done.toFixed(1)} of ${formatBytes(total).replace(/ [KMG]B$/, '')} ${unit}`)
  }
  if (bytesPerSecond) parts.push(`${formatBytes(bytesPerSecond)}/s`)
  return parts.join(' · ')
}

/** Whether version text `latest` is newer than `installed` ("2.1.320" vs "2.1.300 (Claude Code)"). */
export function isNewerVersionText(latest?: string, installed?: string): boolean {
  const a = parseVersion(latest)
  const b = parseVersion(installed?.match(/\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?/)?.[0])
  if (!a || !b) return false
  const d = a.major - b.major || a.minor - b.minor || a.patch - b.patch
  return d > 0 || (d === 0 && Boolean(b.pre) && !a.pre)
}

/**
 * Problem reports: what Worky includes when someone reports a problem, with anything private
 * taken out first, and the GitHub issue link that carries it. Nothing here sends anything:
 * the person reads the report, then opens the link or copies it themselves.
 */

export interface CrashRecord {
  id: string
  at: number
  /** main: the app's own process; window: the page crashed or froze; process: a helper (GPU, network) died. */
  kind: 'main' | 'window' | 'process'
  message: string
  stack?: string
  version: string
  /** Shown to the person on the next start (reported or dismissed). */
  seen?: boolean
}

export interface ErrorNote {
  at: number
  /** Where it came from: a run's failure code, "window" for a page error, or "main". */
  source: string
  message: string
}

export interface DiagnosticsSnapshot {
  version: string
  electron: string
  os: string
  arch: string
  locale: string
  settings: Record<string, string>
  errors: ErrorNote[]
  crashes: CrashRecord[]
}

export const ISSUES_URL = 'https://github.com/JuzerSaify/worky/issues/new'

/**
 * Takes out what identifies the person or unlocks their accounts: their home folder and user
 * name, API keys and tokens, email addresses, and long secrets in URLs.
 */
export function redact(text: string, who: { home?: string; user?: string } = {}): string {
  let s = text
  const esc = (v: string) => v.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  if (who.home && who.home.length > 3) {
    // Both slash styles, since Windows paths show up either way.
    for (const h of new Set([who.home, who.home.replace(/\\/g, '/'), who.home.replace(/\//g, '\\')])) s = s.replace(new RegExp(esc(h), 'gi'), '~')
  }
  if (who.user && who.user.length > 2) s = s.replace(new RegExp(`\\b${esc(who.user)}\\b`, 'gi'), '<user>')
  return s
    .replace(/\bsk-[A-Za-z0-9_-]{8,}/g, 'sk-<redacted>')
    .replace(/\b(gh[pousr]_|github_pat_|xox[abprs]-|glpat-)[A-Za-z0-9_-]{8,}/g, '$1<redacted>')
    .replace(/\b(bearer|token|authorization)(\s*[:=]?\s*)[A-Za-z0-9._~+/-]{12,}=*/gi, '$1$2<redacted>')
    .replace(/([?&](?:key|token|code|secret|access_token|api_key|sig|signature)=)[^&\s]+/gi, '$1<redacted>')
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '<email>')
    .replace(/\b[A-Fa-f0-9]{40,}\b/g, '<hex>')
}

/** "Windows 11", "Windows 10", "macOS 15.2", "Linux": the names the bug form offers. */
export function osLabel(platform: string, release: string, macVersion?: string): string {
  if (platform === 'win32') {
    const build = Number(release.split('.')[2] ?? 0)
    return build >= 22000 ? 'Windows 11' : 'Windows 10'
  }
  if (platform === 'darwin') return macVersion ? `macOS ${macVersion}` : 'macOS'
  return 'Linux'
}

/** The bug form's dropdown wants exactly one of its options. */
function osOption(os: string): string {
  if (os.startsWith('Windows 11')) return 'Windows 11'
  if (os.startsWith('Windows')) return 'Windows 10'
  if (os.startsWith('macOS')) return 'macOS'
  return 'Linux'
}

/** The diagnostics section of a report, as Markdown. */
export function diagnosticsText(d: DiagnosticsSnapshot): string {
  const lines = [
    `- Worky ${d.version} (Electron ${d.electron})`,
    `- ${d.os}, ${d.arch}, ${d.locale}`,
    ...Object.entries(d.settings).map(([k, v]) => `- ${k}: ${v}`)
  ]
  if (d.errors.length) {
    lines.push('', '**Recent errors**')
    for (const e of d.errors.slice(-8)) lines.push(`- ${new Date(e.at).toISOString().slice(0, 16).replace('T', ' ')} [${e.source}] ${e.message.replace(/\s+/g, ' ').slice(0, 300)}`)
  }
  if (d.crashes.length) {
    lines.push('', '**Recent crashes**')
    for (const c of d.crashes.slice(-3)) {
      lines.push(`- ${new Date(c.at).toISOString().slice(0, 16).replace('T', ' ')} ${c.kind} (Worky ${c.version}): ${c.message.replace(/\s+/g, ' ').slice(0, 300)}`)
      if (c.stack) lines.push('```', c.stack.split('\n').slice(0, 12).join('\n'), '```')
    }
  }
  return lines.join('\n')
}

/**
 * A link to a new GitHub issue with the bug form filled in. Long reports are shortened so the
 * link still opens (browsers and GitHub cap a URL at about 8,000 characters).
 */
export function issueUrl(r: { title: string; what: string; steps?: string; version: string; os: string; extra?: string }, max = 7_500): string {
  const build = (extra: string) => {
    const q = new URLSearchParams({ template: 'bug_report.yml', title: r.title, what: r.what, version: r.version, os: osOption(r.os) })
    if (r.steps?.trim()) q.set('steps', r.steps)
    if (extra.trim()) q.set('extra', extra)
    return `${ISSUES_URL}?${q.toString()}`
  }
  let extra = r.extra ?? ''
  let url = build(extra)
  while (url.length > max && extra.length > 0) {
    extra = extra.slice(0, Math.max(0, Math.floor(extra.length * 0.8) - 40))
    url = build(extra ? `${extra}\n… (shortened; use Copy report for the whole text)` : '')
  }
  return url
}

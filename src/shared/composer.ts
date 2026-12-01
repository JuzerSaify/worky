/**
 * Composer helpers, pure so they're tested without a window: "@" to pull a project file into the
 * message, "/" for ready-made requests, and chat titles that read like a subject line.
 */

export interface FileHit {
  /** Relative to the project, forward slashes. */
  path: string
  name: string
}

/**
 * Best matches for what follows "@": the file name before the folder, a match at the start of a
 * word before one in the middle, and shorter paths first. Characters may be skipped ("lgnts" finds
 * login.ts), as in editors' quick-open.
 */
export function rankFiles(paths: string[], query: string, limit = 30): FileHit[] {
  const q = query.toLowerCase().replace(/\\/g, '/')
  const scored: Array<{ path: string; score: number }> = []
  for (const p of paths) {
    const path = p.replace(/\\/g, '/')
    const lower = path.toLowerCase()
    const name = lower.slice(lower.lastIndexOf('/') + 1)
    let score: number
    if (!q) score = 100 - path.split('/').length * 10 - path.length / 100
    else if (name === q) score = 1000
    else if (name.split('.')[0] === q) score = 900
    else if (name.startsWith(q)) score = 800
    else if (name.includes(q)) score = 600
    else if (lower.includes(q)) score = 400 + (lower.indexOf(q) === 0 || lower[lower.indexOf(q) - 1] === '/' ? 50 : 0)
    else {
      // In order, with gaps: "lgnts" → login.ts.
      let i = 0
      for (const ch of lower) if (ch === q[i]) i++
      if (i < q.length) continue
      score = 100
    }
    scored.push({ path, score: score - name.length / 20 - path.length / 200 })
  }
  return scored
    .sort((a, b) => b.score - a.score || a.path.localeCompare(b.path))
    .slice(0, limit)
    .map(({ path }) => ({ path, name: path.slice(path.lastIndexOf('/') + 1) }))
}

/** What the caret is in: an "@file" mention, a "/command" at the start, or neither. */
export function composerTrigger(text: string, caret: number): { kind: 'file' | 'command'; query: string; start: number } | null {
  const before = text.slice(0, caret)
  const at = before.match(/(^|\s)@([^\s@]*)$/)
  if (at) return { kind: 'file', query: at[2], start: caret - at[2].length - 1 }
  const slash = before.match(/^\/([\w-]*)$/)
  if (slash) return { kind: 'command', query: slash[1], start: 0 }
  return null
}

export interface ComposerCommand {
  name: string
  description: string
  /** What the message becomes. Text ending in a space waits for the rest of the request. */
  text: string
}

/** Ready-made requests that come up in most projects. */
export const COMMANDS: ComposerCommand[] = [
  { name: 'review', description: 'Review the uncommitted changes', text: 'Review the uncommitted changes in this project. List real problems first (bugs, risky changes, missing tests), each with the file and line.' },
  { name: 'test', description: 'Run the tests and fix what fails', text: 'Run the project’s tests, then fix whatever fails and run them again until they pass.' },
  { name: 'fix', description: 'Find and fix an error', text: 'Find and fix the cause of this error: ' },
  { name: 'plan', description: 'Plan before changing anything', text: 'Before changing anything, write a step-by-step plan for this and wait for my go-ahead: ' },
  { name: 'explain', description: 'Explain how this project works', text: 'Explain how this project is put together: the main parts, how they connect, and where to start reading.' },
  { name: 'commit', description: 'Write a commit message and commit', text: 'Commit the uncommitted changes with a clear message: a short subject, then a body that says why.' },
  { name: 'docs', description: 'Bring the docs up to date', text: 'Update the README and other docs so they match what the code does now.' },
  { name: 'remember', description: 'Save something to memory', text: 'Remember that ' }
]

/** Commands (and skills) matching what follows "/". */
export function matchCommands<T extends { name: string; description: string }>(list: T[], query: string, limit = 8): T[] {
  const q = query.toLowerCase()
  if (!q) return list.slice(0, limit)
  return list
    .filter((c) => c.name.toLowerCase().includes(q) || c.description.toLowerCase().includes(q))
    .sort((a, b) => Number(!a.name.toLowerCase().startsWith(q)) - Number(!b.name.toLowerCase().startsWith(q)))
    .slice(0, limit)
}

/**
 * A chat's title from its first message: the request without the pleasantries, capitalized, cut
 * at a word ("hey can you fix the login bug please" → "Fix the login bug").
 */
export function titleFromPrompt(prompt: string): string {
  let t = prompt.replace(/\s+/g, ' ').trim()
  const lead = /^(hey|hi|hello|yo|ok(ay)?|so|please|pls|kindly|can you|could you|would you|will you|can u|i want you to|i need you to|i'd like you to|help me( to)?|let'?s)\b[\s,!.:-]*/i
  for (let i = 0; i < 4 && lead.test(t); i++) {
    const next = t.replace(lead, '')
    if (!next) break
    t = next
  }
  t = t.replace(/[\s,]*(please|pls|thanks|thank you|thx)[.!]*$/i, '').replace(/[?.!\s]+$/, '')
  if (!t) return 'New chat'
  t = t[0].toUpperCase() + t.slice(1)
  if (t.length <= 52) return t
  const cut = t.slice(0, 52)
  return (cut.lastIndexOf(' ') > 30 ? cut.slice(0, cut.lastIndexOf(' ')) : cut.slice(0, 50)).replace(/[,;:\s]+$/, '') + '…'
}

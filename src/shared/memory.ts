import type { ProviderId } from './types'

/**
 * Worky memory: lasting facts agents carry from chat to chat. Global memory is about the person
 * (how they like to work); project memory is about one folder (its conventions and decisions).
 * Pure helpers only, so they're unit-tested without Electron.
 */

export interface MemoryItem {
  id: string
  text: string
  createdAt: number
  updatedAt: number
  /** Who saved it: the person, or an agent on its own. */
  source: 'user' | 'agent'
  agent?: ProviderId
}

export interface MemorySnapshot {
  global: MemoryItem[]
  /** By project folder. */
  projects: Record<string, MemoryItem[]>
}

export type MemoryScope = 'global' | 'project'

export const MAX_MEMORY_CHARS = 400

/** Tidy a memory: one line, no trailing period fuss, capped. */
export function normalizeMemory(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .replace(/^[-*•\s]+/, '')
    .trim()
    .slice(0, MAX_MEMORY_CHARS)
}

const key = (t: string) =>
  normalizeMemory(t)
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim()

/** The memory this text repeats (same words, or one contains the other), if any. */
export function findDuplicate(list: MemoryItem[], text: string): MemoryItem | undefined {
  const k = key(text)
  if (!k) return undefined
  return list.find((m) => {
    const mk = key(m.text)
    return mk === k || (mk.length > 12 && k.includes(mk)) || (k.length > 12 && mk.includes(k))
  })
}

/** Secrets never go into memory. */
export function looksSensitive(text: string): boolean {
  return (
    /\b(sk|pk|rk|ghp|gho|ghs|xox[abp]|glpat|AKIA|AIza)[-_A-Za-z0-9]{12,}/.test(text) ||
    /\b(password|passwd|passcode|api[-_ ]?key|secret|token|private key|ssn|credit card|cvv)\b\s*(is|:|=)/i.test(text) ||
    /-----BEGIN [A-Z ]*PRIVATE KEY-----/.test(text) ||
    /\b\d{13,19}\b/.test(text)
  )
}

/**
 * A lasting instruction in the person's own message ("remember that I use pnpm", "from now on,
 * keep replies short"), with where it belongs. Worky saves these itself, whichever agent runs.
 */
export function explicitMemory(prompt: string, inProject: boolean): { text: string; scope: MemoryScope } | null {
  const first = prompt.trim().split(/\n/)[0] ?? ''
  const m =
    first.match(/^(?:please\s+)?(?:remember|note|keep in mind|don'?t forget)(?:\s+that)?[:,]?\s+(.{6,})$/i) ??
    first.match(/^(?:from now on|going forward|in future|always remember)[:,]?\s+(.{6,})$/i)
  if (!m) return null
  // "Remember to run the tests" is part of this task, not a lasting fact.
  if (/^to\s/i.test(m[1]) && !/\b(always|never|every time|whenever)\b/i.test(m[1])) return null
  let text = normalizeMemory(m[1].replace(/[.!]+$/, ''))
  if (!text || looksSensitive(text)) return null
  text = text.charAt(0).toUpperCase() + text.slice(1)
  const aboutProject = /\b(this|the) (project|repo|repository|codebase|app)\b|\bhere\b|\bin this folder\b/i.test(text)
  const aboutPerson = /^(I|I'm|I am|my|me)\b/i.test(text) || /\b(repl(y|ies)|answers?|respond|tone|emoji|explanations?|call me)\b/i.test(text)
  return { text, scope: aboutProject || (inProject && !aboutPerson) ? 'project' : 'global' }
}

/** Memories for an agent's instructions, newest first, within a character budget. */
export function memoryLines(list: MemoryItem[], budget: number): string[] {
  const out: string[] = []
  let used = 0
  for (const m of [...list].sort((a, b) => b.updatedAt - a.updatedAt)) {
    const line = `- ${m.text}`
    if (used + line.length > budget) break
    out.push(line)
    used += line.length
  }
  return out
}

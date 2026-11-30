import { app } from 'electron'
import { randomBytes } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { ProviderId } from '@shared/types'
import { findDuplicate, looksSensitive, normalizeMemory, type MemoryItem, type MemoryScope, type MemorySnapshot } from '@shared/memory'

/** Worky memory on disk (userData/memory.json): global facts about the person, and per-project ones. */

let data: MemorySnapshot = { global: [], projects: {} }
let loaded = false
let notify: (s: MemorySnapshot) => void = () => {}
const MAX_PER_SCOPE = 200

const file = () => join(app.getPath('userData'), 'memory.json')

function load() {
  if (loaded) return
  loaded = true
  try {
    if (existsSync(file())) {
      const j = JSON.parse(readFileSync(file(), 'utf8')) as MemorySnapshot
      data = { global: Array.isArray(j.global) ? j.global : [], projects: j.projects && typeof j.projects === 'object' ? j.projects : {} }
    }
  } catch {
    /* start fresh */
  }
}

let writing = Promise.resolve()
function persist() {
  const text = JSON.stringify(data, null, 1)
  writing = writing
    .then(async () => {
      await writeFile(file() + '.tmp', text, { mode: 0o600 })
      await rename(file() + '.tmp', file())
    })
    .catch(() => {})
  notify(snapshot())
}

export function snapshot(): MemorySnapshot {
  load()
  return { global: data.global, projects: data.projects }
}

function listFor(scope: MemoryScope, project?: string | null): MemoryItem[] | null {
  if (scope === 'global') return data.global
  if (!project) return null
  return (data.projects[project] ??= [])
}

/** Save a memory. Duplicates refresh the existing one instead of adding another. */
export function remember(text: string, scope: MemoryScope, opts: { project?: string | null; source: 'user' | 'agent'; agent?: ProviderId }): { item?: MemoryItem; error?: string; updated?: boolean } {
  load()
  const clean = normalizeMemory(text)
  if (clean.length < 4) return { error: 'That memory is empty.' }
  if (looksSensitive(clean)) return { error: 'Memory never stores passwords, keys or card numbers.' }
  const list = listFor(scope, opts.project)
  if (!list) return { error: 'This chat has no project, so save it as a user memory instead.' }
  const now = Date.now()
  const dup = findDuplicate(list, clean)
  if (dup) {
    // The newer wording usually says it better.
    Object.assign(dup, { text: clean.length >= dup.text.length ? clean : dup.text, updatedAt: now })
    persist()
    return { item: dup, updated: true }
  }
  const item: MemoryItem = { id: randomBytes(6).toString('hex'), text: clean, createdAt: now, updatedAt: now, source: opts.source, ...(opts.agent ? { agent: opts.agent } : {}) }
  list.push(item)
  if (list.length > MAX_PER_SCOPE) list.splice(0, list.length - MAX_PER_SCOPE)
  persist()
  return { item }
}

export function editMemory(id: string, text: string) {
  load()
  const clean = normalizeMemory(text)
  for (const list of [data.global, ...Object.values(data.projects)]) {
    const m = list.find((x) => x.id === id)
    if (m && clean && !looksSensitive(clean)) {
      Object.assign(m, { text: clean, updatedAt: Date.now(), source: 'user' })
      persist()
      return
    }
  }
}

export function forget(id: string) {
  load()
  data.global = data.global.filter((m) => m.id !== id)
  for (const [k, list] of Object.entries(data.projects)) {
    const next = list.filter((m) => m.id !== id)
    if (next.length) data.projects[k] = next
    else delete data.projects[k]
  }
  persist()
}

export function forgetAll(scope: 'global' | 'all') {
  load()
  data.global = []
  if (scope === 'all') data.projects = {}
  persist()
}

/** What a run should know: the person's memories and its project's. */
export function memoryForRun(project: string | null): { global: MemoryItem[]; project: MemoryItem[] } {
  load()
  return { global: data.global, project: project ? (data.projects[project] ?? []) : [] }
}

export function initMemory(onChange: (s: MemorySnapshot) => void) {
  notify = onChange
  load()
}

import { execFile } from 'node:child_process'
import type { ProactiveBrief, ProactiveItem } from '@shared/types'
import { getSettings } from './settings'
import { snapshot as memorySnapshot } from './memory'
import { completeJson } from './deepseek/api'
import { hasDeepSeekKey } from './deepseek/key'
import { gitBranch } from './files'

/**
 * Worky looks ahead. The renderer already knows what needs the person right now (a run waiting
 * on an approval, a failed run, a queued follow-up); this adds what only the main process can
 * see — the open project's git state and the person's memory — and, when a DeepSeek key is
 * saved, a short brief of next steps written by DeepSeek. Briefs are cached, so opening the
 * home screen never waits on the network twice in a row.
 */

export interface BriefInput {
  workspace: string | null
  /** Recent chats, newest first: title and how the last run ended. */
  recent: Array<{ title: string; status?: string; ago: string }>
  hour: number
  userName?: string
  force?: boolean
}

interface GitFacts {
  branch: string
  changed: number
  ahead: number
}

function gitFacts(root: string | null): Promise<GitFacts | null> {
  if (!root) return Promise.resolve(null)
  return new Promise((resolve) => {
    execFile('git', ['status', '--porcelain=1', '--branch'], { cwd: root, timeout: 2500, windowsHide: true, maxBuffer: 1024 * 1024 }, async (err, out) => {
      if (err) return resolve(null)
      const lines = String(out).split('\n').filter(Boolean)
      const head = lines[0]?.startsWith('##') ? lines.shift()! : ''
      const ahead = Number(head.match(/ahead (\d+)/)?.[1] ?? 0)
      resolve({ branch: await gitBranch(root), changed: lines.length, ahead })
    })
  })
}

const TTL = 45 * 60_000
let cache: { key: string; brief: ProactiveBrief } | null = null

function partOfDay(hour: number): 'morning' | 'afternoon' | 'evening' | 'night' {
  return hour < 5 ? 'night' : hour < 12 ? 'morning' : hour < 18 ? 'afternoon' : hour < 23 ? 'evening' : 'night'
}

/** Suggestions from the project's git state: always available, no network. */
function gitItems(git: GitFacts | null, workspace: string | null): ProactiveItem[] {
  if (!git || !workspace) return []
  const items: ProactiveItem[] = []
  if (git.changed > 0) {
    items.push({
      id: 'git-review',
      kind: 'review',
      title: `Review ${git.changed} uncommitted change${git.changed === 1 ? '' : 's'}`,
      detail: `On ${git.branch || 'this branch'}: bugs, risky edges and a commit message.`,
      prompt: 'Review my uncommitted changes like a senior engineer: bugs, risky edge cases and simpler options, most important first. Then propose a commit message.'
    })
  }
  if (git.ahead > 0) {
    items.push({
      id: 'git-ahead',
      kind: 'routine',
      title: `${git.ahead} commit${git.ahead === 1 ? '' : 's'} not pushed`,
      detail: 'Summarize them as a pull request description.',
      prompt: 'Summarize the commits on this branch that are not pushed yet as a clear pull request description: what changed, why, and how to test it.'
    })
  }
  return items
}

export async function proactiveBrief(input: BriefInput): Promise<ProactiveBrief> {
  const settings = getSettings()
  const git = await gitFacts(input.workspace)
  const local = gitItems(git, input.workspace)
  const part = partOfDay(input.hour)
  const name = input.userName?.trim().split(/\s+/)[0]
  const fallback: ProactiveBrief = {
    greeting: `Good ${part === 'night' ? 'evening' : part}${name ? `, ${name}` : ''}.`,
    items: local,
    at: Date.now(),
    source: 'local'
  }
  if (settings.proactive?.enabled === false || settings.proactive?.brief === false || !hasDeepSeekKey()) return fallback

  const key = JSON.stringify([input.workspace, part, git?.changed, input.recent.slice(0, 3).map((r) => r.title)])
  if (!input.force && cache && cache.key === key && Date.now() - cache.brief.at < TTL) return { ...cache.brief, items: [...local, ...cache.brief.items.filter((i) => !local.some((l) => l.id === i.id))] }

  const memory = memorySnapshot()
  const facts = [
    `Time: ${part} (${input.hour}:00), ${new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}.`,
    input.workspace ? `Open project: ${input.workspace}${git ? ` (branch ${git.branch || '?'}, ${git.changed} uncommitted files)` : ''}.` : 'No project open: everyday work.',
    memory.global.length ? `What Worky remembers about them:\n${memory.global.slice(0, 12).map((m) => `- ${m.text}`).join('\n')}` : '',
    input.workspace && memory.projects[input.workspace]?.length ? `About this project:\n${memory.projects[input.workspace].slice(0, 8).map((m) => `- ${m.text}`).join('\n')}` : '',
    input.recent.length ? `Recent chats (newest first):\n${input.recent.slice(0, 8).map((r) => `- ${r.title} (${r.ago}${r.status ? `, ${r.status}` : ''})`).join('\n')}` : 'No chats yet.'
  ]
    .filter(Boolean)
    .join('\n\n')

  try {
    const res = await completeJson<{ greeting?: string; items?: Array<{ title?: string; detail?: string; prompt?: string }> }>(
      'deepseek-flash',
      `You are Worky, a friendly, proactive desktop assistant with a small mascot. Suggest what the person might want to do next, based only on the facts given.
Return JSON: {"greeting": string, "items": [{"title": string, "detail": string, "prompt": string}]}.
- greeting: one warm, specific sentence under 14 words (use their first name if given; no emoji, no exclamation marks).
- items: exactly 3 concrete next steps. title under 7 words, starting with a verb. detail under 14 words. prompt: the full request Worky's agent should run, written as the person would ask.
- Prefer continuing recent work and the open project; include at most one general idea. Never invent facts about their files.`,
      facts
    )
    const items: ProactiveItem[] = (res.items ?? [])
      .filter((i) => i.title && i.prompt)
      .slice(0, 3)
      .map((i, n) => ({ id: `ai-${n}-${Date.now().toString(36)}`, kind: 'idea', title: String(i.title).slice(0, 80), detail: String(i.detail ?? '').slice(0, 140), prompt: String(i.prompt).slice(0, 1200) }))
    const brief: ProactiveBrief = { greeting: String(res.greeting || fallback.greeting).slice(0, 120), items, at: Date.now(), source: 'deepseek' }
    cache = { key, brief }
    return { ...brief, items: [...local, ...items] }
  } catch (err) {
    console.warn('[proactive] brief failed:', (err as Error).message)
    return fallback
  }
}

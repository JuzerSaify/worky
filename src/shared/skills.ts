import type { ProviderId } from './types'

/**
 * Agent skills: folders with a SKILL.md (a name, a description, then instructions), the format
 * Claude Code, Codex, OpenCode and Antigravity share. Worky finds the skills you made for any of
 * them and lists them for every agent, so a skill written for one works in all.
 */

export type SkillSource = 'claude' | 'codex' | 'agents' | 'opencode' | 'gemini'

export interface SkillInfo {
  name: string
  description: string
  /** The SKILL.md file. */
  path: string
  source: SkillSource
  /** In your home folder (all projects) or in a project. */
  scope: 'user' | 'project'
}

export const SKILL_SOURCE_LABEL: Record<SkillSource, string> = {
  claude: 'Claude Code',
  codex: 'Codex',
  agents: 'Shared (.agents)',
  opencode: 'OpenCode',
  gemini: 'Antigravity'
}

/** Folders to look in, relative to the home folder (user) or the project (project). */
export const SKILL_DIRS: Array<{ dir: string; source: SkillSource; scope: 'user' | 'project' }> = [
  { dir: '.claude/skills', source: 'claude', scope: 'user' },
  { dir: '.codex/skills', source: 'codex', scope: 'user' },
  { dir: '.agents/skills', source: 'agents', scope: 'user' },
  { dir: '.config/opencode/skills', source: 'opencode', scope: 'user' },
  { dir: '.config/opencode/skill', source: 'opencode', scope: 'user' },
  { dir: '.gemini/skills', source: 'gemini', scope: 'user' },
  { dir: '.claude/skills', source: 'claude', scope: 'project' },
  { dir: '.codex/skills', source: 'codex', scope: 'project' },
  { dir: '.agents/skills', source: 'agents', scope: 'project' },
  { dir: '.opencode/skills', source: 'opencode', scope: 'project' },
  { dir: '.opencode/skill', source: 'opencode', scope: 'project' },
  { dir: '.gemini/skills', source: 'gemini', scope: 'project' }
]

/** Skills each agent already loads by itself, so Worky doesn't list them twice. */
const NATIVE: Record<ProviderId, SkillSource[]> = {
  claude: ['claude'],
  codex: ['codex', 'agents'],
  opencode: ['opencode', 'claude'],
  agy: ['gemini', 'agents'],
  deepseek: []
}

/** Read `name` and `description` from a SKILL.md's YAML front matter (or its first heading/line). */
export function parseSkill(text: string, fallbackName: string): { name: string; description: string } {
  const fm = text.match(/^---\r?\n([\s\S]*?)\r?\n---/)
  let name = ''
  let description = ''
  if (fm) {
    const lines = fm[1].split(/\r?\n/)
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(/^(name|description):\s*(.*)$/)
      if (!m) continue
      let value = m[2].trim()
      // Folded / literal blocks ("description: >") continue on indented lines.
      if (/^[>|][-+]?$/.test(value)) {
        const parts: string[] = []
        while (i + 1 < lines.length && /^\s+\S/.test(lines[i + 1])) parts.push(lines[++i].trim())
        value = parts.join(' ')
      }
      value = value.replace(/^["']|["']$/g, '')
      if (m[1] === 'name') name = value
      else description = value
    }
  }
  if (!description) {
    const body = (fm ? text.slice(fm[0].length) : text).split(/\r?\n/).map((l) => l.trim())
    description = body.find((l) => l && !l.startsWith('#')) ?? ''
  }
  return { name: name || fallbackName, description: description.replace(/\s+/g, ' ').slice(0, 300) }
}

/** The skills an agent should be told about: everything it doesn't load natively and isn't turned off. */
export function skillsForAgent(all: SkillInfo[], provider: ProviderId, disabled: string[] = []): SkillInfo[] {
  const seen = new Set<string>()
  return all.filter((s) => {
    if (NATIVE[provider].includes(s.source) || disabled.includes(s.path)) return false
    const k = `${s.scope}:${s.name.toLowerCase()}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })
}

/** The agents that load a skill from this folder by themselves. */
export function nativeAgents(source: SkillSource): ProviderId[] {
  return (Object.keys(NATIVE) as ProviderId[]).filter((p) => NATIVE[p].includes(source))
}

/** "~/.agents/skills/brand-voice/SKILL.md" (yours) or ".claude/skills/x/SKILL.md" (a project's). */
export function skillPath(s: Pick<SkillInfo, 'path' | 'scope'>): string {
  const i = s.path.search(/[\\/]\.(claude|codex|agents|config|opencode|gemini)[\\/]/)
  if (i < 0) return s.path
  const rest = s.path.slice(i + 1).replace(/\\/g, '/')
  return s.scope === 'user' ? `~/${rest}` : rest
}

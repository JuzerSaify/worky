import { homedir } from 'node:os'
import { join } from 'node:path'
import { readdir, readFile, stat } from 'node:fs/promises'
import { parseSkill, SKILL_DIRS, type SkillInfo } from '@shared/skills'

/** Find SKILL.md files under every agent's skill folders, for the person and for a project. */

const cache = new Map<string, { at: number; list: SkillInfo[] }>()
const TTL = 60_000

async function scanDir(root: string, source: SkillInfo['source'], scope: SkillInfo['scope']): Promise<SkillInfo[]> {
  let entries: string[]
  try {
    entries = await readdir(root)
  } catch {
    return []
  }
  const out: SkillInfo[] = []
  for (const name of entries.slice(0, 200)) {
    const file = join(root, name, 'SKILL.md')
    try {
      const st = await stat(file)
      if (!st.isFile() || st.size > 512 * 1024) continue
      const head = (await readFile(file, 'utf8')).slice(0, 8000)
      const meta = parseSkill(head, name)
      out.push({ ...meta, path: file, source, scope })
    } catch {
      /* not a skill folder */
    }
  }
  return out
}

export async function discoverSkills(project?: string | null, force = false): Promise<SkillInfo[]> {
  const k = project ?? ''
  const hit = cache.get(k)
  if (hit && !force && Date.now() - hit.at < TTL) return hit.list
  const home = homedir()
  const jobs = SKILL_DIRS.filter((d) => d.scope === 'user' || project).map((d) => scanDir(join(d.scope === 'user' ? home : project!, d.dir), d.source, d.scope))
  const list = (await Promise.all(jobs)).flat().sort((a, b) => (a.scope === b.scope ? a.name.localeCompare(b.name) : a.scope === 'project' ? -1 : 1))
  cache.set(k, { at: Date.now(), list })
  return list
}

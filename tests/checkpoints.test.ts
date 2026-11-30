import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { beginCheckpoint, diffFile, endCheckpoint, initCheckpoints, undoRun } from '../src/main/checkpoints'

const dirs: string[] = []
const temp = (name: string) => {
  const d = mkdtempSync(join(tmpdir(), `worky-${name}-`))
  dirs.push(d)
  return d
}
const sh = (cwd: string, ...args: string[]) => execFileSync('git', args, { cwd, encoding: 'utf8' })

beforeAll(() => initCheckpoints(temp('data')))
afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })))

function seed(dir: string) {
  writeFileSync(join(dir, 'app.ts'), 'export const a = 1\n')
  writeFileSync(join(dir, 'old.txt'), 'remove me\n')
}

function agentEdits(dir: string) {
  writeFileSync(join(dir, 'app.ts'), 'export const a = 2\nexport const b = 3\n')
  writeFileSync(join(dir, 'new.ts'), 'export const c = 4\n')
  rmSync(join(dir, 'old.txt'))
}

describe.each([
  ['a git repository', true],
  ['a plain folder (shadow repository)', false]
])('checkpoints in %s', (_, isRepo) => {
  let dir = ''
  beforeAll(() => {
    dir = temp(isRepo ? 'repo' : 'plain')
    seed(dir)
    if (isRepo) {
      sh(dir, 'init', '-q')
      sh(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'add', '.')
      sh(dir, '-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-qm', 'init')
    }
  })

  it('lists exactly what the run changed', async () => {
    expect((await beginCheckpoint(`run-a-${isRepo}`, dir)).ok).toBe(true)
    agentEdits(dir)
    const files = await endCheckpoint(`run-a-${isRepo}`)
    expect(files).toEqual([
      { path: 'app.ts', status: 'modified', additions: 2, deletions: 1 },
      { path: 'new.ts', status: 'added', additions: 1, deletions: 0 },
      { path: 'old.txt', status: 'deleted', additions: 0, deletions: 1 }
    ])
    if (isRepo) expect(sh(dir, 'status', '--porcelain')).toContain('?? new.ts') // the user's index is untouched
  })

  it('shows a unified diff for one file', async () => {
    const diff = await diffFile(`run-a-${isRepo}`, 'app.ts')
    expect(diff).toContain('-export const a = 1')
    expect(diff).toContain('+export const b = 3')
  })

  it('refuses to overwrite files edited after the run unless forced', async () => {
    writeFileSync(join(dir, 'app.ts'), 'export const a = 99 // my own edit\n')
    const blocked = await undoRun(`run-a-${isRepo}`)
    expect(blocked).toEqual({ restored: [], conflicts: ['app.ts'] })
    expect(readFileSync(join(dir, 'app.ts'), 'utf8')).toContain('my own edit')

    const one = await undoRun(`run-a-${isRepo}`, { paths: ['new.ts'] })
    expect(one.restored).toEqual(['new.ts'])
    expect(existsSync(join(dir, 'new.ts'))).toBe(false)

    const forced = await undoRun(`run-a-${isRepo}`, { force: true })
    expect(forced.restored.sort()).toEqual(['app.ts', 'new.ts', 'old.txt'])
    expect(readFileSync(join(dir, 'app.ts'), 'utf8')).toBe('export const a = 1\n')
    expect(readFileSync(join(dir, 'old.txt'), 'utf8')).toBe('remove me\n')
  })

  it('reports no changes for a read-only run', async () => {
    expect((await beginCheckpoint(`run-b-${isRepo}`, dir)).ok).toBe(true)
    expect(await endCheckpoint(`run-b-${isRepo}`)).toEqual([])
  })
})

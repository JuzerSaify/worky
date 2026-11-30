import { execFile } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'
import type { ChangedFile, UndoResult } from '@shared/types'
import { childEnv, resolveCommand } from './util/exec'

/**
 * Checkpoints: a snapshot of the workspace before each run, so every change an agent makes can
 * be reviewed and undone — whatever tools the agent used.
 *
 * Snapshots are git trees written through a temporary index, so the user's own index, stash and
 * branches are never touched. A folder that is not a git repository gets a private "shadow"
 * repository under Worky's data folder. Undo writes the old file contents back from the snapshot
 * (and deletes files the run created); it refuses files edited again since the run unless forced.
 */

interface Checkpoint {
  runId: string
  cwd: string
  /** Shadow repository for folders that aren't git repos; undefined = the folder's own repo. */
  gitDir?: string
  /** The repository's own index file, copied as a starting point for snapshots. */
  index?: string
  before: string
  after?: string
  files?: ChangedFile[]
  createdAt: number
}

const IGNORE = ['node_modules/', '.venv/', 'venv/', '__pycache__/', 'dist/', 'build/', 'out/', 'release/', '.next/', '.nuxt/', 'target/', '.gradle/', '.cache/', '*.log', '.DS_Store', 'Thumbs.db']
const MAX_UNTRACKED = 20_000

let storeDir = ''
const checkpoints = new Map<string, Checkpoint>()

export function initCheckpoints(dataDir: string) {
  storeDir = join(dataDir, 'checkpoints')
  mkdirSync(storeDir, { recursive: true })
  try {
    const saved: Checkpoint[] = JSON.parse(readFileSync(join(storeDir, 'index.json'), 'utf8'))
    for (const c of saved) checkpoints.set(c.runId, c)
  } catch {
    /* first run */
  }
}

function persist() {
  // Keep the newest 300 runs; older snapshots stay in git but are no longer offered for undo.
  const list = [...checkpoints.values()].sort((a, b) => b.createdAt - a.createdAt).slice(0, 300)
  writeFileSync(join(storeDir, 'index.json'), JSON.stringify(list))
}

const IDENT = { GIT_AUTHOR_NAME: 'Worky', GIT_AUTHOR_EMAIL: 'checkpoints@worky.local', GIT_COMMITTER_NAME: 'Worky', GIT_COMMITTER_EMAIL: 'checkpoints@worky.local' }

function git(args: string[], opts: { cwd: string; gitDir?: string; env?: Record<string, string>; buffer?: boolean }): Promise<string | Buffer> {
  const bin = resolveCommand('git')
  if (!bin) return Promise.reject(new Error('git is not installed'))
  const full = opts.gitDir ? ['--git-dir', opts.gitDir, '--work-tree', opts.cwd, ...args] : args
  return new Promise((done, fail) => {
    execFile(
      bin,
      full,
      { cwd: opts.cwd, env: { ...childEnv(), ...IDENT, GIT_OPTIONAL_LOCKS: '0', ...opts.env }, maxBuffer: 64 * 1024 * 1024, encoding: opts.buffer ? 'buffer' : 'utf8', windowsHide: true },
      (err, stdout, stderr) => (err ? fail(new Error(String(stderr || err.message).trim())) : done(stdout as any))
    )
  })
}
const gitText = async (args: string[], opts: Parameters<typeof git>[1]) => String(await git(args, opts))

/** The folder's own repository (and its index file), or a shadow repository for a plain folder. */
async function repoFor(cwd: string): Promise<{ gitDir?: string; index?: string }> {
  try {
    // One git call answers both questions.
    const [inside, index] = (await gitText(['rev-parse', '--is-inside-work-tree', '--git-path', 'index'], { cwd })).trim().split(/\r?\n/)
    if (inside === 'true') return { index: resolve(cwd, index) }
  } catch {
    /* not a repository */
  }
  const gitDir = join(storeDir, 'shadow', createHash('sha1').update(resolve(cwd)).digest('hex').slice(0, 16) + '.git')
  if (!existsSync(join(gitDir, 'HEAD'))) {
    mkdirSync(gitDir, { recursive: true })
    await gitText(['init', '--quiet', '--bare', gitDir], { cwd })
    mkdirSync(join(gitDir, 'info'), { recursive: true })
    writeFileSync(join(gitDir, 'info', 'exclude'), IGNORE.join('\n') + '\n')
  }
  return { gitDir }
}

/**
 * Write the current state of the work tree as a git tree, through a throwaway index.
 * Trees are enough to diff and restore from, so no commit object is needed.
 */
async function snapshot(cwd: string, gitDir: string | undefined, realIndex?: string): Promise<string> {
  const index = join(tmpdir(), `worky-index-${randomBytes(6).toString('hex')}`)
  try {
    // Start from the repo's own index so unchanged files aren't re-hashed.
    if (realIndex && existsSync(realIndex)) copyFileSync(realIndex, index)
    const env = { GIT_INDEX_FILE: index }
    await git(['add', '-A', '--', '.'], { cwd, gitDir, env })
    return (await gitText(['write-tree'], { cwd, gitDir, env })).trim()
  } finally {
    rmSync(index, { force: true })
  }
}

/** Keep a snapshot reachable (so git gc can't drop it) without holding up the run. */
function pin(runId: string, which: 'before' | 'after', tree: string, cwd: string, gitDir?: string) {
  void gitText(['update-ref', `refs/worky/${runId}/${which}`, tree], { cwd, gitDir }).catch(() => {})
}

/** Snapshot before a run. Returns false (no checkpoint) when git is missing or the folder is huge. */
export async function beginCheckpoint(runId: string, cwd: string): Promise<{ ok: boolean; reason?: string }> {
  if (!storeDir) return { ok: false, reason: 'not initialised' }
  if (!resolveCommand('git')) return { ok: false, reason: 'Install git to enable undo and change review.' }
  try {
    const { gitDir, index } = await repoFor(cwd)
    if (gitDir) {
      // A plain folder has no index to start from; very large ones would make every run slow.
      const untracked = (await gitText(['ls-files', '--others', '--exclude-standard', '-z', '--', '.'], { cwd, gitDir })).split('\0').filter(Boolean).length
      if (untracked > MAX_UNTRACKED) return { ok: false, reason: `This folder has over ${MAX_UNTRACKED.toLocaleString()} files, so checkpoints are off for it.` }
    }
    const before = await snapshot(cwd, gitDir, index)
    pin(runId, 'before', before, cwd, gitDir)
    checkpoints.set(runId, { runId, cwd, gitDir, index, before, createdAt: Date.now() })
    persist()
    return { ok: true }
  } catch (err: any) {
    return { ok: false, reason: String(err?.message ?? err).split('\n')[0] }
  }
}

function parseChanges(nameStatus: string, numstat: string): ChangedFile[] {
  const counts = new Map<string, { add: number; del: number; binary: boolean }>()
  const ns = numstat.split('\0')
  for (let i = 0; i < ns.length; i++) {
    const m = ns[i].match(/^(-|\d+)\t(-|\d+)\t(.*)$/)
    if (!m) continue
    counts.set(m[3], { add: m[1] === '-' ? 0 : Number(m[1]), del: m[2] === '-' ? 0 : Number(m[2]), binary: m[1] === '-' })
  }
  const parts = nameStatus.split('\0').filter(Boolean)
  const files: ChangedFile[] = []
  for (let i = 0; i + 1 < parts.length; i += 2) {
    const code = parts[i][0]
    const path = parts[i + 1]
    const c = counts.get(path)
    files.push({
      path,
      status: code === 'A' ? 'added' : code === 'D' ? 'deleted' : 'modified',
      additions: c?.add ?? 0,
      deletions: c?.del ?? 0,
      ...(c?.binary ? { binary: true } : {})
    })
  }
  return files.sort((a, b) => a.path.localeCompare(b.path))
}

/** Snapshot after a run and list what changed. */
export async function endCheckpoint(runId: string): Promise<ChangedFile[] | null> {
  const cp = checkpoints.get(runId)
  if (!cp) return null
  try {
    const after = await snapshot(cp.cwd, cp.gitDir, cp.index)
    pin(runId, 'after', after, cp.cwd, cp.gitDir)
    const opts = { cwd: cp.cwd, gitDir: cp.gitDir }
    const [nameStatus, numstat] =
      after === cp.before
        ? ['', '']
        : await Promise.all([
            gitText(['diff', '--no-renames', '--name-status', '-z', cp.before, after], opts),
            gitText(['diff', '--no-renames', '--numstat', '-z', cp.before, after], opts)
          ])
    cp.after = after
    cp.files = parseChanges(nameStatus, numstat)
    persist()
    return cp.files
  } catch {
    return null
  }
}

/** Unified diff of one file between the run's before and after snapshots. */
export async function diffFile(runId: string, path: string): Promise<string> {
  const cp = checkpoints.get(runId)
  if (!cp?.after) throw new Error('No checkpoint for this run')
  return gitText(['diff', '--no-renames', '--no-color', '-U3', cp.before, cp.after, '--', path], { cwd: cp.cwd, gitDir: cp.gitDir })
}

function inside(cwd: string, path: string): string {
  const abs = resolve(cwd, path)
  if (abs !== resolve(cwd) && !abs.startsWith(resolve(cwd) + sep)) throw new Error(`Refusing to touch ${path}: outside the workspace`)
  return abs
}

/**
 * Put files back the way they were before the run. Files edited again since the run are
 * reported as conflicts and left alone unless `force` is set.
 */
export async function undoRun(runId: string, opts: { paths?: string[]; force?: boolean } = {}): Promise<UndoResult> {
  const cp = checkpoints.get(runId)
  if (!cp?.after || !cp.files) return { restored: [], conflicts: [], error: 'No checkpoint for this run' }
  const targets = cp.files.filter((f) => !opts.paths || opts.paths.includes(f.path))
  if (!targets.length) return { restored: [], conflicts: [] }
  const g = { cwd: cp.cwd, gitDir: cp.gitDir }
  try {
    // Has anyone touched these files since the run ended?
    const now = await snapshot(cp.cwd, cp.gitDir, cp.index)
    const touched = (await gitText(['diff', '--no-renames', '--name-only', '-z', cp.after, now, '--', ...targets.map((f) => f.path)], g)).split('\0').filter(Boolean)
    if (touched.length && !opts.force) return { restored: [], conflicts: touched }
    const restored: string[] = []
    for (const f of targets) {
      const abs = inside(cp.cwd, f.path)
      if (f.status === 'added') {
        rmSync(abs, { force: true })
      } else {
        const content = (await git(['show', `${cp.before}:${f.path}`], { ...g, buffer: true })) as Buffer
        mkdirSync(dirname(abs), { recursive: true })
        writeFileSync(abs, content)
      }
      restored.push(f.path)
    }
    return { restored, conflicts: [] }
  } catch (err: any) {
    return { restored: [], conflicts: [], error: String(err?.message ?? err).split('\n')[0] }
  }
}

export function checkpointFiles(runId: string): ChangedFile[] | undefined {
  return checkpoints.get(runId)?.files
}

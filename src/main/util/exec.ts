import { spawn, execFile, type ChildProcess, type SpawnOptions } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, join, extname } from 'node:path'

const isWin = process.platform === 'win32'

/**
 * GUI apps (especially on macOS) don't inherit the user's shell PATH, and agent CLIs
 * install themselves into many different places. Build a PATH that finds them all.
 */
export function enhancedPath(): string {
  const home = homedir()
  const current = (process.env.PATH || process.env.Path || '').split(delimiter).filter(Boolean)
  const extra: string[] = []
  if (isWin) {
    const appData = process.env.APPDATA || join(home, 'AppData', 'Roaming')
    const localAppData = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local')
    extra.push(
      join(home, '.local', 'bin'),
      join(appData, 'npm'),
      join(localAppData, 'agy', 'bin'),
      join(localAppData, 'Programs', 'claude'),
      join(localAppData, 'Microsoft', 'WinGet', 'Links'),
      join(home, '.bun', 'bin'),
      join(home, '.opencode', 'bin'),
      join(home, 'scoop', 'shims'),
      join(localAppData, 'pnpm'),
      join(localAppData, 'Volta', 'bin')
    )
  } else {
    extra.push(
      join(home, '.local', 'bin'),
      join(home, '.claude', 'local'),
      join(home, '.opencode', 'bin'),
      join(home, '.bun', 'bin'),
      join(home, '.npm-global', 'bin'),
      join(home, '.volta', 'bin'),
      join(home, '.cargo', 'bin'),
      join(home, 'Library', 'pnpm'),
      join(home, '.local', 'share', 'pnpm'),
      '/opt/homebrew/bin',
      '/usr/local/bin',
      '/usr/bin',
      '/bin'
    )
  }
  const seen = new Set<string>()
  return [...current, ...extra]
    .filter((p) => {
      const key = isWin ? p.toLowerCase() : p
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    .join(delimiter)
}

export function childEnv(extra: Record<string, string> = {}): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env, ...extra }
  env.PATH = enhancedPath()
  if (isWin) env.Path = env.PATH
  // Make CLIs behave like they're in a capable, colour-free terminal.
  env.NO_COLOR = '1'
  env.FORCE_COLOR = '0'
  env.TERM = env.TERM || 'xterm-256color'
  delete env.ELECTRON_RUN_AS_NODE
  return env
}

function isFile(p: string): boolean {
  try {
    return statSync(p).isFile()
  } catch {
    return false
  }
}

/** Resolve a command on the enhanced PATH. Prefers native .exe over .cmd shims on Windows. */
export function resolveCommand(command: string, override?: string): string | null {
  if (override && existsSync(override)) return override
  const dirs = enhancedPath().split(delimiter)
  const exts = isWin ? ['.exe', '.cmd', '.bat', '.ps1', ''] : ['']
  for (const ext of exts) {
    for (const dir of dirs) {
      const candidate = join(dir, command + ext)
      if (isFile(candidate)) {
        if (ext === '.ps1') continue // can't be spawned directly; a .cmd shim usually sits beside it
        return candidate
      }
    }
  }
  return null
}

/** Windows .cmd / .bat shims must go through cmd.exe; quote every argument for it. */
function needsShell(bin: string): boolean {
  if (!isWin) return false
  const ext = extname(bin).toLowerCase()
  return ext === '.cmd' || ext === '.bat'
}

function quoteForCmd(arg: string): string {
  if (arg === '') return '""'
  if (!/[\s"&|<>^()%!,;=]/.test(arg)) return arg
  // Escape embedded quotes for the MSVCRT argv parser, then wrap.
  const escaped = arg.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\+)$/, '$1$1')
  return `"${escaped}"`
}

/**
 * npm installs CLIs on Windows as `.cmd` shims that just call `node <script> %*` (or an .exe).
 * Resolving the shim lets us spawn the real target directly — no cmd.exe, so prompts and
 * system instructions with quotes, newlines or `%` reach the CLI byte-for-byte.
 */
const shimCache = new Map<string, { bin: string; prefix: string[] } | null>()

function resolveShim(cmdPath: string): { bin: string; prefix: string[] } | null {
  if (shimCache.has(cmdPath)) return shimCache.get(cmdPath)!
  let result: { bin: string; prefix: string[] } | null = null
  try {
    const text = readFileSync(cmdPath, 'utf8')
    const m = text.match(/"%(?:~dp0|dp0%)\\?([^"]+?)"\s+%\*/i)
    if (m) {
      const target = join(dirname(cmdPath), m[1].replace(/^\\+/, ''))
      if (existsSync(target)) {
        const ext = extname(target).toLowerCase()
        if (ext === '.exe') {
          result = { bin: target, prefix: [] }
        } else {
          const localNode = join(dirname(cmdPath), 'node.exe')
          const node = existsSync(localNode) ? localNode : resolveCommand('node')
          if (node && extname(node).toLowerCase() === '.exe') result = { bin: node, prefix: [target] }
        }
      }
    }
  } catch {
    result = null
  }
  shimCache.set(cmdPath, result)
  return result
}

export interface SpawnedProcess {
  child: ChildProcess
  /** True when arguments had to be routed through cmd.exe (long prompts must use stdin). */
  viaShell: boolean
}

export function spawnCli(bin: string, args: string[], opts: SpawnOptions): SpawnedProcess {
  if (needsShell(bin)) {
    const shim = resolveShim(bin)
    if (shim) {
      const child = spawn(shim.bin, [...shim.prefix, ...args], { ...opts, shell: false, windowsHide: true })
      return { child, viaShell: false }
    }
    const line = [quoteForCmd(bin), ...args.map(quoteForCmd)].join(' ')
    const child = spawn(line, [], { ...opts, shell: true, windowsHide: true })
    return { child, viaShell: true }
  }
  const child = spawn(bin, args, { ...opts, shell: false, windowsHide: true, detached: !isWin })
  return { child, viaShell: false }
}

export function canPassArgsSafely(bin: string): boolean {
  return !needsShell(bin) || resolveShim(bin) !== null
}

/** Kill a process and everything it spawned. */
export function killTree(child: ChildProcess): void {
  if (!child.pid || child.exitCode !== null) return
  if (isWin) {
    execFile('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true }, () => {})
    return
  }
  try {
    process.kill(-child.pid, 'SIGTERM')
  } catch {
    child.kill('SIGTERM')
  }
  setTimeout(() => {
    if (child.exitCode === null) {
      try {
        process.kill(-child.pid!, 'SIGKILL')
      } catch {
        child.kill('SIGKILL')
      }
    }
  }, 2500).unref()
}

/** Run a short command and capture its output (used for --version probes). */
export function probe(bin: string, args: string[], timeoutMs = 8000): Promise<{ ok: boolean; out: string }> {
  return new Promise((resolve) => {
    let out = ''
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      resolve({ ok, out: out.trim() })
    }
    let proc: SpawnedProcess
    try {
      proc = spawnCli(bin, args, { env: childEnv(), stdio: ['ignore', 'pipe', 'pipe'] })
    } catch (err) {
      out = String(err)
      finish(false)
      return
    }
    const timer = setTimeout(() => {
      killTree(proc.child)
      finish(false)
    }, timeoutMs)
    proc.child.stdout?.on('data', (d) => (out += d.toString()))
    proc.child.stderr?.on('data', (d) => (out += d.toString()))
    proc.child.on('error', (err) => {
      clearTimeout(timer)
      out = String(err)
      finish(false)
    })
    proc.child.on('close', (code) => {
      clearTimeout(timer)
      finish(code === 0)
    })
  })
}

#!/usr/bin/env node
// Record a real headless session from an agent CLI as a test fixture.
//
//   npm run record:session -- <claude|codex|agy|opencode> <name> "<prompt>"
//
// Writes tests/fixtures/<agent>/<name>.jsonl — the CLI's raw stdout, one JSON event per line.
// The agent runs read-only. Review the file before committing it: it can contain paths and file
// contents from your machine.
import { spawn } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const [agent, name, ...words] = process.argv.slice(2)
const prompt = words.join(' ')
const AGENTS = {
  claude: { cmd: 'claude', args: ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--permission-mode', 'plan'], stdin: prompt },
  codex: { cmd: 'codex', args: ['exec', '--json', '--skip-git-repo-check', '--sandbox', 'read-only', '-'], stdin: prompt },
  agy: { cmd: 'agy', args: ['--input-format', 'stream-json', '--output-format', 'stream-json'], stdin: JSON.stringify({ event: 'user', message: { content: prompt } }) + '\n' },
  opencode: { cmd: 'opencode', args: ['run', '--format', 'json', prompt] }
}

const spec = AGENTS[agent]
if (!spec || !name || !prompt) {
  console.error('Usage: npm run record:session -- <claude|codex|agy|opencode> <name> "<prompt>"')
  process.exit(1)
}

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'tests', 'fixtures', agent, `${name}.jsonl`)
const child = spawn(spec.cmd, spec.args, { stdio: ['pipe', 'pipe', 'inherit'], shell: process.platform === 'win32' })
let data = ''
child.stdout.on('data', (chunk) => {
  data += chunk
  process.stdout.write('.')
})
if (spec.stdin !== undefined) child.stdin.write(spec.stdin)
child.stdin.end()
child.on('error', (err) => {
  console.error(`\nCould not start ${spec.cmd}: ${err.message}`)
  process.exit(1)
})
child.on('close', (code) => {
  const lines = data.split(/\r?\n/).filter((l) => l.trim().startsWith('{'))
  mkdirSync(dirname(out), { recursive: true })
  writeFileSync(out, lines.join('\n') + '\n')
  console.log(`\n${spec.cmd} exited with code ${code}. Wrote ${lines.length} events to ${out}`)
})

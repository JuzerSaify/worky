// Writes release-body.md: this version's CHANGELOG.md section, then the download notes.
// The app shows the same section as "What's new", so the two never drift apart.
import { readFileSync, writeFileSync } from 'node:fs'

const version = JSON.parse(readFileSync('package.json', 'utf8')).version
const changelog = readFileSync('CHANGELOG.md', 'utf8')
const esc = version.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const head = new RegExp(`^##[ \\t]+\\[?v?${esc}\\]?(?:[ \\t].*)?$`, 'm').exec(changelog)
let notes = ''
if (head) {
  const rest = changelog.slice(head.index + head[0].length)
  const next = rest.search(/^##\s/m)
  notes = (next >= 0 ? rest.slice(0, next) : rest).trim()
}
if (!notes) console.warn(`CHANGELOG.md has no section for ${version}; the release will only have download notes.`)

const download = `## Download

- **Worky-Setup-${version}.exe** — installer (recommended). Adds Start menu and desktop shortcuts, and updates itself.
- **Worky-${version}-Portable.exe** — runs without installing.

Worky runs on DeepSeek with your own API key. There's no other app or command-line tool to install or sign in to: setup walks you through creating a key at [platform.deepseek.com](https://platform.deepseek.com/api_keys), and DeepSeek bills your account by usage.

> This build is not code-signed yet, so Windows SmartScreen may warn on first run. Choose **More info → Run anyway**.`

writeFileSync('release-body.md', (notes ? `${notes}\n\n---\n\n` : '') + download + '\n')
console.log(`release-body.md written for ${version}${notes ? '' : ' (no changelog section)'}`)

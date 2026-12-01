import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import type { AgentEvent } from '@shared/types'
import {
  canInstallQuietly,
  htmlToText,
  isNewerVersionText,
  notesFromReleaseBody,
  progressText,
  releaseNotesFor,
  updateKind,
  type QuietInstallCheck
} from '@shared/update'
import { describeStep, plainToolName, shortFolder, summarizeSteps, tidyPath } from '@shared/steps'
import { ADAPTERS } from '../src/main/providers/adapters'

describe('small and normal updates', () => {
  it('treats only a patch bump as small', () => {
    expect(updateKind('0.6.0', '0.6.1')).toBe('small')
    expect(updateKind('0.6.3', '0.6.10')).toBe('small')
    expect(updateKind('0.6.1', '0.7.0')).toBe('normal')
    expect(updateKind('0.9.4', '1.0.0')).toBe('normal')
    expect(updateKind('0.6.0', '0.6.1-beta.1')).toBe('normal')
    expect(updateKind('0.6.1', '0.6.1')).toBe('normal')
  })

  const away: QuietInstallCheck = { kind: 'small', silentOn: true, activeRuns: 0, waitingOnPerson: false, idleSeconds: 900, locked: false, minimized: false, failedBefore: false }

  it('installs a small update only while the person is away and nothing is running', () => {
    expect(canInstallQuietly(away)).toBe(true)
    expect(canInstallQuietly({ ...away, idleSeconds: 30, locked: true })).toBe(true)
    expect(canInstallQuietly({ ...away, idleSeconds: 150, minimized: true })).toBe(true)
    expect(canInstallQuietly({ ...away, idleSeconds: 150 })).toBe(false) // at the computer, Worky visible
    expect(canInstallQuietly({ ...away, activeRuns: 1 })).toBe(false)
    expect(canInstallQuietly({ ...away, waitingOnPerson: true })).toBe(false)
  })

  it('never installs a normal update on its own, or one that failed before, or with silent updates off', () => {
    expect(canInstallQuietly({ ...away, kind: 'normal' })).toBe(false)
    expect(canInstallQuietly({ ...away, failedBefore: true })).toBe(false)
    expect(canInstallQuietly({ ...away, silentOn: false })).toBe(false)
  })

  it('finds a version’s notes in the changelog, and every release has some', () => {
    const changelog = '# Changelog\n\n## 0.6.1\n- Fix A\n\n## [0.6.0] - 2026-12-01\n### New\n- Thing\n\n## 0.5.0\n- Old'
    expect(releaseNotesFor(changelog, '0.6.0')).toBe('### New\n- Thing')
    expect(releaseNotesFor(changelog, 'v0.6.1')).toBe('- Fix A')
    expect(releaseNotesFor(changelog, '0.6.10')).toBeNull()
    const version = JSON.parse(readFileSync('package.json', 'utf8')).version
    expect(releaseNotesFor(readFileSync('CHANGELOG.md', 'utf8'), version), `CHANGELOG.md needs a section for ${version}`).toBeTruthy()
  })

  it('drops the download instructions from a release body', () => {
    expect(notesFromReleaseBody('### New\n- Thing\n\n---\n\n## Download\n- exe')).toBe('### New\n- Thing')
    expect(notesFromReleaseBody('## Download\n- exe')).toBeNull()
    expect(htmlToText('<h3>New</h3><ul><li>Fast &amp; quiet</li></ul>')).toBe('### New\n\n- Fast & quiet')
  })

  it('shows download progress in one unit', () => {
    expect(progressText(12_300_000, 98_400_000, 3_100_000)).toBe('12 of 98 MB · 3.1 MB/s')
    expect(progressText(820_000, 98_400_000)).toBe('0.8 of 98 MB')
    expect(isNewerVersionText('2.1.320', '2.1.300 (Claude Code)')).toBe(true)
    expect(isNewerVersionText('0.200.0', 'codex-cli 0.200.0')).toBe(false)
    expect(isNewerVersionText(undefined, '1.0.0')).toBe(false)
  })
})

describe('the work log', () => {
  it('names every agent’s tools in plain words, also in older chats', () => {
    expect(plainToolName('read_file')).toBe('Read file')
    expect(plainToolName('list_dir')).toBe('List files')
    expect(plainToolName('grep_search')).toBe('Search code')
    expect(plainToolName('multi_replace_file_content')).toBe('Edit file')
    expect(plainToolName('some_new_tool')).toBe('Some new tool')
    expect(plainToolName('Linear · Create issue')).toBe('Linear · Create issue')
  })

  it('shows a file by name, its folder quietly, home as ~', () => {
    const path = 'C:\\Users\\fattani computer\\.gemini\\config\\plugins\\data-agent-kit-plugin\\skills\\data-agent-kit\\SKILL.md'
    expect(tidyPath(path)).toBe('~/.gemini/config/plugins/data-agent-kit-plugin/skills/data-agent-kit/SKILL.md')
    const v = describeStep({ name: 'Read file', title: path, status: 'done' })
    expect(v).toMatchObject({ kind: 'read', verb: 'Read', target: 'SKILL.md', mono: true })
    expect(v.where!.length).toBeLessThanOrEqual(36)
    expect(v.where).toMatch(/^…\/.*data-agent-kit$/)
    expect(describeStep({ name: 'Edit file', title: '/work/app/src/login.ts', status: 'running' }, '/work/app')).toMatchObject({ verb: 'Editing', target: 'login.ts', where: 'src' })
    expect(shortFolder('a/b')).toBe('a/b')
  })

  it('describes commands, searches, pages and apps the way people read them', () => {
    expect(describeStep({ name: 'Run command', title: 'pnpm   test', status: 'done' })).toMatchObject({ verb: 'Ran', target: 'pnpm test', mono: true })
    expect(describeStep({ name: 'Search code', title: 'useAuth', status: 'done' })).toMatchObject({ verb: 'Searched for', target: '“useAuth”' })
    expect(describeStep({ name: 'Open page', title: 'https://www.youtube.com/results?q=lofi', status: 'done' })).toMatchObject({ verb: 'Opened', target: 'youtube.com/results' })
    expect(describeStep({ name: 'Linear · Create issue', title: 'Fix login', status: 'done', connector: 'linear' })).toMatchObject({ kind: 'app', verb: 'Create issue', target: 'Fix login', where: 'Linear' })
    expect(describeStep({ name: 'List files', title: '.', status: 'done' }).target).toBe('the project')
  })

  it('sums a run up in one line, most telling first', () => {
    const s = (name: string, title = '') => ({ name, title, status: 'done' })
    expect(summarizeSteps([s('Read file', 'a.ts'), s('Read file', 'b.ts'), s('Run command', 'x'), s('Search code', 'q'), s('Find files', '*.ts')])).toBe('Ran a command, read 2 files and searched twice')
    expect(summarizeSteps([s('Edit file', 'a.ts'), s('Edit file', 'a.ts'), s('Edit file', 'b.ts'), s('Write file', 'c.md'), s('Run command', 'x'), s('Run command', 'y'), s('Read file', 'a.ts')])).toBe(
      'Edited 2 files, created a file and ran 2 commands'
    )
    expect(summarizeSteps([s('Linear · Create issue')], () => 'Linear')).toBe('Used Linear')
    expect(summarizeSteps([s('Update plan')])).toBe('1 step')
  })

  it('reads Antigravity’s steps with their real parameter names', () => {
    const events: AgentEvent[] = []
    const p = ADAPTERS.agy.parser('r', (e) => events.push(e))
    p.line(JSON.stringify({ event: 'step_update', step_update: { step_type: 'tool', step_index: 1, state: 'DONE', tool_info: { name: 'read_file', parameters: { AbsolutePath: 'C:\\x\\SKILL.md' } } } }))
    p.line(JSON.stringify({ event: 'step_update', step_update: { step_type: 'tool', step_index: 2, state: 'DONE', tool_info: { name: 'list_dir', parameters: { DirectoryPath: 'C:\\x\\src' } } } }))
    const tools = events.filter((e) => e.type === 'tool') as Array<Extract<AgentEvent, { type: 'tool' }>>
    expect(tools.map((t) => [t.name, t.title])).toEqual([
      ['Read file', 'C:\\x\\SKILL.md'],
      ['List files', 'C:\\x\\src']
    ])
  })
})

describe('apps in the work log', async () => {
  const { resolveApp, normalizeServer, serverLabel, appById } = await import('@shared/apps')
  const { connectorOf } = await import('../src/main/providers/adapters')
  it('recognises apps connected in the agents themselves, not just through Worky', () => {
    expect(normalizeServer('claude_ai_Google_Drive')).toBe('googledrive')
    expect(resolveApp('claude_ai_Gmail')).toBe('app:gmail')
    expect(resolveApp('github-mcp')).toBe('app:github')
    expect(resolveApp('Google_Drive')).toBe('app:google_drive')
    expect(resolveApp('claude_ai_Supabase')).toBe('supabase') // a Worky connector by name
    expect(resolveApp('my_internal_tools')).toBeUndefined()
    expect(serverLabel('claude_ai_my_tools')).toBe('My tools')
    expect(appById('app:gmail')?.name).toBe('Gmail')
  })
  it('tags each agent’s tool names with the app', () => {
    expect(connectorOf('mcp__linear__create_issue')).toBe('linear')
    expect(connectorOf('mcp__claude_ai_Gmail__search_threads')).toBe('app:gmail')
    expect(connectorOf('mcp__worky__browser_click')).toBeUndefined()
    expect(connectorOf('github_create_pull_request')).toBe('app:github') // OpenCode
    expect(connectorOf('read_file')).toBeUndefined()
  })
  it('names their steps by the app', () => {
    const events: AgentEvent[] = []
    const p = ADAPTERS.claude.parser('r', (e) => events.push(e))
    p.line(JSON.stringify({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'mcp__claude_ai_Gmail__search_threads', input: { query: 'invoice' } }] } }))
    expect(events.find((e) => e.type === 'tool')).toMatchObject({ name: 'Gmail · Search threads', connector: 'app:gmail', title: 'invoice' })
  })
})

describe('summaries with several apps', () => {
  it('lists apps the way people say them', () => {
    const s = (connector: string, name: string) => ({ name: `${name} · Search`, title: 'x', status: 'done', connector })
    const names: Record<string, string> = { 'app:gmail': 'Gmail', 'app:google_drive': 'Google Drive', 'app:github': 'GitHub', linear: 'Linear' }
    expect(summarizeSteps([s('app:gmail', 'Gmail'), s('app:google_drive', 'Google Drive'), s('app:github', 'GitHub'), s('linear', 'Linear')], (id) => names[id])).toBe('Used Gmail, Google Drive and 2 more')
    expect(summarizeSteps([s('app:gmail', 'Gmail'), s('linear', 'Linear')], (id) => names[id])).toBe('Used Gmail and Linear')
  })
})

describe('agent plans', async () => {
  const { parsePlan } = await import('@shared/steps')
  it('reads Claude Code and OpenCode to-do lists', () => {
    const input = JSON.stringify({ todos: [{ content: 'Find the bug', status: 'completed' }, { content: 'Fix it', status: 'in_progress' }, { content: 'Test it', status: 'pending' }] })
    expect(parsePlan({ input })).toEqual([
      { text: 'Find the bug', status: 'done' },
      { text: 'Fix it', status: 'active' },
      { text: 'Test it', status: 'todo' }
    ])
  })
  it('reads what survives of a clipped list', () => {
    const input = '{"todos":[{"content":"Find the bug","status":"completed","activeForm":"x"},{"content":"Fix \\"it\\"","status":"in_progress","activeForm":"y"},{"content":"Tes'
    expect(parsePlan({ input })).toEqual([
      { text: 'Find the bug', status: 'done' },
      { text: 'Fix "it"', status: 'active' }
    ])
  })
  it('reads Codex plans, treating the first open item as the current one', () => {
    expect(parsePlan({ output: '☑ Read the code\n☐ Change the handler\n☐ Run tests' })).toEqual([
      { text: 'Read the code', status: 'done' },
      { text: 'Change the handler', status: 'active' },
      { text: 'Run tests', status: 'todo' }
    ])
    expect(parsePlan({ input: '{}', output: '' })).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { COMMANDS, composerTrigger, matchCommands, rankFiles, titleFromPrompt } from '@shared/composer'

describe('@ files', () => {
  const files = ['src/server/login.ts', 'src/ui/LoginForm.tsx', 'docs/login-flow.md', 'package.json', 'src/server/auth.ts', 'test/login.test.ts']
  it('puts file-name matches first, then path matches, then skipped letters', () => {
    expect(rankFiles(files, 'login').map((f) => f.path).slice(0, 3)).toEqual(['src/server/login.ts', 'test/login.test.ts', 'docs/login-flow.md'])
    expect(rankFiles(files, 'server/a')[0].path).toBe('src/server/auth.ts')
    expect(rankFiles(files, 'lgnts')[0].path).toBe('src/server/login.ts')
    expect(rankFiles(files, 'zzz')).toEqual([])
    expect(rankFiles(files, '')[0].path).toBe('package.json') // shallow first when nothing is typed
    expect(rankFiles(['a\\b\\c.ts'], 'c')[0]).toEqual({ path: 'a/b/c.ts', name: 'c.ts' })
  })
  it('knows when the caret is in a mention or a command', () => {
    expect(composerTrigger('look at @src/lo', 15)).toEqual({ kind: 'file', query: 'src/lo', start: 8 })
    expect(composerTrigger('@', 1)).toEqual({ kind: 'file', query: '', start: 0 })
    expect(composerTrigger('mail me@example.com', 19)).toBeNull()
    expect(composerTrigger('/rev', 4)).toEqual({ kind: 'command', query: 'rev', start: 0 })
    expect(composerTrigger('see /rev', 8)).toBeNull()
  })
})

describe('/ commands', () => {
  it('matches by name first, then by description', () => {
    expect(matchCommands(COMMANDS, 're')[0].name).toBe('review')
    expect(matchCommands(COMMANDS, 'tests')[0].name).toBe('test')
    expect(matchCommands(COMMANDS, '')).toHaveLength(8)
  })
})

describe('chat titles', () => {
  it('reads like a subject line', () => {
    expect(titleFromPrompt('hey can you fix the login bug please')).toBe('Fix the login bug')
    expect(titleFromPrompt('Could you help me write a cover letter?')).toBe('Write a cover letter')
    expect(titleFromPrompt('hey')).toBe('Hey')
    expect(titleFromPrompt('   ')).toBe('New chat')
    const long = titleFromPrompt('Refactor the authentication module so sessions are stored in Redis and add tests for expiry')
    expect(long.length).toBeLessThanOrEqual(53)
    expect(long.endsWith('…')).toBe(true)
    expect(long).not.toMatch(/\s…$/)
  })
})

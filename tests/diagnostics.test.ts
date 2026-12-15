import { describe, expect, it } from 'vitest'
import { diagnosticsText, issueUrl, osLabel, redact, ISSUES_URL, type DiagnosticsSnapshot } from '../src/shared/diagnostics'

describe('redact', () => {
  it('takes out the home folder and user name, in either slash style', () => {
    const who = { home: 'C:\\Users\\sam', user: 'sam' }
    expect(redact('Failed to open C:\\Users\\sam\\Documents\\a.txt', who)).toBe('Failed to open ~\\Documents\\a.txt')
    expect(redact('at C:/Users/sam/AppData/x.js:1', who)).toBe('at ~/AppData/x.js:1')
    expect(redact('Signed in as sam on this PC', who)).toBe('Signed in as <user> on this PC')
    expect(redact('/home/sam/project', { home: '/home/sam', user: 'sam' })).toBe('~/project')
  })

  it('leaves short user names alone, so ordinary words survive', () => {
    expect(redact('an error in the app', { user: 'an' })).toBe('an error in the app')
  })

  it('takes out keys, tokens, secrets in links, emails and long hashes', () => {
    expect(redact('key sk-abcdefghijklmnop1234 rejected')).toBe('key sk-<redacted> rejected')
    expect(redact('ghp_abcdefghijklmnopqrstuvwxyz used')).toBe('ghp_<redacted> used')
    expect(redact('Authorization: Bearer abc.def-ghi_jkl123456')).toBe('Authorization: Bearer <redacted>')
    expect(redact('GET https://x.io/cb?code=abc123&state=ok')).toBe('GET https://x.io/cb?code=<redacted>&state=ok')
    expect(redact('mail me at someone.else@example.com please')).toBe('mail me at <email> please')
    expect(redact(`commit ${'a1'.repeat(20)}`)).toBe('commit <hex>')
  })

  it('keeps ordinary error text as it is', () => {
    const t = 'DeepSeek returned 500: Internal Server Error (request took 12 s)'
    expect(redact(t, { home: '/home/sam', user: 'sam' })).toBe(t)
  })
})

describe('osLabel', () => {
  it('names Windows 10 and 11 by build number', () => {
    expect(osLabel('win32', '10.0.19045')).toBe('Windows 10')
    expect(osLabel('win32', '10.0.22631')).toBe('Windows 11')
  })
  it('names macOS with its version, and Linux', () => {
    expect(osLabel('darwin', '24.1.0', '15.1')).toBe('macOS 15.1')
    expect(osLabel('darwin', '24.1.0')).toBe('macOS')
    expect(osLabel('linux', '6.8.0')).toBe('Linux')
  })
})

const snap: DiagnosticsSnapshot = {
  version: '0.9.3',
  electron: '45.0.0',
  os: 'Windows 11',
  arch: 'x64',
  locale: 'en-US',
  settings: { Model: 'auto', Effort: 'medium' },
  errors: [{ at: Date.UTC(2026, 11, 1, 9, 30), source: 'server', message: 'DeepSeek returned 503' }],
  crashes: [{ id: 'c1', at: Date.UTC(2026, 11, 1, 9, 31), kind: 'main', message: 'Cannot read x', stack: 'Error: Cannot read x\n    at f (main.js:1)', version: '0.9.3' }]
}

describe('diagnosticsText', () => {
  it('lists the version, system, settings, errors and crashes', () => {
    const t = diagnosticsText(snap)
    expect(t).toContain('- Worky 0.9.3 (Electron 45.0.0)')
    expect(t).toContain('- Windows 11, x64, en-US')
    expect(t).toContain('- Model: auto')
    expect(t).toContain('2026-12-01 09:30 [server] DeepSeek returned 503')
    expect(t).toContain('main (Worky 0.9.3): Cannot read x')
    expect(t).toContain('at f (main.js:1)')
  })
  it('leaves out empty sections', () => {
    const t = diagnosticsText({ ...snap, errors: [], crashes: [] })
    expect(t).not.toContain('Recent errors')
    expect(t).not.toContain('Recent crashes')
  })
})

describe('issueUrl', () => {
  it('fills in the bug form', () => {
    const url = new URL(issueUrl({ title: 'Stops halfway', what: 'It stopped', version: '0.9.3', os: 'Windows 11', extra: 'logs' }))
    expect(`${url.origin}${url.pathname}`).toBe(ISSUES_URL)
    expect(url.searchParams.get('template')).toBe('bug_report.yml')
    expect(url.searchParams.get('title')).toBe('Stops halfway')
    expect(url.searchParams.get('what')).toBe('It stopped')
    expect(url.searchParams.get('version')).toBe('0.9.3')
    expect(url.searchParams.get('os')).toBe('Windows 11')
    expect(url.searchParams.get('extra')).toBe('logs')
    expect(url.searchParams.has('steps')).toBe(false)
  })
  it('picks one of the form’s options for the system', () => {
    expect(new URL(issueUrl({ title: 't', what: 'w', version: '1', os: 'macOS 15.1' })).searchParams.get('os')).toBe('macOS')
  })
  it('shortens long diagnostics so the link still opens', () => {
    const extra = 'line of a long log\n'.repeat(2000)
    const url = issueUrl({ title: 't', what: 'w', version: '1', os: 'Linux', extra })
    expect(url.length).toBeLessThanOrEqual(7_500)
    expect(new URL(url).searchParams.get('extra')).toContain('shortened')
  })
})

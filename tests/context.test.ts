import { describe, expect, it } from 'vitest'
import { describeLayout, type LayoutEntry } from '../src/main/agent/context'

const d = (name: string, children?: LayoutEntry[]): LayoutEntry => ({ name, dir: true, children })
const f = (name: string): LayoutEntry => ({ name, dir: false })

describe('describeLayout', () => {
  it('lists folders first, opens the ones that hold code, and skips build output', () => {
    const line = describeLayout([f('package.json'), d('node_modules', [f('x')]), d('dist'), d('src', [f('index.ts'), d('lib')]), d('docs', [f('a.md')]), f('README.md')])
    expect(line).toBe('docs/, src/ (lib/, index.ts), package.json, README.md')
  })
  it('stays short in a big project', () => {
    const many = Array.from({ length: 80 }, (_, i) => f(`file${String(i).padStart(2, '0')}.txt`))
    const kids = Array.from({ length: 40 }, (_, i) => f(`mod${i}.ts`))
    const line = describeLayout([d('src', kids), ...many])
    expect(line).toMatch(/^src\/ \(mod0\.ts, .*, … \d+ more\)/)
    expect(line).toMatch(/… \d+ more$/)
    expect(line.split(', ').length).toBeLessThan(60)
  })
  it('gives nothing for an empty folder', () => {
    expect(describeLayout([])).toBe('')
  })
})

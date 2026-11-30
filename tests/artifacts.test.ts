import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { compileReact, composeArtifact } from '../src/main/artifacts/compose'
import { artifactFromArgs, slug, typeForPath } from '../src/main/artifacts/tool'

const dir = mkdtempSync(join(tmpdir(), 'worky-art-'))
afterAll(() => rmSync(dir, { recursive: true, force: true }))

describe('React artifacts', () => {
  it('compiles TSX with imports into CommonJS for the runtime', () => {
    const out = compileReact(`import { useState } from 'react'\nimport { Check } from 'lucide-react'\nexport default function App(): JSX.Element { const [n, setN] = useState<number>(0); return <button className="p-2" onClick={() => setN(n + 1)}><Check /> {n}</button> }`)
    expect('code' in out).toBe(true)
    const code = (out as { code: string }).code
    expect(code).toMatch(/require\(['"]react['"]\)/)
    expect(code).toMatch(/require\(['"]lucide-react['"]\)/)
    expect(code).toMatch(/require\(['"]react\/jsx-runtime['"]\)/)
    expect(code).not.toContain('<button')
  })

  it('runs the compiled module and finds an unexported App', () => {
    const out = compileReact(`function App() { return null }`) as { code: string }
    const module = { exports: {} as any }
    new Function('require', 'module', 'exports', out.code)(() => ({ jsx: () => null }), module, module.exports)
    expect(typeof module.exports.default).toBe('function')
  })

  it('reports syntax errors instead of throwing', () => {
    const out = compileReact('export default function App() { return <div> }')
    expect('error' in out).toBe(true)
  })

  it('composes a page that loads the runtime and escapes closing script tags', () => {
    const html = composeArtifact('react', 'export default () => <p>{"</script><script>alert(1)</script>"}</p>', 'dark')
    expect(html).toContain('worky-artifact://app/runtime/runtime.js')
    expect(html).toContain('worky-artifact://app/runtime/tailwind.js')
    expect(html).toContain('class="dark')
    // Only the page's own four script elements open or close; the payload's tags are escaped.
    expect(html.match(/<script/g)?.length).toBe(4)
    expect(html.match(/<\/script>/g)?.length).toBe(4)
  })
})

describe('other artifact pages', () => {
  it('adds the bridge to a full HTML document and wraps fragments', () => {
    const full = composeArtifact('html', '<!doctype html><html><head><title>x</title></head><body>Hi</body></html>', 'light')
    expect(full.indexOf('worky-artifact')).toBeLessThan(full.indexOf('<title>'))
    expect(composeArtifact('html', '<h1>Hello</h1>', 'light')).toMatch(/<html>.*<head>.*<\/head><body><h1>Hello<\/h1>/s)
  })

  it('loads mermaid with the source as data, not markup', () => {
    const page = composeArtifact('mermaid', 'graph TD; A-->B; B-->"</script>"', 'light')
    expect(page).toContain('mermaid.js')
    expect(page).toContain("theme:\"neutral\"")
    expect(page).not.toContain('"</script>"')
  })
})

describe('worky_artifact arguments', () => {
  it('validates and fills in an id from the title', () => {
    expect(artifactFromArgs({ title: 'Pricing Page!', type: 'html', content: '<h1>x</h1>' }, dir)).toEqual({ id: 'pricing-page', title: 'Pricing Page!', type: 'html', content: '<h1>x</h1>' })
    expect(artifactFromArgs({ title: 'x', type: 'pdf', content: 'a' }, dir)).toHaveProperty('error')
    expect(artifactFromArgs({ title: 'x', type: 'html' }, dir)).toHaveProperty('error')
    expect(artifactFromArgs({ type: 'html', content: 'a' }, dir)).toHaveProperty('error')
  })

  it('reads a workspace file and infers its type', () => {
    writeFileSync(join(dir, 'flow.mmd'), 'graph TD; A-->B')
    writeFileSync(join(dir, 'main.py'), 'print(1)')
    expect(artifactFromArgs({ title: 'Flow', type: '', path: 'flow.mmd' }, dir)).toMatchObject({ type: 'mermaid', content: 'graph TD; A-->B', path: join(dir, 'flow.mmd') })
    expect(artifactFromArgs({ title: 'Main', type: 'code', path: 'main.py' }, dir)).toMatchObject({ type: 'code', language: 'py' })
    expect(artifactFromArgs({ title: 'Nope', type: 'html', path: 'missing.html' }, dir)).toHaveProperty('error')
  })

  it('maps file extensions and slugs', () => {
    expect(typeForPath('/a/b/page.HTML')).toBe('html')
    expect(typeForPath('App.tsx')).toBe('react')
    expect(typeForPath('data.csv')).toBe('csv')
    expect(typeForPath('notes.txt')).toBeUndefined()
    expect(slug('  Q3 Sales — Dashboard ')).toBe('q3-sales-dashboard')
  })
})

// Builds the sandboxed artifact runtime into resources/artifact/:
//   runtime.js  React, ReactDOM, lucide-react and recharts for React artifacts (IIFE)
//   mermaid.js  Mermaid, for diagram artifacts
//   tailwind.js Tailwind's in-browser compiler, so artifacts can use utility classes
import { build } from 'vite'
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'resources', 'artifact')
const require = createRequire(import.meta.url)
mkdirSync(out, { recursive: true })

await build({
  configFile: false,
  root,
  logLevel: 'warn',
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    outDir: out,
    emptyOutDir: false,
    minify: true,
    sourcemap: false,
    reportCompressedSize: false,
    lib: { entry: join(root, 'src/artifact-runtime/index.ts'), formats: ['iife'], name: 'WorkyArtifactRuntime', fileName: () => 'runtime.js' }
  }
})

copyFileSync(require.resolve('mermaid/dist/mermaid.min.js'), join(out, 'mermaid.js'))
copyFileSync(join(dirname(require.resolve('@tailwindcss/browser/package.json')), 'dist', 'index.global.js'), join(out, 'tailwind.js'))

for (const f of ['runtime.js', 'mermaid.js', 'tailwind.js']) {
  const p = join(out, f)
  if (!existsSync(p)) throw new Error(`missing ${f}`)
  console.log(`artifact ${f.padEnd(12)} ${(statSync(p).size / 1024).toFixed(0)} KB`)
}

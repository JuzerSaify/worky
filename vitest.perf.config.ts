import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

/** Step and task timings on a pretend desktop and a scripted model (npm run test:perf). */
export default defineConfig({
  resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
  test: {
    include: ['tests/perf/**/*.perf.ts'],
    environment: 'node',
    testTimeout: 600_000,
    fileParallelism: false
  }
})

import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

/** Live checks against the real DeepSeek API (npm run test:live). They need DEEPSEEK_API_KEY. */
export default defineConfig({
  resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
  test: {
    include: ['tests/live/**/*.live.test.ts'],
    environment: 'node',
    testTimeout: 180_000,
    hookTimeout: 30_000,
    // One retry absorbs a passing network hiccup; a real break fails twice.
    retry: 1,
    // One at a time keeps well inside DeepSeek's rate limits.
    fileParallelism: false
  }
})

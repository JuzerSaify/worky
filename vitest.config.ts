import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
  test: {
    include: ['tests/**/*.test.ts'],
    // The live DeepSeek checks run on their own (npm run test:live).
    exclude: ['tests/live/**', 'node_modules/**'],
    environment: 'node'
  }
})

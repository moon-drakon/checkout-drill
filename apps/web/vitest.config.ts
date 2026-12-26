import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// The tests read the engine source, so they do not need a build first.
export default defineConfig({
  resolve: { alias: { '@checkout-drill/drills': fileURLToPath(new URL('../drills/src/index.ts', import.meta.url)) } },
  test: { include: ['test/**/*.test.ts'] },
})

import swc from 'unplugin-swc'
import { defineConfig } from 'vitest/config'

// Nest reads constructor types from decorator metadata. SWC writes that metadata.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: { include: ['test/**/*.test.ts'] },
})

import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const renderer = fileURLToPath(new URL('./src/renderer/src', import.meta.url))

export default defineConfig({
  resolve: {
    alias: { '@renderer': renderer, '@': renderer }
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx', 'scripts/checks/**/*.test.mjs'],
    setupFiles: ['./src/renderer/src/test/setup-dom.ts'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.{ts,tsx}'],
      exclude: [
        'src/**/*.test.{ts,tsx}',
        'src/**/*.d.ts',
        'src/renderer/src/test/**',
        'src/renderer/src/components/ui/**',
        'src/renderer/src/lib/highlighter.tsx',
        'src/renderer/src/hooks/use-highlighted-code.ts',
        'src/renderer/src/hooks/use-mobile.ts'
      ],
      reporter: ['text-summary', 'json-summary'],
      reportsDirectory: 'coverage',
      // Ratchet floor measured on 2026-12-30. Raise as coverage improves; never
      // lower without an explicit owner decision (see docs/TESTING.md).
      thresholds: {
        statements: 43.5,
        branches: 40.5,
        functions: 37,
        lines: 45
      }
    }
  }
})

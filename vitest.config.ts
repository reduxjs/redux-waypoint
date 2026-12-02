import { configDefaults, defineConfig } from 'vitest/config'

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    include: ['packages/*/test/**/*.test.ts'],
    // Browser suites start built servers with node:test and run under pnpm test:browser.
    exclude: [...configDefaults.exclude, 'packages/waypoint-vite/test/browser/**'],
    typecheck: {
      enabled: true,
      include: ['packages/*/test/**/*.test-d.ts'],
      tsconfig: './tsconfig.tools.json',
    },
  },
})

import { configDefaults, defineConfig } from 'vitest/config'

import { sourceAliases } from './packages/waypoint-vite/test/source-aliases.ts'

export default defineConfig({
  resolve: { tsconfigPaths: true, alias: sourceAliases },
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

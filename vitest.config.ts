import { configDefaults, defineConfig } from 'vitest/config'

import { sourceAliases } from './packages/waypoint-vite/test/source-aliases.ts'

// The workspace pins Vitest, as recommended by its experimental typechecking notice.
process.env.VITEST_DISABLE_EXPERIMENTAL_LOG = '1'

export default defineConfig({
  resolve: { tsconfigPaths: true, alias: sourceAliases },
  test: {
    include: ['packages/*/test/**/*.test.ts', 'tools/release/test/**/*.test.ts', 'website/*/test/**/*.test.ts'],
    // Browser suites start built servers with node:test and run under pnpm test:browser.
    exclude: [...configDefaults.exclude, 'packages/waypoint-vite/test/browser/**'],
    // Keep unexpected test output visible with Vitest's non-interactive reporter too.
    silent: false,
    typecheck: {
      enabled: true,
      include: ['packages/*/test/**/*.test-d.ts'],
      tsconfig: './tsconfig.tools.json',
    },
  },
})

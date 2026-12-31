import { defineConfig } from 'tsdown'

import shared from '../../tsdown.config.ts'

export default defineConfig({
  ...shared,
  entry: [
    'src/index.ts',
    'src/authoring.ts',
    'src/query.ts',
    'src/server/query.ts',
    'src/jsx-runtime.ts',
    'src/jsx-dev-runtime.ts',
    'src/server/index.ts',
    'src/internal/hydration.ts',
    { 'internal/selection': 'src/internal/route-selection.ts' },
    'src/internal/navigation.ts',
  ],
  tsconfig: './tsconfig.server.json',
  // The Vite integration registers client references by their navigation module paths.
  unbundle: true,
})

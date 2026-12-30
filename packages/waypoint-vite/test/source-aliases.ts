import { fileURLToPath } from 'node:url'

// Workspace tests run before package builds. The packed-consumer test resolves the same imports via npm exports.
export const sourceAliases = [
  ...['jsx-runtime', 'jsx-dev-runtime'].map((entry) => ({
    find: '@reduxjs/waypoint/' + entry,
    replacement: fileURLToPath(new URL(`../../waypoint/src/${entry}.ts`, import.meta.url)),
  })),
  {
    find: '@reduxjs/waypoint/query',
    replacement: fileURLToPath(new URL('../../waypoint/src/server/query.ts', import.meta.url)),
  },
  {
    find: '@reduxjs/waypoint/internal/selection',
    replacement: fileURLToPath(new URL('../../waypoint/src/internal/route-selection.ts', import.meta.url)),
  },
  {
    find: '@reduxjs/waypoint/internal/navigation',
    replacement: fileURLToPath(new URL('../../waypoint/src/internal/navigation.ts', import.meta.url)),
  },
  {
    find: '@reduxjs/waypoint/internal/hydration',
    replacement: fileURLToPath(new URL('../../waypoint/src/internal/hydration.ts', import.meta.url)),
  },
  {
    find: '@reduxjs/waypoint/internal/server',
    replacement: fileURLToPath(new URL('../../waypoint/src/server/index.ts', import.meta.url)),
  },
  { find: '@reduxjs/waypoint', replacement: fileURLToPath(new URL('../../waypoint/src/index.ts', import.meta.url)) },
]

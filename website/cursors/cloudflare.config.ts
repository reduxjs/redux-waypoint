import { defineConfig, exports, triggers } from 'cf/config'

import * as entrypoint from './src/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'redux-waypoint-cursors',
    entrypoint,
    compatibilityDate: '2026-12-17',
    workersDev: false,
    exports: { CursorRoom: exports.durableObject({ storage: 'sqlite' }) },
    triggers: [triggers.fetch({ pattern: 'waypoint.reduxjs.org/cursors/*', zone: 'reduxjs.org' })],
  },
})

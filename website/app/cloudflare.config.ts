import { defineConfig } from 'cf/config'

import * as entrypoint from './server.ts' with { type: 'cf-worker' }
import { worker } from './worker.config.ts'

// Infer the Worker's exports from the same module that Waypoint loads.
export default defineConfig({ worker: { ...worker, entrypoint } })

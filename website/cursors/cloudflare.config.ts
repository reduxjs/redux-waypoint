import { defineConfig } from 'cf/config'

import { worker } from '../app/worker.config.ts'
import * as entrypoint from './src/index.ts' with { type: 'cf-worker' }

// Local workerd and its generated types. Production and previews are packaged by the website.
export default defineConfig({ worker: { ...worker, entrypoint } })

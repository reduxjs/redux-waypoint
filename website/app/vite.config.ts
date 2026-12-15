import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

import { routes } from './routes'

export default defineConfig({
  publicDir: '../shared/public',
  // Workspace checks replace built packages while the site may be running.
  server: { watch: { ignored: ['**/packages/*/dist/**'] } },
  plugins: [waypoint({ routes })],
})

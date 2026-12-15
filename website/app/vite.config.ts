import { cloudflare } from '@reduxjs/waypoint-cloudflare'
import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

import { routes } from './routes'

export default defineConfig(({ mode }) => ({
  publicDir: '../shared/public',
  // Workspace checks replace built packages while the site may be running.
  server: { watch: { ignored: ['**/packages/*/dist/**'] } },
  plugins: [
    waypoint({ routes }),
    mode === 'cloudflare' &&
      cloudflare({
        name: 'redux-waypoint',
        domains: ['waypoint.reduxjs.org'],
        staticAssets: { docs: '../docs/dist' },
      }),
  ],
}))

import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

import { routes } from './routes'

export default defineConfig({
  plugins: [waypoint({ routes, store: './store.ts', middleware: './middleware.server.ts' })],
  environments: {
    // Waypoint generates the browser entry, so Vite only discovers RTK Query when the first page loads it. Prebundle it
    // so development doesn't reload that page.
    client: { optimizeDeps: { include: ['@reduxjs/toolkit/query/react'] } },
  },
})

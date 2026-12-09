import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

import { routes } from './routes'

export default defineConfig({
  plugins: [waypoint({ routes, store: './store.ts', middleware: './middleware.server.ts' })],
})

import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

// This app has no routes.ts or routes.js, so Waypoint discovers pages and layouts in routes/.
export default defineConfig({
  plugins: [waypoint()],
})

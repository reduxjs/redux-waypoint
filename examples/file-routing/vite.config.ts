import { waypoint } from '@reduxjs/waypoint-vite'
import { defineConfig } from 'vite'

// With no options, Waypoint discovers the pages and layouts in `routes/`.
export default defineConfig({
  plugins: [waypoint()],
})

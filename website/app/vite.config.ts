import { cloudflare } from '@reduxjs/waypoint-cloudflare'
import { waypoint } from '@reduxjs/waypoint-vite'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

// Managed modules cannot be imported as raw assets. Only the RSC highlighter needs this excerpt.
const reviews = readFileSync(new URL('./components/rendering/Reviews.tsx', import.meta.url), 'utf8')
  .split('// Excerpt')[1]
  ?.split('// End')[0]
  ?.trim()

const preview = process.env.WAYPOINT_PREVIEW === 'true'

export default defineConfig(({ mode }) => ({
  environments: { rsc: { define: { __REVIEWS_EXCERPT__: JSON.stringify(reviews) } } },
  publicDir: '../shared/public',
  define: { 'import.meta.env.WAYPOINT_PREVIEW': preview },
  // Workspace checks replace built packages while the site may be running.
  server: { watch: { ignored: ['**/packages/*/dist/**'] } },
  plugins: [
    waypoint(),
    mode === 'cloudflare' &&
      cloudflare({
        name: 'redux-waypoint',
        domains: ['waypoint.reduxjs.org'],
        preview,
        previewUrls: true,
        staticAssets: { docs: '../docs/dist' },
      }),
  ],
}))

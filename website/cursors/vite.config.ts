import { cloudflare } from '@cloudflare/vite-plugin'
import { defineConfig } from 'vite'

// Miniflare otherwise fetches sample geolocation data on startup, even without remote bindings.
process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false'

export default defineConfig({
  plugins: [cloudflare({ persistState: false, remoteBindings: false, inspectorPort: false })],
  server: { host: '127.0.0.1', port: 8788 },
})

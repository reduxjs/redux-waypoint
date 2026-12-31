import { cloudflare } from '@reduxjs/waypoint-cloudflare'
import { waypoint } from '@reduxjs/waypoint-vite'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

import { compilePost } from './blog/compile'
import { worker } from './worker.config'

// Managed modules cannot be imported as raw assets. Only the RSC highlighter needs this excerpt.
const reviews = readFileSync(new URL('./components/rendering/Reviews.tsx', import.meta.url), 'utf8')
  .split('// Excerpt')[1]
  ?.split('// End')[0]
  ?.trim()

const blog = fileURLToPath(new URL('../../blog', import.meta.url))
const preview = process.env.WAYPOINT_PREVIEW === 'true'

export default defineConfig(({ command, mode, isPreview }) => {
  const development = command === 'serve' && !isPreview
  const useWorker = development || mode === 'cloudflare'
  const productionWorker = mode === 'cloudflare' && !preview

  // Don't fetch sample geolocation data when starting local workerd.
  if (development) process.env.CLOUDFLARE_CF_FETCH_ENABLED = 'false'

  return {
    environments: {
      rsc: {
        define: { __REVIEWS_EXCERPT__: JSON.stringify(reviews) },
        build: { sourcemap: productionWorker },
      },
      ssr: { build: { sourcemap: productionWorker } },
    },
    resolve: { alias: { '@blog': blog } },
    publicDir: '../shared/public',
    define: { 'import.meta.env.WAYPOINT_PREVIEW': preview },
    // Workspace checks replace built packages while the site may be running.
    server: { watch: { ignored: ['**/packages/*/dist/**'] } },
    plugins: [
      waypoint(useWorker ? {} : { server: false }),
      {
        name: 'blog-posts',
        // Compile Markdown before the RSC transforms scan prose mentioning "use client" or "use server".
        enforce: 'pre',
        applyToEnvironment: (environment) => environment.name === 'rsc',
        configureServer(server) {
          // The blog lives outside the app root. Watch the directory so new files invalidate the glob too.
          server.watcher.add(blog)
        },
        async transform(source, id) {
          if (!id.endsWith('.md?post')) return

          const post = await compilePost(id.slice(0, -'?post'.length), source)
          // The generated module contains only data. No executable code maps back to the Markdown.
          return { code: `export default ${JSON.stringify(post)}`, map: { mappings: '' } }
        },
      },
      useWorker &&
        cloudflare({
          ...worker,
          domains: ['waypoint.reduxjs.org'],
          preview,
          previewUrls: true,
          ...(productionWorker && {
            observability: { enabled: true, redactQueryString: true, issues: { enabled: true } },
          }),
          staticAssets: { docs: '../docs/dist' },
        }),
    ],
  }
})

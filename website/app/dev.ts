import type { ViteDevServer } from 'vite'

import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

/** Run both Vite servers in the same process so tests and local development share the proxy and shutdown path. */
export async function startDevServers() {
  const worker = await createServer({ root: fileURLToPath(new URL('../cursors/', import.meta.url)) })
  let app: ViteDevServer | undefined

  async function close() {
    await Promise.all([app?.close(), worker.close()])
  }

  try {
    await worker.listen()
    const target = worker.resolvedUrls?.local[0]
    if (!target) throw new Error('Missing local cursor Worker URL')

    app = await createServer({
      root: import.meta.dirname,
      configLoader: 'runner',
      server: { proxy: { '/cursors/': { target, ws: true, changeOrigin: true } } },
    })
    await app.listen()
    const url = app.resolvedUrls?.local[0]
    if (!url) throw new Error('Missing local website URL')

    return { url, close }
  } catch (error) {
    await close()
    throw error
  }
}

if (import.meta.main) {
  const { url, close } = await startDevServers()
  console.log('Redux Waypoint', url)
  process.once('SIGINT', close)
}

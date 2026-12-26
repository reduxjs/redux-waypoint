import type { InlineConfig } from 'vite'

import { readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder, createServer, isRunnableDevEnvironment } from 'vite'
import { expect, test } from 'vitest'

import { waypoint } from '../src'
import { entries } from '../src/application-entries'
import { copyDevelopmentFixture } from './development-fixture'
import { sourceAliases } from './source-aliases'

type Handler = (request: Request) => Promise<Response>

/** Start cold, then load a page in the same process. Both layouts must keep their middleware state. */
async function checkApplication(handle: Handler) {
  const url = 'https://example.test/reports'
  const headers = {
    Accept: 'text/x-component',
    'X-Waypoint-Component': 'components/Summary.tsx',
    'X-Waypoint-Component-Props': '{}',
    'Sec-Fetch-Site': 'same-origin',
  }
  const first = await handle(new Request(url + '/42', { headers }))
  expect(first.status).toBe(200)
  expect(first.headers.get('Content-Type')).toBe('application/json')
  expect(first.headers.get('X-Reports')).toBe('1')
  expect(first.headers.has('Vary')).toBe(false)
  expect(await first.json()).toEqual({
    id: '42',
    marker: 'waypoint-api-only',
    number: 1,
    visits: { views: 0, pages: 0, components: 0 },
  })

  const page = await handle(new Request(url))
  expect(page.headers.get('Vary')).toContain('Accept')
  expect(page.headers.get('X-Reports')).toBe('2')
  const html = await page.text()
  expect(html).toContain('<h1>Reports 2 of 3</h1>')
  expect(html).toContain('<section data-request="2">')
  expect(html).toContain('<p>Summary</p>')

  const again = await handle(new Request(url + '/43', { headers: { ...headers, 'X-Waypoint-Revalidate': '1' } }))
  expect(await again.json()).toMatchObject({ number: 4, visits: { views: 1, pages: 1, components: 1 } })

  const redirect = await handle(new Request(url + '/latest', { headers: { Accept: 'text/x-component' } }))
  expect(redirect.status).toBe(307)
  expect(redirect.headers.get('Location')).toBe(url + '/42')
  expect(redirect.headers.has('Vary')).toBe(false)

  const post = await handle(new Request(url + '/42', { method: 'POST', body: 'invalid form' }))
  expect(post.status).toBe(405)
  expect(post.headers.get('Allow')).toBe('GET, HEAD')
}

test.each(['development', 'production'])(
  'API requests bypass the page graph in %s',
  async (mode) => {
    const root = await copyDevelopmentFixture(fileURLToPath(new URL('./fixtures/api/', import.meta.url)))
    const config: InlineConfig = {
      root,
      configFile: false,
      logLevel: 'silent',
      resolve: { alias: sourceAliases },
      plugins: [waypoint()],
    }

    try {
      if (mode === 'development') {
        const server = await createServer({
          ...config,
          server: { middlewareMode: true, hmr: false, watch: null, ws: false },
        })
        try {
          const rsc = server.environments.rsc
          if (!rsc || !isRunnableDevEnvironment(rsc)) throw new Error('Expected a runnable RSC environment')
          const entry = await rsc.runner.import<{ default: Handler }>(entries.rsc)
          await checkApplication(entry.default)
        } finally {
          await server.close()
        }
        return
      }

      const builder = await createBuilder({ ...config, environments: { client: { build: { sourcemap: true } } } })
      await builder.buildApp()

      const output = join(root, 'dist')
      const { default: handle }: { default: Handler } = await import(pathToFileURL(join(output, 'server.mjs')).href)
      await checkApplication(handle)

      const client = join(output, 'client')
      const files = await readdir(client, { recursive: true })
      expect(files.some((file) => file.endsWith('.js.map'))).toBe(true)
      for (const file of files.filter((file) => /\.js(\.map)?$/.test(file))) {
        expect(await readFile(join(client, file), 'utf8')).not.toMatch(
          /waypoint-api-only|index\.api\.ts|waypoint-middleware/,
        )
      }
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 3 })
    }
  },
  30_000,
)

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

const url = 'https://example.test/reports'

function expectInitialized(response: Response) {
  expect(response.headers.get('X-Initialization')).toBe('register, layout')
  expect(response.headers.get('X-Report-Guards')).toBe('1')
}

async function expectProtected(handle: Handler, address: string) {
  const response = await handle(new Request(address, { headers: { 'X-Anonymous': '1' } }))
  expect(response.status).toBe(401)
  expect(await response.text()).toBe('Sign in required')
}

/** Start cold, then load a page in the same process. Both layouts must keep their middleware state. */
async function checkApplication(handle: Handler) {
  await expectProtected(handle, url + '/42')

  const headers = {
    Accept: 'text/x-component',
    'X-Waypoint-Component': 'components/Summary.tsx',
    'X-Waypoint-Component-Props': '{}',
    'Sec-Fetch-Site': 'same-origin',
  }
  const first = await handle(new Request(url + '/42', { headers }))
  expectInitialized(first)
  expect(first.headers.get('X-Count')).toBe('0')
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

  await expectProtected(handle, url)
  const page = await handle(new Request(url))
  expectInitialized(page)
  expect(page.headers.get('X-Count')).toBe('1')
  expect(page.headers.get('Vary')).toContain('Accept')
  expect(page.headers.get('X-Reports')).toBe('2')
  const html = await page.text()
  expect(html).toContain('aria-label="Project reports"')
  expect(html).toContain('stylesheet')
  expect(html).toContain('data-version="1"')
  expect(html).toContain('<h1>Reports 2 of 3</h1>')
  expect(html).toContain('<section data-request="2">')
  expect(html).toContain('<p>Summary</p>')

  const again = await handle(new Request(url + '/43', { headers: { ...headers, 'X-Waypoint-Revalidate': '1' } }))
  expectInitialized(again)
  expect(again.headers.get('X-Count')).toBe('1')
  expect(await again.json()).toMatchObject({ number: 5, visits: { views: 1, pages: 1, components: 1 } })

  const denied = await handle(new Request(url + '/44', { headers: { 'X-Deny': '1' } }))
  expect(denied.status).toBe(403)
  expect(await denied.text()).toBe('Denied')

  const forwarded = await handle(new Request(url + '/45', { headers: { 'X-Private': '1' } }))
  expect(forwarded.status).toBe(401)
  expect(await forwarded.text()).toBe('Private')

  const redirect = await handle(new Request(url + '/latest', { headers: { Accept: 'text/x-component' } }))
  expect(redirect.status).toBe(307)
  expect(redirect.headers.get('Location')).toBe(url + '/42')
  expect(redirect.headers.has('Vary')).toBe(false)

  const post = await handle(new Request(url + '/42', { method: 'POST', body: 'invalid form' }))
  expect(post.status).toBe(405)
  expect(post.headers.get('Allow')).toBe('GET, HEAD')
}

async function withApplication(mode: string, check: (handle: Handler) => Promise<void>, pagesOnly = false) {
  const root = await copyDevelopmentFixture(fileURLToPath(new URL('./fixtures/api/', import.meta.url)))
  if (pagesOnly) {
    await rm(join(root, 'routes/reports/[id]/index.api.ts'))
    await rm(join(root, 'routes/exports/status.api.ts'))
  }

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
        await check(entry.default)
      } finally {
        await server.close()
      }
      return
    }

    const builder = await createBuilder({ ...config, environments: { client: { build: { sourcemap: true } } } })
    await builder.buildApp()

    const output = join(root, 'dist')
    const { default: handle }: { default: Handler } = await import(pathToFileURL(join(output, 'server.mjs')).href)
    await check(handle)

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
}

for (const mode of ['development', 'production']) {
  test(`API requests bypass the page graph in ${mode}`, () => withApplication(mode, checkApplication), 30_000)

  test(`export initializers register guards before middleware captures them in ${mode}`, async () => {
    await withApplication(mode, async (handle) => {
      const page = 'https://example.test/exports'
      const api = page + '/status'

      for (const address of [api, page]) {
        const denied = await handle(new Request(address))
        expect(denied.status).toBe(401)
        expect(await denied.text()).toBe('Sign in required')

        const authorized = await handle(new Request(address, { headers: { Authorization: 'Bearer test' } }))
        expect(authorized.status).toBe(200)

        // Each guard appends its name as the middleware chain unwinds.
        expect(authorized.headers.get('X-Guard')).toBe('Pending, Reports')
        if (address === api) expect(await authorized.json()).toEqual({ views: 0 })
        else expect(await authorized.text()).toContain('<h1 data-guards="2">Reports</h1>')
      }
    })
  }, 30_000)

  test(`adding an API below an existing server layout preserves initialization in ${mode}`, async () => {
    async function firstPage(handle: Handler) {
      await expectProtected(handle, url)
      const first = await handle(new Request(url))
      expectInitialized(first)
      expect(first.headers.get('X-Count')).toBe('1')
      expect(await first.text()).toContain('<h1>Reports 1 of 2</h1>')
    }

    await withApplication(mode, firstPage, true)
    await withApplication(mode, async (handle) => {
      await firstPage(handle)

      await expectProtected(handle, url + '/42')
      const api = await handle(new Request(url + '/42'))
      expectInitialized(api)
      expect(await api.json()).toMatchObject({ number: 4, visits: { views: 1, pages: 1, components: 1 } })

      const next = await handle(new Request(url))
      expectInitialized(next)
      expect(next.headers.get('X-Count')).toBe('2')
      const html = await next.text()
      expect(html).toContain('aria-label="Project reports"')
      expect(html).toContain('data-version="2"')
      expect(html).toContain('<h1>Reports 5 of 6</h1>')
    })
  }, 45_000)

  test(`concurrent initial requests share the same layout in ${mode}`, async () => {
    await withApplication(mode, async (handle) => {
      const [page, api] = await Promise.all([handle(new Request(url)), handle(new Request(url + '/42'))])
      expectInitialized(page)
      expectInitialized(api)

      const html = await page.text()
      const pageNumber = Number(html.match(/Reports (\d+) of/)?.[1])
      expect([1, 2]).toContain(pageNumber)
      expect(await api.json()).toMatchObject({ number: pageNumber === 1 ? 2 : 1 })

      const next = await handle(new Request(url + '/43'))
      expectInitialized(next)
      expect(await next.json()).toMatchObject({ number: 5, visits: { views: 1, pages: 1, components: 1 } })
    })
  }, 30_000)
}

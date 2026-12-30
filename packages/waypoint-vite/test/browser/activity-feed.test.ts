import type { AddressInfo } from 'node:net'
import type { Browser } from 'playwright-core'

import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

import { withBuiltExample } from '../../../../test/with-waypoint-server.ts'

const example = new URL('../../../../examples/activity-feed/', import.meta.url)

async function checkFeed(browser: Browser, origin: string) {
  const page = await browser.newPage({ baseURL: origin })
  const requests: string[] = []
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('request', (request) => {
    const url = new URL(request.url())
    if (url.pathname.startsWith('/api/')) requests.push(url.pathname + url.search)
  })

  const response = await page.goto('/projects/atlas', { waitUntil: 'networkidle', timeout: 60_000 })
  assert.ok(response)
  const markup = (await response.text()).replace(/<script\b[^]*?<\/script>|<!--[^]*?-->/gi, '')
  assert.ok(markup.includes('<strong>Grace Hopper</strong>: Shipped the faster query.'))
  assert.equal(await page.getByRole('listitem').count(), 5)
  assert.deepEqual(requests, [])

  // The second page reuses the first page's authors. Only the last page has a different set.
  const older = page.getByRole('button', { name: 'Load older activity' })
  await older.click()
  await page.getByText('Reviewed the plan with the team.').waitFor()
  assert.deepEqual(requests, ['/api/projects/atlas/activity?page=1'])
  await older.click()
  await page.getByText('Ada Lovelace: Opened the project.').waitFor()
  assert.equal(await page.getByRole('listitem').count(), 12)
  assert.deepEqual(requests, [
    '/api/projects/atlas/activity?page=1',
    '/api/projects/atlas/activity?page=2',
    '/api/authors?ids=ada%2Cgrace',
  ])
  assert.deepEqual(errors, [])
  await page.close()
  return requests
}

test(
  'the activity feed hydrates both queries and fetches older activity in the browser',
  { timeout: 120_000 },
  async (t) => {
    const browser = await chromium.launch({ channel: 'chrome' })
    t.after(() => browser.close())

    await t.test('development', async (t) => {
      const cacheDir = await mkdtemp(join(tmpdir(), 'waypoint-activity-cache-'))
      t.after(() => rm(cacheDir, { recursive: true, force: true, maxRetries: 3 }))
      const server = await createServer({
        root: fileURLToPath(example),
        cacheDir,
        logLevel: 'error',
        server: { host: '127.0.0.1', port: 0 },
      })

      try {
        await server.listen()
        const { port } = server.httpServer!.address() as AddressInfo
        const requests: string[] = []
        server.httpServer!.on('request', ({ url }) => {
          if (url?.startsWith('/api/')) requests.push(url)
        })

        const browserRequests = await checkFeed(browser, `http://127.0.0.1:${port}`)
        assert.deepEqual(requests, browserRequests)
      } finally {
        await server.close()
      }
    })

    await t.test('production', async () => {
      // No HTTP server is listening for this request.
      const { default: handle } = await import(new URL('dist/server.mjs', example).href)
      const response: Response = await handle(new Request('https://feed.invalid/projects/atlas'))
      const html = await response.text()
      assert.match(html, /Shipped the faster query\./)
      assert.match(html, /Grace Hopper/)

      await withBuiltExample(example, async (origin) => {
        await checkFeed(browser, origin)
      })
    })
  },
)

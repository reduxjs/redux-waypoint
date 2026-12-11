import type { Browser } from 'playwright-core'

import { waypoint } from '@reduxjs/waypoint-vite'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { findPackageJSON } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createBuilder } from 'vite'

import { withExpectedServerErrors } from '../../../../test/fixture-server-errors.ts'
import { withWaypointServer } from '../../../../test/with-waypoint-server.ts'
import { routes } from '../fixtures/server-queries/routes.ts'

/** Build the library, whose book lookups only the server can run, and serve it. */
async function withLibraryApp(run: (origin: string, browser: Browser) => Promise<void>) {
  const deployment = await mkdtemp(join(tmpdir(), 'waypoint-server-queries-'))

  try {
    const builder = await createBuilder({
      root: fileURLToPath(new URL('../fixtures/server-queries/', import.meta.url)),
      configFile: false,
      logLevel: 'error',
      plugins: [waypoint({ routes, store: './store.ts', middleware: './middleware.server.ts' })],
      build: { outDir: join(deployment, 'dist') },
    })

    await builder.buildApp()

    const runner = findPackageJSON('@reduxjs/waypoint-server', import.meta.url)
    assert.ok(runner)

    const environment = withExpectedServerErrors({}, [
      'Unable to connect to postgres://library:hunter2@db.internal/server-query-implementation-only',
    ])

    await withWaypointServer(
      runner,
      deployment,
      async (origin) => {
        const browser = await chromium.launch({ channel: 'chrome' })

        try {
          await run(origin, browser)
        } finally {
          await browser.close()
        }
      },
      environment,
    )
  } finally {
    await rm(deployment, { recursive: true, force: true, maxRetries: 3 })
  }
}

/** Open a page as a signed-in reader once it hydrates, and record its errors and the requests that load content. */
async function openPage(browser: Browser, origin: string, path: string, reader: string) {
  const context = await browser.newContext()
  await context.addCookies([{ name: 'reader', value: reader, url: origin }])

  const page = await context.newPage()
  page.setDefaultTimeout(10_000)

  const errors: string[] = []
  const loads: string[] = []

  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('request', (request) => {
    const headers = request.headers()

    if (headers['x-waypoint-component']) loads.push('component')
    else if (headers['x-waypoint-revalidate']) loads.push('refresh')
    else if (headers['x-waypoint-action']) loads.push('action')
    else if (headers.accept === 'text/x-component') loads.push('navigation')
  })

  await page.goto(origin + path)
  await page.locator('main[data-hydrated="true"]').waitFor()

  return { page, errors, loads, close: () => context.close() }
}

test('the browser reads the entries of queries that only the server can run', { timeout: 120_000 }, async (t) => {
  await withLibraryApp(async (origin, browser) => {
    await t.test('a hook reads the entry that the loader delivered, without running the query', async () => {
      const { page, errors, loads, close } = await openPage(browser, origin, '/books/alpha', 'Ada')

      assert.equal(await page.locator('#book').textContent(), 'Alpha for Ada, lookup 1')
      assert.equal(await page.locator('#book-error').textContent(), 'No error')
      assert.deepEqual(loads, [])
      assert.deepEqual(errors, [])

      await close()
    })

    await t.test('a refetch in the browser fails with the endpoint’s error and keeps the data', async () => {
      const { page, errors, close } = await openPage(browser, origin, '/books/beta', 'Ada')

      await page.getByRole('button', { name: 'Refetch' }).click()
      await page.getByText('Error: SERVER_ONLY').waitFor()

      assert.equal(await page.locator('#book').textContent(), 'Beta for Ada, lookup 1')
      assert.deepEqual(errors, [])

      await close()
    })

    await t.test('a refresh runs the query on the server again and replaces the browser’s failure', async () => {
      const { page, loads, close } = await openPage(browser, origin, '/books/gamma', 'Ada')

      await page.getByRole('button', { name: 'Refetch' }).click()
      await page.getByText('Error: SERVER_ONLY').waitFor()

      await page.getByRole('button', { name: 'Refresh' }).click()
      await page.getByText('Gamma for Ada, lookup 2').waitFor()

      assert.equal(await page.locator('#book-error').textContent(), 'No error')
      assert.deepEqual(loads, ['refresh'])

      await close()
    })

    await t.test(
      'a query that no loader started fails with the endpoint’s error instead of staying pending',
      async () => {
        const { page, close } = await openPage(browser, origin, '/books/alpha', 'Grace')

        await page.getByRole('button', { name: 'Peek at gamma' }).click()
        await page.getByText('Gamma: SERVER_ONLY. Ordinary query ran in the browser.').waitFor()

        await close()
      },
    )

    await t.test('a failed entry keeps the server’s error, unless a query hook runs the query again', async () => {
      const broken = await openPage(browser, origin, '/broken', 'Ada')

      // `useQueryState` reads the entry without subscribing, so it keeps Waypoint's message for the thrown error.
      assert.equal(await broken.page.locator('#broken').textContent(), 'Unable to complete this request.')
      assert.deepEqual(broken.errors, [])
      await broken.close()

      // RTK runs the query again for a failed entry that a hook subscribes to, and the browser has no shelf.
      const missing = await openPage(browser, origin, '/books/missing', 'Ada')
      await missing.page.getByText('Error: SERVER_ONLY').waitFor()

      assert.equal(await missing.page.locator('#book').textContent(), '')
      await missing.close()
    })

    await t.test('a navigation delivers the next page’s entry for the same reader', async () => {
      const { page, errors, loads, close } = await openPage(browser, origin, '/books/alpha', 'Hedy')

      await page.getByRole('link', { name: 'Beta' }).click()
      await page.getByText('Beta for Hedy, lookup 1').waitFor()

      assert.equal(await page.locator('#book-error').textContent(), 'No error')
      assert.deepEqual(loads, ['navigation'])
      assert.deepEqual(errors, [])

      await close()
    })

    await t.test('an action runs the query with its request’s reader, and the page loads its result', async () => {
      const { page, close } = await openPage(browser, origin, '/books/beta', 'Grace')

      await page.getByRole('button', { name: 'Borrow' }).click()
      await page.getByText('Beta for Grace, lookup 3, borrowed').waitFor()

      await close()
    })

    await t.test('a card that the browser loads runs its query on the server, as the page’s reader', async () => {
      const { page, loads, close } = await openPage(browser, origin, '/cards', 'Ida')

      assert.equal(await page.getByRole('article', { name: 'Card alpha' }).textContent(), 'Alpha for Ida')

      await page.getByRole('button', { name: 'Show beta' }).click()
      await page.getByRole('article', { name: 'Card beta' }).getByText('Beta for Ida').waitFor()

      assert.deepEqual(loads, ['component'])

      await close()
    })
  })
})

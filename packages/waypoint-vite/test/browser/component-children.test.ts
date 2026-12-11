import type { Browser } from 'playwright-core'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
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

const routes = defineRoutes([
  layout('./routes/layout.tsx', [index('./routes/note.tsx'), route('draft', './routes/draft.tsx')]),
])

/** Build the page whose layout passes its note to the tabs, and serve it. */
async function withTabsApp(run: (origin: string, browser: Browser) => Promise<void>) {
  const deployment = await mkdtemp(join(tmpdir(), 'waypoint-component-children-'))

  try {
    const builder = await createBuilder({
      root: fileURLToPath(new URL('../fixtures/component-children/', import.meta.url)),
      configFile: false,
      logLevel: 'error',
      plugins: [waypoint({ routes, store: './store.ts' })],
      build: { outDir: join(deployment, 'dist') },
    })

    await builder.buildApp()

    const runner = findPackageJSON('@reduxjs/waypoint-server', import.meta.url)
    assert.ok(runner)

    const environment = withExpectedServerErrors({}, ['The note has no detail.', 'The draft has no detail.'])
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

/** Open the page once it hydrates, and record its errors and the requests that load content. */
async function openPage(browser: Browser, url: string) {
  const context = await browser.newContext()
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
  })

  await page.goto(url)
  await page.locator('main[data-hydrated="true"]').waitFor()

  return { page, errors, loads, close: () => context.close() }
}

test('children passed to a loadable managed component stay their caller’s content', { timeout: 120_000 }, async (t) => {
  await withTabsApp(async (origin, browser) => {
    await t.test('they keep waiting for the page’s updates after the browser loads the component', async () => {
      const { page, errors, loads, close } = await openPage(browser, origin + '/')
      const note = page.getByRole('region', { name: 'Tabs' }).locator('#note')

      assert.equal(await note.textContent(), 'A note, revision 1')

      await page.getByRole('button', { name: 'Second tab' }).click()
      await page.getByRole('heading', { name: 'The second tab' }).waitFor()

      assert.equal(await note.textContent(), 'A note, revision 1')
      assert.deepEqual(loads, ['component'])
      assert.deepEqual(errors, [])

      await close()
    })

    for (const loader of ['server', 'browser']) {
      /** Open a page, and let the browser load the tabs again when the test asks it to. */
      async function openTabs(path: string) {
        const opened = await openPage(browser, origin + path)

        if (loader === 'browser') {
          await opened.page.getByRole('button', { name: 'Second tab' }).click()
          await opened.page.getByRole('heading', { name: 'The second tab' }).waitFor()
        }

        return opened
      }

      await t.test(`their ErrorBoundary retries their page when the ${loader} loaded the component`, async () => {
        const { page, close } = await openTabs('/')

        await page.getByRole('button', { name: 'Break the note' }).click()
        await page.getByRole('region', { name: 'Tabs' }).locator('#note-error').waitFor()

        const retry = page.waitForRequest((request) => request.headers()['x-waypoint-revalidate'] === '1')
        await page.getByRole('button', { name: 'Retry the note' }).click()

        assert.equal((await retry).headers()['x-waypoint-component'], undefined)

        await close()
      })

      await t.test(`their failure goes past the component when the ${loader} loaded it`, async () => {
        const { page, close } = await openTabs('/draft')

        // The draft has no ErrorBoundary, so the layout's replaces the layout, tabs included.
        await page.getByRole('button', { name: 'Break the note' }).click()
        await page.locator('#layout-error').waitFor()

        assert.equal(await page.getByRole('region', { name: 'Tabs' }).count(), 0)

        await close()
      })
    }
  })
})

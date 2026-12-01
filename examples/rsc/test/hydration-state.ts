import type { Page } from 'playwright-core'

import { defineRoutes, index, route } from '@reduxjs/waypoint'
import { waypoint } from '@reduxjs/waypoint-vite'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { findPackageJSON } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createBuilder } from 'vite'

import { deferred } from '../../../packages/waypoint/test/helpers/async.ts'
import { withWaypointServer } from '../../../test/with-waypoint-server.ts'

/** Read all three views of the state in a browser event handler after the streamed child hydrates. */
async function readState(page: Page, reading: number): Promise<unknown> {
  await page.getByRole('button', { name: 'Read hydrated state' }).click()
  const output = page.locator(`output[data-reading="${reading}"]`)
  return JSON.parse(await output.innerText())
}

test('late loader state reaches the hydrated store and preserves newer client edits', { timeout: 60_000 }, async () => {
  const deployment = await mkdtemp(join(tmpdir(), 'waypoint-hydration-'))
  const gate = deferred<void>()
  const finish = deferred<void>()
  const upstream = createServer(async (request, response) => {
    await (request.url === '/finish' ? finish.promise : gate.promise)
    response.end('continue')
  })

  try {
    const root = fileURLToPath(new URL('../../../packages/waypoint-vite/test/fixtures/', import.meta.url))
    const routes = defineRoutes([route(':mode', './delayed-layout.tsx', [index('./delayed-index.tsx')])])
    const builder = await createBuilder({
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [waypoint({ routes, store: './presentation-store.ts' })],
      build: { outDir: join(deployment, 'dist') },
    })
    await builder.buildApp()

    upstream.listen(0, '127.0.0.1')
    await once(upstream, 'listening')
    const address = upstream.address()
    assert.ok(address && typeof address === 'object')

    const runner = findPackageJSON('@reduxjs/waypoint-server', import.meta.url)
    assert.ok(runner)
    await withWaypointServer(
      runner,
      deployment,
      async (origin) => {
        const browser = await chromium.launch({ channel: 'chrome' })
        try {
          const clean = await browser.newPage()
          const edited = await browser.newPage()
          const errors: string[] = []
          for (const page of [clean, edited]) {
            page.setDefaultTimeout(10_000)
            page.on('pageerror', (error) => errors.push(error.message))
            page.on('console', (message) => {
              if (message.type() === 'error') errors.push(message.text())
            })

            await page.goto(origin + '/hydrating', { waitUntil: 'commit' })
            await page.getByText('Waiting for the child').waitFor()
            await page.locator('button:enabled').filter({ hasText: 'Edit locally' }).waitFor()
          }

          await edited.getByRole('button', { name: 'Edit locally' }).click()
          await edited.locator('#layout-revision').filter({ hasText: '9' }).waitFor()
          assert.equal(await edited.getByText('Waiting for the child').isVisible(), true)
          gate.resolve()

          const expected = {
            clean: { selected: 1, hook: 1, current: 1, title: 'loaded', note: '' },
            edited: { selected: 9, hook: 9, current: 9, title: 'loaded', note: 'my note' },
          }
          assert.deepEqual({ clean: await readState(clean, 1), edited: await readState(edited, 1) }, expected)
          assert.equal(await clean.getByText('More work pending').isVisible(), true)
          assert.equal(await edited.getByText('More work pending').isVisible(), true)
          assert.equal(await clean.locator('#layout-revision').textContent(), '1')
          assert.equal(await edited.locator('#layout-revision').textContent(), '9')

          finish.resolve()
          for (const page of [clean, edited]) {
            await page.getByText('Document complete').waitFor()
            await page.waitForLoadState('load')
          }
          assert.deepEqual({ clean: await readState(clean, 2), edited: await readState(edited, 2) }, expected)
          assert.deepEqual(errors, [])
        } finally {
          await browser.close()
        }
      },
      { LAYOUT_FIXTURE_ORIGIN: `http://127.0.0.1:${address.port}` },
    )
  } finally {
    gate.resolve()
    finish.resolve()
    if (upstream.listening) {
      const closed = once(upstream, 'close')
      upstream.close()
      upstream.closeAllConnections()
      await closed
    }
    await rm(deployment, { recursive: true, force: true, maxRetries: 3 })
  }
})

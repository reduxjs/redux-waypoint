import type { RouteManifest } from '@reduxjs/waypoint'
import type { Page } from 'playwright-core'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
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
import { withProjectService } from './project-service.ts'

/** Read all three views of the state in a browser event handler after the streamed child hydrates. */
async function readState(page: Page, reading: number): Promise<unknown> {
  await page.getByRole('button', { name: 'Read hydrated state' }).click()
  const output = page.locator(`output[data-reading="${reading}"]`)
  return JSON.parse(await output.innerText())
}

async function withFixture(
  routes: RouteManifest,
  environment: NodeJS.ProcessEnv,
  run: (origin: string) => Promise<void>,
) {
  const deployment = await mkdtemp(join(tmpdir(), 'waypoint-hydration-'))
  try {
    const root = fileURLToPath(new URL('../../../packages/waypoint-vite/test/fixtures/', import.meta.url))
    const builder = await createBuilder({
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [waypoint({ routes, store: './presentation-store.ts' })],
      build: { outDir: join(deployment, 'dist') },
    })
    await builder.buildApp()

    const runner = findPackageJSON('@reduxjs/waypoint-server', import.meta.url)
    assert.ok(runner)
    await withWaypointServer(runner, deployment, run, environment)
  } finally {
    await rm(deployment, { recursive: true, force: true, maxRetries: 3 })
  }
}

test('late loader state reaches the hydrated store and preserves newer client edits', { timeout: 60_000 }, async () => {
  const gate = deferred<void>()
  const finish = deferred<void>()
  const upstream = createServer(async (request, response) => {
    await (request.url === '/finish' ? finish.promise : gate.promise)
    response.end('continue')
  })

  try {
    const routes = defineRoutes([route(':mode', './delayed-layout.tsx', [index('./delayed-index.tsx')])])
    upstream.listen(0, '127.0.0.1')
    await once(upstream, 'listening')
    const address = upstream.address()
    assert.ok(address && typeof address === 'object')

    await withFixture(routes, { LAYOUT_FIXTURE_ORIGIN: `http://127.0.0.1:${address.port}` }, async (origin) => {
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
    })
  } finally {
    gate.resolve()
    finish.resolve()
    if (upstream.listening) {
      const closed = once(upstream, 'close')
      upstream.close()
      upstream.closeAllConnections()
      await closed
    }
  }
})

test(
  'mounted selections follow local state, Flight dependencies and their nearest boundaries',
  { timeout: 60_000 },
  async () => {
    const routes = defineRoutes([
      layout('./selection-layout.tsx', [
        route('selection', './selection-page.tsx'),
        route('inherited', './inherited-selection.tsx'),
      ]),
    ])

    await withProjectService(async (service, hold) => {
      const first = hold('selection', 'detail')
      const second = hold('selection', 'update')
      await withFixture(routes, { PROJECT_SERVICE_ORIGIN: service }, async (origin) => {
        const browser = await chromium.launch({ channel: 'chrome' })
        try {
          const page = await browser.newPage()
          page.setDefaultTimeout(10_000)
          const errors: string[] = []
          const commits: string[] = []
          page.on('pageerror', (error) => errors.push(error.message))
          page.on('console', (message) => {
            if (message.type() === 'error') errors.push(message.text())
            if (message.type() === 'info') commits.push(message.text())
          })
          const button = (name: string) => page.getByRole('button', { name, exact: true })
          const text = (value: string) => page.getByText(value, { exact: true })

          await page.goto(origin + '/selection', { waitUntil: 'commit' })
          await Promise.all([first.started.promise, second.started.promise])
          await button('Count 0').click()
          await button('Count 1').waitFor()
          const requests: string[] = []
          page.on('request', (request) => requests.push(request.url()))

          // Editing the parent leaves the child's selected props and local count alone, and vice versa.
          const pageCommits = commits.filter((value) => value === 'Page committed').length
          await button('Edit note').click()
          await text('my note').waitFor()
          assert.equal(commits.filter((value) => value === 'Page committed').length, pageCommits)
          const layoutCommits = commits.filter((value) => value === 'Layout committed').length
          await button('renamed').click()
          await text('Renamed').waitFor()
          assert.equal(await button('Count 1').isVisible(), true)
          assert.equal(commits.filter((value) => value === 'Layout committed').length, layoutCommits)

          await button('cached').click()
          await text('Cached').waitFor()
          await button('background').click()
          await page.getByRole('button', { name: 'background', pressed: true }).waitFor()
          assert.equal(await text('Cached').isVisible(), true)
          assert.equal(await button('Count 1').isVisible(), true)

          await button('first').click()
          await text('Page pending').waitFor()
          assert.equal(await text('Cached').count(), 0)
          await button('second').click()
          first.fail()
          await first.closed.promise
          second.succeed()
          await text('Update for selection').waitFor()
          await page.waitForLoadState('load')

          // The server discarded its unused slots. A native suspension and a managed selection
          // can still show Pending, and the nearest Error can recover when the user chooses other data.
          await button('native').click()
          await text('Page pending').waitFor()
          await button('Release native').click()
          await text('Native result').waitFor()

          await button('local').click()
          await text('Page pending').waitFor()
          await button('Toggle child').click()
          await text('Page pending').waitFor({ state: 'detached' })
          await button('renamed').click()
          await button('Toggle child').click()
          await text('Renamed').waitFor()
          await button('local').click()
          await button('Release selection').click()
          await text('Local result').waitFor()

          await button('first').click()
          await text('Layout error: Unable to load this route.').waitFor()
          assert.equal(await page.locator('#note').count(), 0)
          await button('cached').click()
          await text('Cached').waitFor()
          assert.equal(first.requests, 1)
          assert.equal(second.requests, 1)
          assert.deepEqual(requests, [])

          // In this branch only the layout owns Pending, but the page owns a selector failure.
          await page.goto(origin + '/inherited')
          await button('Count 0').click()
          await button('local').click()
          await text('Layout pending').waitFor()
          assert.equal(await page.locator('#note').count(), 0)
          await button('throw').click()
          await text('Page error: Unable to load this route.').waitFor()
          assert.equal(await page.locator('#note').count(), 1)
          await button('cached').click()
          await text('Cached').waitFor()
          assert.deepEqual(errors, [])
        } finally {
          await browser.close()
        }
      })
    })
  },
)

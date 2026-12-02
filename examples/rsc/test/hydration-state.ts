import type { Browser, Page } from 'playwright-core'

import type { HoldRead } from './project-service.ts'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'
import { chromium } from 'playwright-core'

import { deferred } from '../../../packages/waypoint/test/helpers/async.ts'
import { withProjectService } from './project-service.ts'
import { withFixture } from './with-fixture.ts'

/** Read all three views of the state in a browser event handler after the streamed child hydrates. */
async function readState(page: Page, reading: number): Promise<unknown> {
  await page.getByRole('button', { name: 'Read hydrated state' }).click()
  const output = page.locator(`output[data-reading="${reading}"]`)
  return JSON.parse(await output.innerText())
}

for (const delivery of ['document', 'navigation'] as const) {
  test(
    `late loader state reaches the active ${delivery} and preserves newer client edits`,
    { timeout: 60_000 },
    async () => {
      const gate = deferred<void>()
      const finish = deferred<void>()
      const detachedStarted = deferred<void>()
      const detachedDispatched = deferred<void>()
      const upstream = createServer(async (request, response) => {
        if (request.url === '/detached') detachedStarted.resolve()
        if (request.url === '/dispatched') detachedDispatched.resolve()
        await (request.url === '/finish' ? finish.promise : gate.promise)
        response.end('continue')
      })

      try {
        const destination = route('late/:mode', './delayed-layout.tsx', [index('./delayed-index.tsx')])
        const routes = defineRoutes(
          delivery === 'document'
            ? [destination]
            : [index('./navigation-menu.tsx'), layout('./navigation-menu.tsx', [destination])],
        )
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

              if (delivery === 'navigation') {
                await page.goto(origin)
                await page.locator('nav[data-hydrated="true"]').waitFor()
                await page.getByRole('link', { name: 'Delayed layout' }).click()
              } else {
                await page.goto(origin + '/late/hydrating', { waitUntil: 'commit' })
              }
              await page.getByText('Waiting for the child').waitFor()
              assert.equal(page.url(), origin + '/late/hydrating')
              await page.locator('button:enabled').filter({ hasText: 'Edit locally' }).waitFor()
            }

            const abandoned = delivery === 'navigation' ? await browser.newPage() : undefined
            if (abandoned) {
              await abandoned.goto(origin)
              await abandoned.locator('nav[data-hydrated="true"]').waitFor()
              await abandoned.getByRole('link', { name: 'Detached loader' }).click()
              await detachedStarted.promise
              await abandoned.getByText('Waiting for the child').waitFor()
              await abandoned.getByRole('link', { name: 'Ready sibling' }).click()
              await abandoned.getByText('Selected 0, hook 0', { exact: true }).waitFor()
              assert.equal(abandoned.url(), origin + '/late/ready')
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

            if (abandoned) {
              // The old loader deliberately disregards cancellation and really dispatches.
              await detachedDispatched.promise
              assert.deepEqual(await readState(abandoned, 1), {
                selected: 0,
                hook: 0,
                current: 0,
                title: 'original',
                note: '',
              })
            }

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
    },
  )
}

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
          assert.equal(await text('Cached').isVisible(), false)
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
          // This mount suspends before its own subscription can commit.
          await button('Toggle child').click()
          await text('Page pending').waitFor()
          await button('renamed').click()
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
          assert.equal(await button('Toggle child').isVisible(), false)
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

async function withPendingChild(run: (origin: string, browser: Browser, first: ReturnType<HoldRead>) => Promise<void>) {
  const routes = defineRoutes([
    route(':boundary', './selection-layout.tsx', [
      index('./inherited-selection.tsx'),
      route('server', './pending-layout.server.tsx', [index('./inherited-selection.tsx')]),
    ]),
    route('source', './selection-page.tsx'),
  ])

  await withProjectService(async (service, hold) => {
    const first = hold('selection', 'detail')
    hold('selection', 'update').succeed()
    await withFixture(routes, { PROJECT_SERVICE_ORIGIN: service }, async (origin) => {
      const browser = await chromium.launch({ channel: 'chrome' })
      try {
        await run(origin, browser, first)
      } finally {
        await browser.close()
      }
    })
  })
}

test(
  'an inline Suspense boundary owns a child selection during SSR and after hydration',
  { timeout: 60_000 },
  async () => {
    await withPendingChild(async (origin, browser, first) => {
      const ssr = await browser.newPage({ javaScriptEnabled: false })
      await ssr.goto(origin + '/native?wait', { waitUntil: 'commit' })
      await ssr.getByText('Inline pending', { exact: true }).waitFor()
      assert.equal(await ssr.getByRole('button', { name: 'Toggle child' }).isVisible(), true)

      const page = await browser.newPage()
      await page.goto(origin + '/native', { waitUntil: 'commit' })
      await page.getByRole('button', { name: 'Count 0' }).click()
      await page.getByRole('button', { name: 'first', exact: true }).click()
      await page.getByText('Inline pending', { exact: true }).waitFor()
      assert.equal(await page.getByRole('button', { name: 'Toggle child' }).isVisible(), true)
      assert.equal(await page.getByText('Layout pending').isVisible(), false)

      // A server-only layout has no live Pending component. Even an ordinary use()
      // below that layout can reach the outer fallback and reveal on settlement alone.
      const nested = await browser.newPage()
      await nested.goto(origin + '/native/server', { waitUntil: 'commit' })
      await nested.getByRole('button', { name: 'Count 0' }).click()
      await nested.getByRole('button', { name: 'native', exact: true }).click()
      await nested.getByText('Inline pending', { exact: true }).waitFor()

      first.succeed()
      for (const document of [page, nested]) {
        await document.getByText('Server detail for selection', { exact: true }).waitFor()
        assert.equal(await document.getByRole('button', { name: 'Count 1' }).isVisible(), true)
      }
      assert.equal(first.requests, 3)
    })
  },
)

test('an inherited Pending releases a child that its layout now omits', { timeout: 60_000 }, async () => {
  await withPendingChild(async (origin, browser, first) => {
    const page = await browser.newPage()
    const button = (name: string) => page.getByRole('button', { name, exact: true })
    const text = (value: string) => page.getByText(value, { exact: true })
    let reads = 0
    let upstreamClosed = false
    void first.closed.promise.then(() => {
      upstreamClosed = true
    })
    page.on('console', (message) => {
      if (message.text() === 'Reading the first selection field') reads++
    })

    await page.goto(origin + '/inherited', { waitUntil: 'commit' })
    await button('Count 0').click()
    await button('first').click()
    await text('Layout pending').waitFor()
    await button('Omit child').click()
    await text('Child omitted').waitFor()
    assert.equal(await text('Layout pending').isVisible(), false)
    assert.equal(upstreamClosed, false)

    const readsAfterOmission = reads
    assert.ok(readsAfterOmission > 0)
    await button('Edit note').click()
    await text('my note').waitFor()
    assert.equal(reads, readsAfterOmission)

    // Reject the still-held field after the Redux update. Its obsolete observer
    // should stay detached even as Flight finishes delivering the document.
    first.fail()
    await page.waitForLoadState('load')
    assert.equal(await text('Child omitted').isVisible(), true)
    assert.equal(reads, readsAfterOmission)
    assert.equal(first.requests, 1)
  })
})

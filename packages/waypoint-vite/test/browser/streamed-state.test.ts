import type { Page } from 'playwright-core'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'

import { withProjectService } from '../../../../test/project-service.ts'
import { deferred } from '../../../waypoint/test/helpers/async.ts'
import { withBrowserFixture } from './fixture.ts'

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

        await withBrowserFixture(
          routes,
          { LAYOUT_FIXTURE_ORIGIN: `http://127.0.0.1:${address.port}` },
          async (origin, browser) => {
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
          },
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
      }
    },
  )
}

test(
  'a reached component can dispatch after its first view hydrates while its raw Flight record is still streaming',
  { timeout: 30_000 },
  async () => {
    await withProjectService(async (service, hold) => {
      const background = hold('background', 'update')

      await withBrowserFixture(
        defineRoutes([index('./component-page.tsx')]),
        { PROJECT_SERVICE_ORIGIN: service },
        async (origin, browser) => {
          const page = await browser.newPage()
          page.setDefaultTimeout(8_000)

          await page.goto(origin, { waitUntil: 'commit' })
          await background.started.promise
          await page.locator('main[data-hydrated="true"]').waitFor()
          await page.getByText('Badge revision 0').waitFor()

          background.succeed()
          await page.getByText('Badge revision 1').waitFor()

          assert.equal(background.requests, 1)
        },
      )
    })
  },
)

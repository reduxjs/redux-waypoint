import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'

import { deferred } from '../../../packages/waypoint/test/helpers/async.ts'
import { withProjectService } from '../../../test/project-service.ts'
import { withBuiltExample } from '../../../test/with-waypoint-server.ts'

test('reached component work streams independently and hydrates each occurrence', { timeout: 60_000 }, async () => {
  await withProjectService(async (service, hold) => {
    const alpha = hold('alpha', 'update')
    const beta = hold('beta', 'update')
    const extra = hold('extra', 'update')

    await withBuiltExample(
      new URL('../', import.meta.url),
      async (origin) => {
        const browser = await chromium.launch({ channel: 'chrome' })

        try {
          const page = await browser.newPage()
          page.setDefaultTimeout(10_000)

          const errors: string[] = []
          const documents: string[] = []

          page.on('pageerror', (error) => errors.push(error.message))
          page.on('request', (request) => {
            if (request.isNavigationRequest()) documents.push(request.url())
          })

          await page.goto(origin + '/notes/alpha', { waitUntil: 'commit' })
          await page.getByRole('heading', { name: 'Project notes' }).waitFor()
          await page.getByRole('status').filter({ hasText: 'Loading note for beta' }).waitFor()
          await Promise.all([alpha.started.promise, beta.started.promise])

          assert.equal(alpha.requests, 1)
          assert.equal(beta.requests, 1)

          alpha.succeed()
          const notes = page.getByRole('article', { name: 'Note for alpha' })
          await notes.nth(1).getByText('Update for alpha', { exact: true }).waitFor()
          await page.getByText('Notes loaded: 1', { exact: true }).waitFor()

          assert.equal(await page.getByRole('status').filter({ hasText: 'Loading note for beta' }).isVisible(), true)

          await notes.first().getByRole('button', { name: 'Save note' }).click()
          await notes.first().getByRole('button', { name: 'Save note', pressed: true }).waitFor()

          assert.equal(await notes.nth(1).getByRole('button', { name: 'Save note', pressed: false }).isVisible(), true)

          await notes.nth(1).getByRole('button', { name: 'Toggle project IDs' }).click()
          await notes.first().getByRole('heading', { name: 'Note for alpha' }).waitFor()

          assert.equal(await notes.first().getByRole('button', { name: 'Save note', pressed: true }).isVisible(), true)

          beta.fail()
          await page.getByRole('alert').filter({ hasText: 'Note for beta is unavailable' }).waitFor()

          await page.getByRole('button', { name: 'Show another note' }).click()
          await page.getByRole('alert').filter({ hasText: 'Note for extra is unavailable' }).waitFor()

          const missing = page.getByRole('alert').filter({ hasText: 'Note for extra is unavailable' })
          assert.equal(await missing.getByRole('button').count(), 0)
          assert.equal(extra.requests, 0)

          // Retrying the pinned failure reruns each distinct reached producer in a fresh request.
          const refreshedAlpha = hold('alpha', 'update')
          const retriedBeta = hold('beta', 'update')
          const historyLength = await page.evaluate<number>('history.length')
          await page.getByRole('button', { name: 'Retry note' }).click()
          await Promise.all([refreshedAlpha.started.promise, retriedBeta.started.promise])

          await page.getByRole('button', { name: 'Refreshing page…' }).waitFor()
          assert.equal(await notes.first().getByRole('button', { name: 'Save note', pressed: true }).isVisible(), true)
          await notes.first().getByRole('heading', { name: 'Note for alpha' }).waitFor()
          await notes.first().getByRole('button', { name: 'Toggle project IDs' }).click()
          refreshedAlpha.result.resolve({ status: 200, text: 'Revised note' })
          retriedBeta.succeed()

          await notes.nth(1).getByText('Revised note').waitFor()
          await page.getByRole('article', { name: 'Note for beta' }).waitFor()
          await notes.first().getByRole('button', { name: 'Save note', pressed: true }).waitFor()
          await notes.first().getByRole('heading', { name: 'Project note' }).waitFor()
          assert.equal(await page.evaluate<number>('history.length'), historyLength)
          assert.equal(refreshedAlpha.requests, 1)
          assert.equal(retriedBeta.requests, 1)

          // An explicit Server Component reaches this JSX during Flight navigation.
          const next = hold('beta', 'update')

          await page.getByRole('link', { name: 'Latest note' }).click()
          await page.getByRole('heading', { name: 'Latest note' }).waitFor()
          await page.getByRole('status').waitFor()
          await next.started.promise
          next.succeed()
          await page.getByRole('heading', { name: 'Latest note' }).waitFor()
          await page.getByRole('article', { name: 'Note for beta' }).getByText('Update for beta').waitFor()

          assert.equal(next.requests, 1)
          assert.deepEqual(documents, [origin + '/notes/alpha'])

          assert.deepEqual(errors, [])
        } finally {
          await browser.close()
        }
      },
      { PROJECT_SERVICE_ORIGIN: service },
    )
  })
})

test(
  'navigating between ordinary pages keeps the pinned note and cancels the previous page’s work',
  { timeout: 60_000 },
  async () => {
    await withProjectService(async (service, hold) => {
      hold('start', 'update').succeed()
      const alpha = hold('alpha', 'update')
      const beta = hold('beta', 'update')

      await withBuiltExample(
        new URL('../', import.meta.url),
        async (origin) => {
          const browser = await chromium.launch({ channel: 'chrome' })

          try {
            const page = await browser.newPage()
            page.setDefaultTimeout(10_000)

            const documents: string[] = []
            const flights: string[] = []
            const errors: string[] = []

            page.on('pageerror', (error) => errors.push(error.message))
            page.on('request', (request) => {
              if (request.isNavigationRequest()) documents.push(request.url())
              if (request.headers().accept === 'text/x-component') flights.push(new URL(request.url()).pathname)
            })

            // Start on a Server Component and wait for its event handler before following the ordinary page's link.
            await page.goto(origin + '/note/start')
            await page.getByRole('button', { name: 'Save note' }).click()
            await page.getByRole('button', { name: 'Save note', pressed: true }).waitFor()
            await page.getByRole('link', { name: 'All project notes' }).click()
            await page.getByRole('heading', { name: 'Notes for alpha' }).waitFor()

            const current = page.getByRole('region', { name: 'Current project notes' })
            const pinned = page.getByRole('complementary', { name: 'Pinned note' })
            const alphaNotes = current.getByRole('article', { name: 'Note for alpha' })

            await current.getByRole('status').filter({ hasText: 'Loading note for alpha' }).nth(1).waitFor()
            await pinned.getByRole('status').filter({ hasText: 'Loading note for beta' }).waitFor()
            await Promise.all([alpha.started.promise, beta.started.promise])

            assert.equal(alpha.requests, 1)
            assert.equal(beta.requests, 1)

            alpha.succeed()
            await alphaNotes.nth(1).getByText('Update for alpha', { exact: true }).waitFor()
            await page.getByText('Notes loaded: 1', { exact: true }).waitFor()
            await alphaNotes.first().getByRole('button', { name: 'Save note' }).click()
            await alphaNotes.first().getByRole('button', { name: 'Save note', pressed: true }).waitFor()

            assert.equal(
              await alphaNotes.nth(1).getByRole('button', { name: 'Save note', pressed: false }).isVisible(),
              true,
            )
            assert.equal(await pinned.getByRole('status').isVisible(), true)

            beta.succeed()
            await pinned.getByRole('button', { name: 'Save note' }).click()
            await pinned.getByRole('button', { name: 'Save note', pressed: true }).waitFor()

            // The live layout now renders its children in a different order from a fresh server render.
            await page.getByRole('button', { name: 'Pinned note first' }).click()
            await page.getByRole('button', { name: 'Pinned note first', pressed: false }).waitFor()

            const gamma = hold('gamma', 'update')
            const pinnedOnGamma = hold('beta', 'update')
            await page.getByRole('link', { name: 'Gamma notes' }).click()
            await current.getByRole('heading', { name: 'Notes for gamma' }).waitFor()
            await current.getByRole('status').filter({ hasText: 'Loading note for gamma' }).nth(1).waitFor()
            await Promise.all([gamma.started.promise, pinnedOnGamma.started.promise])

            assert.equal(await alphaNotes.count(), 0)
            assert.equal(
              await page.getByRole('button', { name: 'Pinned note first', pressed: false }).isVisible(),
              true,
            )

            // The layout stays mounted, but its first note now has gamma inputs. The saved alpha note must not reappear.
            gamma.succeed()
            const gammaNotes = current.getByRole('article', { name: 'Note for gamma' })
            await gammaNotes.nth(1).getByText('Update for gamma', { exact: true }).waitFor()
            await gammaNotes.first().getByRole('button', { name: 'Save note', pressed: false }).waitFor()

            assert.equal(await alphaNotes.count(), 0)

            // Leave before the pinned loader settles. Its prior request must stop even though this slot survives.
            const finalAlpha = hold('alpha', 'update')
            const finalBeta = hold('beta', 'update')
            const extra = hold('extra', 'update')

            await page.getByRole('link', { name: 'Alpha notes' }).click()
            await current.getByRole('heading', { name: 'Notes for alpha' }).waitFor()
            await Promise.all([finalAlpha.started.promise, finalBeta.started.promise, pinnedOnGamma.closed.promise])
            pinnedOnGamma.succeed()

            finalAlpha.fail()
            await current.getByRole('alert').filter({ hasText: 'Note for alpha is unavailable' }).nth(1).waitFor()
            finalBeta.succeed()
            await pinned.getByRole('button', { name: 'Save note', pressed: true }).waitFor()
            await page.getByText('Notes loaded: 1', { exact: true }).waitFor()

            // A browser-only input still has no server result after the destination finishes streaming.
            await page.getByRole('button', { name: 'Show another note' }).click()
            await current.getByRole('alert').filter({ hasText: 'Note for extra is unavailable' }).waitFor()

            assert.equal(extra.requests, 0)
            assert.equal(await pinned.getByRole('button', { name: 'Save note', pressed: true }).isVisible(), true)
            assert.equal(page.url(), origin + '/notes/alpha')
            assert.deepEqual(documents, [origin + '/note/start'])
            assert.deepEqual(flights, ['/notes/alpha', '/notes/gamma', '/notes/alpha'])
            for (const read of [alpha, beta, gamma, pinnedOnGamma, finalAlpha, finalBeta])
              assert.equal(read.requests, 1)
            assert.deepEqual(errors, [])
          } finally {
            await browser.close()
          }
        },
        { PROJECT_SERVICE_ORIGIN: service },
      )
    })
  },
)

test('a note saved in a hydrated layout survives the first child navigation', { timeout: 30_000 }, async () => {
  await withBuiltExample(new URL('../', import.meta.url), async (origin) => {
    const browser = await chromium.launch({ channel: 'chrome' })

    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(10_000)

      const pinned = page.getByRole('complementary', { name: 'Pinned note' })
      const scripts = deferred<void>()
      await page.route('**/*', async (route) => {
        if (route.request().resourceType() === 'script') await scripts.promise
        await route.continue()
      })

      try {
        await page.goto(origin + '/notes/alpha', { waitUntil: 'commit' })
        await pinned.getByRole('button', { name: 'Save note', disabled: true }).waitFor()
      } finally {
        scripts.resolve()
      }

      await pinned.getByRole('button', { name: 'Save note' }).click()
      await pinned.getByRole('button', { name: 'Save note', pressed: true }).waitFor()

      await page.getByRole('link', { name: 'Gamma notes' }).click()
      await page.getByRole('article', { name: 'Note for gamma' }).nth(1).getByText('Update for gamma').waitFor()
      await pinned.getByRole('button', { name: 'Save note', pressed: true }).waitFor()

      assert.equal(page.url(), origin + '/notes/gamma')
    } finally {
      await browser.close()
    }
  })
})

test('superseded and failed refreshes retain the committed page', { timeout: 60_000 }, async () => {
  await withProjectService(async (service, hold) => {
    hold('alpha', 'update').succeed()
    hold('beta', 'update').succeed()

    await withBuiltExample(
      new URL('../', import.meta.url),
      async (origin) => {
        const browser = await chromium.launch({ channel: 'chrome' })

        try {
          const page = await browser.newPage()
          page.setDefaultTimeout(10_000)
          await page.goto(origin + '/notes/alpha')
          const notes = page.getByRole('article', { name: 'Note for alpha' })
          await notes.first().getByRole('button', { name: 'Save note' }).click()
          await notes.first().getByRole('button', { name: 'Save note', pressed: true }).waitFor()

          const failedRefresh = hold('alpha', 'update')
          const unchangedPinned = hold('beta', 'update')
          await page.getByRole('button', { name: 'Refresh page', exact: true }).click()
          await Promise.all([failedRefresh.started.promise, unchangedPinned.started.promise])
          failedRefresh.fail()
          unchangedPinned.succeed()
          await page.getByRole('button', { name: 'Refresh page', exact: true }).waitFor()
          assert.equal(await notes.first().getByText('Update for alpha').isVisible(), true)

          // A newer refresh supersedes the held one. Navigating away retires its successor too.
          const firstRefresh = hold('alpha', 'update')
          const firstPinned = hold('beta', 'update')
          await page.getByRole('button', { name: 'Refresh page', exact: true }).click()
          await Promise.all([firstRefresh.started.promise, firstPinned.started.promise])
          const secondRefresh = hold('alpha', 'update')
          const secondPinned = hold('beta', 'update')
          await page.getByRole('button', { name: 'Refreshing page…' }).click()
          await Promise.all([secondRefresh.started.promise, secondPinned.started.promise])

          const next = hold('beta', 'update')
          await page.getByRole('link', { name: 'Latest note' }).click()
          await next.started.promise
          for (const retired of [firstRefresh, firstPinned, secondRefresh, secondPinned]) {
            retired.result.resolve({ status: 200, text: 'Retired note' })
          }

          next.succeed()
          await page.getByRole('heading', { name: 'Latest note' }).waitFor()
          await page.getByRole('article', { name: 'Note for beta' }).getByText('Update for beta').waitFor()
          assert.equal(await page.getByText('Retired note').count(), 0)
          assert.equal(page.url(), origin + '/note/beta')
        } finally {
          await browser.close()
        }
      },
      { PROJECT_SERVICE_ORIGIN: service },
    )
  })
})

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'

import { deferred } from '../../../packages/waypoint/test/helpers/async.ts'
import { withProjectService } from '../../../test/project-service.ts'
import { withBuiltExample } from '../../../test/with-waypoint-server.ts'

const rsc = new URL('../', import.meta.url)

test(
  'a superseding Flight navigation commits ready server content while deferred work streams',
  { timeout: 60_000 },
  async () => {
    await withProjectService(async (service, hold) => {
      const alpha = hold('alpha', 'detail')
      const oldUpdate = hold('alpha', 'update')
      const beta = hold('beta', 'detail')
      const betaUpdate = hold('beta', 'update')
      const gamma = hold('gamma', 'detail')
      const gammaUpdate = hold('gamma', 'update')

      alpha.succeed()

      await withBuiltExample(
        rsc,
        async (origin) => {
          const browser = await chromium.launch({ channel: 'chrome' })

          try {
            const page = await browser.newPage()
            page.setDefaultTimeout(10_000)

            const documents: string[] = []
            const errors: string[] = []

            page.on('pageerror', (error) => errors.push(error.message))
            page.on('console', (message) => {
              if (message.type() === 'error') errors.push(message.text())
            })
            page.on('request', (req) => {
              if (req.isNavigationRequest()) documents.push(req.url())
            })

            await page.goto(origin + '/projects/alpha', { waitUntil: 'commit' })
            await page.locator('#increment:enabled').waitFor()
            const link = (name: string) => page.getByRole('link', { name, exact: true })

            // Hold the first Flight request in transit while the old page is interactive.
            // Once the response arrives, its ready layout can commit with the child Pending.
            const requested = deferred<void>()
            const send = deferred<void>()

            await page.route(
              '**/projects/gamma',
              async (route) => {
                requested.resolve()
                await send.promise
                await route.continue()
              },
              { times: 1 },
            )

            const click = link('View related project').click()

            try {
              await requested.promise
              assert.equal(page.url(), origin + '/projects/alpha')

              await page.locator('#increment').click()
              await page.getByText('Local alpha', { exact: true }).waitFor()
            } finally {
              send.resolve()
              await click
            }

            await Promise.all([gamma.started.promise, gammaUpdate.started.promise])
            await page.locator('#project-pending').waitFor()
            assert.equal(page.url(), origin + '/projects/gamma')

            await link('Beta').click()
            await Promise.all([
              beta.started.promise,
              betaUpdate.started.promise,
              gamma.closed.promise,
              gammaUpdate.closed.promise,
            ])
            await page.locator('#project-pending').waitFor()

            assert.equal(page.url(), origin + '/projects/beta')

            beta.succeed()
            await page.getByText('Server detail for beta', { exact: true }).waitFor()

            assert.equal(page.url(), origin + '/projects/beta')
            assert.equal(await page.locator('#selected').textContent(), 'Project beta')
            assert.equal(await page.locator('#update-pending').isVisible(), true)

            gamma.succeed()
            gammaUpdate.succeed()
            oldUpdate.succeed()
            await page.waitForLoadState('load')
            assert.equal(await page.locator('#selected').textContent(), 'Project beta')

            betaUpdate.succeed()
            await page.getByText('Updated beta', { exact: true }).waitFor()

            const failed = hold('gamma', 'detail')
            const unused = hold('gamma', 'update')

            await link('Gamma').click()
            await failed.started.promise
            failed.fail()
            await page.getByText('Project unavailable', { exact: true }).waitFor()

            assert.equal(page.url(), origin + '/projects/gamma')
            assert.equal(await page.locator('main > h1').textContent(), 'Projects')

            unused.succeed()

            // Project presents the error from its nested server detail route.
            const retriedDetail = hold('gamma', 'detail')
            const retriedUpdate = hold('gamma', 'update')
            await page.getByRole('button', { name: 'Retry project' }).click()
            await Promise.all([retriedDetail.started.promise, retriedUpdate.started.promise])
            retriedDetail.succeed()
            retriedUpdate.succeed()
            await page.getByText('Server detail for gamma', { exact: true }).waitFor()
            assert.equal(retriedDetail.requests, 1)

            assert.deepEqual(documents, [origin + '/projects/alpha'])

            for (const read of [alpha, oldUpdate, beta, betaUpdate, gamma, gammaUpdate, failed, unused])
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

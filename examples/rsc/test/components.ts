import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'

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

          assert.equal(extra.requests, 0)

          // An explicit Server Component reaches this JSX during Flight navigation.
          const next = hold('beta', 'update')

          await page.getByRole('link', { name: 'Latest note' }).click()
          await page.getByRole('heading', { name: 'Latest note' }).waitFor()
          await page.getByRole('status').waitFor()
          await next.started.promise

          next.succeed()
          await page.getByRole('article', { name: 'Note for beta' }).getByText('Update for beta').waitFor()

          assert.equal(next.requests, 1)
          assert.deepEqual(documents, [origin + '/notes/alpha'])

          // Flight never executed the client-capable Notes page. It can select live
          // state, but its new loader-backed positions require a document render.
          await page.getByRole('link', { name: 'All project notes' }).click()
          await page.getByRole('heading', { name: 'Project notes' }).waitFor()
          await page.getByText('Notes loaded: 1', { exact: true }).waitFor()
          await page.getByRole('link', { name: 'Open full page' }).first().waitFor()

          assert.equal(alpha.requests, 1)
          assert.equal(next.requests, 1)
          assert.deepEqual(documents, [origin + '/notes/alpha'])

          await page.getByRole('link', { name: 'Open full page' }).first().click()
          await page.getByRole('article', { name: 'Note for alpha' }).nth(1).waitFor()

          assert.deepEqual(documents, [origin + '/notes/alpha', origin + '/notes/alpha'])
          assert.deepEqual(errors, [])
        } finally {
          await browser.close()
        }
      },
      { PROJECT_SERVICE_ORIGIN: service },
    )
  })
})

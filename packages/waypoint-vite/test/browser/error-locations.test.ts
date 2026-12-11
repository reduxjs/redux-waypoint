import type { Browser, Page } from 'playwright-core'

import { defineRoutes, layout, route } from '@reduxjs/waypoint'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withExpectedServerErrors } from '../../../../test/fixture-server-errors.ts'
import { withProjectService } from '../../../../test/project-service.ts'
import { withBrowserFixture } from './fixture.ts'

/**
 * Each owner declares an ErrorBoundary with a relative link. Its child has its own Pending view but no ErrorBoundary.
 */
const routes = defineRoutes([
  layout('./navigation-menu.tsx', [
    route('client/:id', './client-owner.tsx', [
      route('child', './linked-child.tsx'),
      route('help', './linked-help.tsx'),
    ]),
    route('server/:id', './server-owner.server.tsx', [
      route('child', './linked-child.tsx'),
      route('help', './linked-help.tsx'),
    ]),
  ]),
])

/** Open a page that records any error it reports, so the test can fail on it. */
async function openPage(browser: Browser, origin: string, errors: string[], javaScriptEnabled = true) {
  const context = await browser.newContext({ baseURL: origin, javaScriptEnabled })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)

  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  return page
}

function hydrated(page: Page) {
  return page.locator('nav[data-hydrated="true"]').waitFor()
}

/** Read the link's href with a CSS locator, which also finds the hidden copy that a page without JavaScript keeps. */
function helpLink(page: Page) {
  return page.locator('#owner-error a').getAttribute('href')
}

/**
 * Follow the ErrorBoundary to the owner's help page in the browser: through `navigate()` in the client view, or the
 * link in the server view. Hydration keeps the server's href, so only following it shows where the browser resolves it.
 */
async function followHelp(page: Page, owner: 'client' | 'server') {
  const view = page.locator('#owner-error')
  const follow =
    owner === 'client'
      ? view.getByRole('button', { name: 'Open owner help' })
      : view.getByRole('link', { name: 'Owner help' })

  await follow.click()
  await page.locator('#help').waitFor()
}

for (const owner of ['client', 'server'] as const) {
  const help = `/${owner}/a/help`

  test(
    `a ${owner} ErrorBoundary’s relative links start at its own route wherever it shows`,
    { timeout: 90_000 },
    async () => {
      await withProjectService(async (service, hold) => {
        const ownerModule = owner === 'client' ? './client-owner.tsx' : './server-owner.server.tsx'
        const environment = withExpectedServerErrors({ PROJECT_SERVICE_ORIGIN: service }, [
          [`Module "${ownerModule}" failed.`, 'Private upstream failure'],
          ['Module "./linked-child.tsx" failed.', 'Private upstream failure'],
        ])

        await withBrowserFixture(routes, environment, async (origin, browser) => {
          const errors: string[] = []

          // In place of the route that declared it. The owner's first read fails, and its child's read isn't held.
          for (const javaScriptEnabled of [false, true]) {
            const ownerRead = hold('a', 'detail')
            const page = await openPage(browser, origin, errors, javaScriptEnabled)
            const loading = page.goto(`/${owner}/a/child`)
            ;(await ownerRead.next()).respond(503, 'Unavailable')
            await loading

            assert.equal(await page.locator('#owner').count(), 0)
            assert.equal(await helpLink(page), help)

            if (javaScriptEnabled) {
              await hydrated(page)
              ownerRead.succeed()
              await followHelp(page, owner)
              assert.equal(page.url(), origin + help)
            }
          }

          // In place of a child that fails after the owner was sent.
          hold('a', 'detail').succeed()

          const noScript = await openPage(browser, origin, errors, false)
          const lateWithoutScript = hold('a-child', 'detail')
          await noScript.goto(`/${owner}/a/child`, { waitUntil: 'commit' })
          await noScript.locator('#child-pending').waitFor()
          lateWithoutScript.fail()
          await noScript.waitForLoadState()

          // React streams the ErrorBoundary as a hidden copy that only its script moves into place.
          assert.equal(await noScript.locator('#owner').isVisible(), true)
          assert.equal(await noScript.locator('#child-pending').isVisible(), true)
          assert.equal(await noScript.locator('#owner-error').isVisible(), false)
          assert.equal(await helpLink(noScript), help)

          const late = hold('a-child', 'detail')
          const page = await openPage(browser, origin, errors)
          await page.goto(`/${owner}/a/child`, { waitUntil: 'commit' })
          await page.locator('#child-pending').waitFor()
          await hydrated(page)

          late.fail()
          await page.locator('#owner #owner-error').waitFor()
          assert.equal(await helpLink(page), help)

          await followHelp(page, owner)
          assert.equal(page.url(), origin + help)

          // During a navigation, the ErrorBoundary replaces the owner.
          const navigation = await openPage(browser, origin, errors)
          hold('a-child', 'detail').fail()
          await navigation.goto(`/${owner}/a`)
          await hydrated(navigation)

          await navigation.getByRole('link', { name: 'Owner child' }).click()
          await navigation.locator('#owner-error').waitFor()
          assert.equal(await navigation.locator('#owner').count(), 0)
          assert.equal(await helpLink(navigation), help)

          await followHelp(navigation, owner)
          assert.equal(navigation.url(), origin + help)

          assert.deepEqual(errors, [])
        })
      })
    },
  )
}

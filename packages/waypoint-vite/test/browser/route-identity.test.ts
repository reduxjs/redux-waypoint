import type { Browser, Page } from 'playwright-core'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withExpectedServerErrors } from '../../../../test/fixture-server-errors.ts'
import { withBrowserFixture } from './fixture.ts'

/**
 * The team and the group own error boundaries. The vault renders only on the server. The pathless layout shares the
 * group’s pattern, and the shared file occurs twice with the outer pattern and once more below the middle route.
 */
const routes = defineRoutes([
  layout('./identity-layout.tsx', [
    index('./identity-home.tsx'),
    route('teams/:team', './identity-team.tsx', [
      index('./identity-team-index.tsx'),
      route('members/:member', './identity-member.tsx'),
      route('missing', './identity-missing.tsx'),
      route('missing-view', './identity-missing-view.tsx'),
      route('vault/:vault', './identity-vault.server.tsx', [
        route('reader', './identity-vault-reader.tsx'),
        route('selector', './identity-vault-selector.tsx'),
        route('probe', './identity-probe.tsx'),
      ]),
    ]),
    route('clubs/:team', './identity-team.tsx', [route('members/:member', './identity-member.tsx')]),
    route('groups/:group', './identity-group.tsx', [
      layout('./identity-pathless.tsx', [
        route('selector', './identity-ambiguous.tsx'),
        route('view', './identity-ambiguous-view.tsx'),
        route('probe', './identity-probe.tsx'),
      ]),
    ]),
    route('shared/:id', './identity-shared.tsx', [
      layout('./identity-shared.tsx', [
        route('mid/:mid', './identity-middle.tsx', [
          route('inner', './identity-shared.tsx', [index('./identity-shared-leaf.tsx')]),
        ]),
      ]),
    ]),
  ]),
])

/** Open a page that records every error it reports, including hydration mismatches, so the test can fail on them. */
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
  return page.locator('main[data-hydrated="true"]').waitFor()
}

async function textOf(page: Page, selector: string) {
  return (await page.locator(selector).textContent())?.trim()
}

test('components and selectors find the routes above them by ID or pattern', { timeout: 180_000 }, async (t) => {
  const missingSelection =
    'No enclosing route has the pattern "/teams/:team/elsewhere". Enclosing routes: ' +
    '"/" (./identity-layout.tsx), "/teams/:team" (./identity-team.tsx).'
  const missingView =
    'No enclosing route has the pattern "/teams/:team/elsewhere". Enclosing routes: ' +
    '"/" (./identity-layout.tsx), "/teams/:team" (./identity-team.tsx), "/teams/:team/missing-view" (./identity-missing-view.tsx).'
  const ambiguous =
    'The pattern "/groups/:group" names more than one enclosing route: ' +
    '"/groups/:group" (./identity-group.tsx), "/groups/:group" (./identity-pathless.tsx). ' +
    'Read a pathless layout’s data through its own props, or give it a path of its own.'
  const serverOnly =
    'The route "vault" renders only on the server, ' +
    'so code that runs in the browser can’t read its data. ' +
    'Read it in the select of a server-only route, or pass what the browser needs down as props.'
  const environment = withExpectedServerErrors({}, [
    ['Module "./identity-missing.tsx" failed.', missingSelection],
    ['Module "./identity-ambiguous.tsx" failed.', ambiguous],
    ['Module "./identity-vault-selector.tsx" failed.', serverOnly],
    missingView,
    ambiguous,
    serverOnly,
  ])

  await withBrowserFixture(routes, environment, async (origin, browser) => {
    await t.test('a view reads its named parent and follows its selection alongside a pattern lookup', async () => {
      const errors: string[] = []

      const server = await openPage(browser, origin, errors, false)
      await server.goto('/teams/red/members/ada')
      assert.equal(await textOf(server, '#member-team'), 'Team red in Identity, title original')

      const page = await openPage(browser, origin, errors)
      await page.goto('/teams/red/members/ada')
      await hydrated(page)

      assert.equal(await textOf(page, '#member-team'), 'Team red in Identity, title original')

      // A deferred field of the parent’s loader record is the same Promise the parent received.
      await page.locator('#member-motto').filter({ hasText: 'Motto of red' }).waitFor()

      await page.getByRole('button', { name: 'Revise title' }).click()
      await page.locator('#member-team').filter({ hasText: 'title loaded' }).waitFor()

      assert.deepEqual(errors, [])
    })

    await t.test('an index reads the layout or route that shares its pattern', async () => {
      const errors: string[] = []
      const page = await openPage(browser, origin, errors)

      await page.goto('/')
      await hydrated(page)
      assert.equal(await textOf(page, '#home'), 'Home of Identity')

      await page.goto('/teams/red')
      await hydrated(page)
      assert.equal(await textOf(page, '#team-index'), 'Index of Team red (red), title original')

      await page.getByRole('button', { name: 'Revise title' }).click()
      await page.locator('#team-index').filter({ hasText: 'title loaded' }).waitFor()

      assert.deepEqual(errors, [])
    })

    await t.test('a selector reads its named parent’s inputs and loader record across navigation', async () => {
      const errors: string[] = []
      const page = await openPage(browser, origin, errors)

      // The member selector defaults the tab to overview.
      await page.goto('/teams/red/members/ada')
      await hydrated(page)
      assert.equal(await textOf(page, '#member-summary'), 'ada of red on overview, Team red')

      await page.goto('/teams/red/members/ada?tab=roster')
      await hydrated(page)
      assert.equal(await textOf(page, '#member-summary'), 'ada of red on roster, Team red')

      // The same module and descendant are also mounted under a different pattern.
      await page.goto('/clubs/blue/members/ada')
      await hydrated(page)
      assert.equal(await textOf(page, '#member-summary'), 'ada of blue on overview, Team blue')
      assert.equal(await textOf(page, '#member-team'), 'Team blue in Identity, title original')

      // A navigation runs the same lookups from a Flight response.
      await page.getByRole('link', { name: 'Home', exact: true }).click()
      await page.locator('#home').waitFor()
      await page.getByRole('link', { name: 'Ada', exact: true }).click()
      await page.locator('#member-summary').filter({ hasText: 'ada of red on roster, Team red' }).waitFor()

      assert.equal(await textOf(page, '#member-team'), 'Team red in Identity, title original')
      await page.locator('#member-motto').filter({ hasText: 'Motto of red' }).waitFor()

      assert.deepEqual(errors, [])
    })

    await t.test('a file at several levels reads the routes above its outermost occurrence', async () => {
      const errors: string[] = []
      const page = await openPage(browser, origin, errors)

      await page.goto('/shared/a/mid/b/inner')
      await hydrated(page)

      // Each occurrence selects with the same lookup, so none of them finds the middle route, even the one below it.
      const summaries = page.locator('.shared-summary')
      const original = 'Shared a in Identity with title original, misses the middle'
      assert.deepEqual(await summaries.allTextContents(), [original, original, original])
      assert.equal(await textOf(page, '#shared-leaf'), 'Outer a misses the middle, Middle b, inner a misses the middle')

      // The browser selects again after a change, with the routes above the outermost occurrence.
      await page.getByRole('button', { name: 'Revise title' }).click()
      await summaries.filter({ hasText: 'title loaded' }).nth(2).waitFor()

      const loaded = 'Shared a in Identity with title loaded, misses the middle'
      assert.deepEqual(await summaries.allTextContents(), [loaded, loaded, loaded])
      assert.deepEqual(errors, [])
    })

    await t.test('a selector that names a missing or ambiguous route shows the nearest ErrorBoundary', async () => {
      const errors: string[] = []

      for (const javaScriptEnabled of [false, true]) {
        const page = await openPage(browser, origin, errors, javaScriptEnabled)

        // No route above has the pattern. The route owns its ErrorBoundary.
        await page.goto('/teams/red/missing')
        if (javaScriptEnabled) await hydrated(page)
        assert.equal(await textOf(page, '#missing-error'), 'Missing error: Unable to load this route.')
        assert.equal(await textOf(page, '#team h1'), 'Team red')

        // The group and its pathless layout both have the pattern. The group owns the nearest ErrorBoundary.
        await page.goto('/groups/g/selector')
        if (javaScriptEnabled) await hydrated(page)
        assert.equal(await textOf(page, '#group-error'), 'Group error: Unable to load this route.')
        assert.equal(await page.locator('#pathless').count(), 0)
      }

      assert.deepEqual(errors, [])
    })

    await t.test('a client route’s selector can’t read a server-only route on the server either', async () => {
      const errors: string[] = []

      for (const javaScriptEnabled of [false, true]) {
        const page = await openPage(browser, origin, errors, javaScriptEnabled)

        await page.goto('/teams/red/vault/v1/selector')
        if (javaScriptEnabled) await hydrated(page)

        assert.equal(await textOf(page, '#vault-summary'), 'Vault v1 of Team red on overview')
        assert.equal(await textOf(page, '#vault-selector-error'), 'Vault selector error: Unable to load this route.')
      }

      assert.deepEqual(errors, [])
    })

    await t.test('the browser’s lookup finds the routes the server’s would', async () => {
      const errors: string[] = []
      const page = await openPage(browser, origin, errors)
      const read = (target: string) => page.getByRole('button', { name: `Read ${target}`, exact: true }).click()
      const found = (text: string) => page.locator('#probe').filter({ hasText: text }).waitFor()
      const failed = () => page.locator('#probe-error').waitFor()

      // The probe’s lookup runs only after a Redux change, so the server never saw it.
      await page.goto('/teams/red/vault/v1/probe')
      await hydrated(page)
      await found('Found nothing yet')

      await read('named')
      await found('Team red')

      await read('team')
      await found('Found /teams/:team')

      await read('vault')
      await failed()
      assert.equal(await textOf(page, '#vault-summary'), 'Vault v1 of Team red on overview')

      // The probe recovers when it reads a route the browser has.
      await read('layout')
      await found('Found /')

      await read('elsewhere')
      await failed()

      await read('group')
      await failed()

      await page.goto('/groups/g/probe')
      await hydrated(page)

      await read('group')
      await failed()

      await read('layout')
      await found('Found /')

      await read('named')
      await failed()

      await read('team')
      await failed()

      assert.deepEqual(errors, [])
    })

    await t.test('a server-only route reads its client parent in its selector and receives it as props', async () => {
      const errors: string[] = []

      const response = await fetch(origin + '/teams/red/vault/v1?tab=keys')
      assert.equal(response.status, 200)
      assert.doesNotMatch(await response.text(), /vault-private-record/)

      const server = await openPage(browser, origin, errors, false)
      await server.goto('/teams/red/vault/v1?tab=keys')
      assert.equal(await textOf(server, '#vault-summary'), 'Vault v1 of Team red on keys')

      const page = await openPage(browser, origin, errors)
      await page.goto('/')
      await hydrated(page)

      await page.getByRole('link', { name: 'Vault', exact: true }).click()
      await page.locator('#vault-summary').filter({ hasText: 'Vault v1 of Team red on keys' }).waitFor()

      assert.deepEqual(errors, [])
    })

    await t.test(
      'a view that names a route it can’t read fails the same way on the server and in the browser',
      async () => {
        const views = [
          {
            link: 'Missing view',
            path: '/teams/red/missing-view',
            error: 'No enclosing route has the pattern "/teams/:team/elsewhere".',
          },
          {
            link: 'Ambiguous view',
            path: '/groups/g/view',
            error: 'The pattern "/groups/:group" names more than one enclosing route',
          },
          {
            link: 'Vault reader',
            path: '/teams/red/vault/v1/reader',
            error: 'The route "vault" renders only on the server',
          },
        ]

        for (const { link, path, error } of views) {
          // The view throws while the server renders the document, outside any boundary.
          const response = await fetch(origin + path)
          assert.equal(response.status, 500)

          const html = await response.text()
          assert.match(html, /<h1>Internal Server Error<\/h1>/)
          assert.doesNotMatch(html, /enclosing route|renders only on the server/)

          // A navigation renders the view in the browser, which throws the same error.
          const errors: string[] = []
          const page = await openPage(browser, origin, errors)
          await page.goto('/')
          await hydrated(page)

          const thrown = page.waitForEvent('pageerror')
          await page.getByRole('link', { name: link, exact: true }).click()
          assert.ok((await thrown).message.startsWith(error), `${link} threw: ${(await thrown).message}`)
        }
      },
    )
  })
})

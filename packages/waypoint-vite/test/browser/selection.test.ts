import type { Browser } from 'playwright-core'

import type { HoldRead } from '../../../../test/project-service.ts'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withExpectedServerErrors } from '../../../../test/fixture-server-errors.ts'
import { withProjectService } from '../../../../test/project-service.ts'
import { withBrowserFixture } from './fixture.ts'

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

      const environment = withExpectedServerErrors({ PROJECT_SERVICE_ORIGIN: service }, ['Private upstream failure'])
      await withBrowserFixture(routes, environment, async (origin, browser) => {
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
        // can still show Pending, and the nearest ErrorBoundary can recover when the user chooses other data.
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

        assert.equal(await button('Retry selection').isVisible(), true)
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

        await button('rejected').click()
        await text('Page error: Unable to load this route.').waitFor()
        assert.equal(await button('Retry selection').count(), 0)
        await button('cached').click()
        await text('Cached').waitFor()

        await button('throw').click()
        await text('Page error: Unable to load this route.').waitFor()
        assert.equal(await button('Retry selection').count(), 0)
        assert.equal(await page.locator('#note').count(), 1)

        await button('cached').click()
        await text('Cached').waitFor()

        assert.deepEqual(errors, [])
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

    const environment = withExpectedServerErrors({ PROJECT_SERVICE_ORIGIN: service }, ['Private upstream failure'])
    await withBrowserFixture(routes, environment, async (origin, browser) => {
      await run(origin, browser, first)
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

test('a browser-mounted managed component keeps its Redux provider when its parent rerenders', async () => {
  await withBrowserFixture(defineRoutes([index('./provider-page.tsx')]), {}, async (origin, browser) => {
    const page = await browser.newPage()
    page.setDefaultTimeout(5000)
    await page.goto(origin)

    // The counter mounts after hydration, so it has no server snapshot. Both parent and child read the revision.
    const counter = page.getByRole('status')
    await counter.filter({ hasText: 'Selected 0, hook 0' }).waitFor()
    await page.evaluate("document.querySelector('output').setAttribute('data-mounted', '')")

    await page.getByRole('button', { name: 'Revise 0' }).click()
    await page.getByRole('button', { name: 'Revise 1' }).waitFor()
    await counter.filter({ hasText: 'Selected 1, hook 1' }).waitFor()

    assert.equal(await counter.getAttribute('data-mounted'), '')
    assert.equal(await counter.getAttribute('data-same-context'), 'true')
    assert.equal(await counter.getAttribute('data-same-subscription'), 'true')
  })
})

test('a managed component owns its default error presentation and recovers after a selection change', async () => {
  const routes = defineRoutes([layout('./selection-layout.tsx', [index('./component-page.tsx')])])

  const environment = withExpectedServerErrors({}, [
    ['Component "components/ProjectBadge.tsx" failed.', 'Private badge error'],
  ])

  await withBrowserFixture(routes, environment, async (origin, browser) => {
    const page = await browser.newPage()
    page.setDefaultTimeout(5_000)

    const fallback = page.getByRole('alert').filter({ hasText: 'Unable to load this component.' })
    const badge = page.getByText('Badge revision 0')

    await page.goto(origin + '/?fail=initial')
    await fallback.waitFor()

    assert.equal(await page.getByRole('button', { name: 'Toggle child' }).isVisible(), true)

    await page.goto(origin)
    await page.locator('main[data-hydrated="true"]').waitFor()
    await badge.waitFor()

    await page.getByRole('button', { name: 'throw', exact: true }).click()
    await fallback.waitFor()

    assert.equal(await badge.isVisible(), false)
    assert.equal(await page.getByRole('button', { name: 'Toggle child' }).isVisible(), true)

    await page.getByRole('button', { name: 'cached', exact: true }).click()
    await badge.waitFor()

    assert.equal(await fallback.count(), 0)
  })
})

test('a late refresh rejection reaches its ErrorBoundary and can retry the loader', { timeout: 60_000 }, async () => {
  const routes = defineRoutes([layout('./selection-layout.tsx', [route('selection', './selection-page.tsx')])])

  await withProjectService(async (service, hold) => {
    hold('selection', 'detail').succeed()
    hold('selection', 'update').succeed()

    const environment = withExpectedServerErrors({ PROJECT_SERVICE_ORIGIN: service }, ['Private upstream failure'])
    await withBrowserFixture(routes, environment, async (origin, browser) => {
      const page = await browser.newPage()
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const value = page.locator('#value')

      await page.goto(origin + '/selection')
      await button('Count 0').click()
      await button('first').click()
      await value.filter({ hasText: 'Server detail for selection' }).waitFor()

      // SSR selects the cached value. This browser still needs the first loader field.
      const failed = hold('selection', 'detail')
      await button('Refresh selection').click()
      await failed.started.promise
      await page.getByLabel('Navigation').filter({ hasText: 'idle' }).waitFor()
      await button('Count 1').waitFor()
      assert.equal(await value.textContent(), 'Server detail for selection')

      failed.fail()
      await page.getByText('Layout error: Unable to load this route.', { exact: true }).waitFor()
      assert.equal(await value.count(), 0)

      const refreshed = hold('selection', 'detail')
      await button('Retry selection').click()
      await refreshed.started.promise
      refreshed.result.resolve({ status: 200, text: 'Refreshed detail' })
      await value.filter({ hasText: 'Refreshed detail' }).waitFor()
      assert.equal(refreshed.requests, 1)
      assert.equal(await button('Retry selection').count(), 0)

      const next = hold('selection', 'detail')
      await page.getByRole('link', { name: 'Change inputs' }).click()
      await next.started.promise
      await page.getByText('Page pending', { exact: true }).waitFor()
      assert.equal(await value.isVisible(), false)

      next.succeed()
      await value.filter({ hasText: 'Server detail for selection' }).waitFor()
    })
  })
})

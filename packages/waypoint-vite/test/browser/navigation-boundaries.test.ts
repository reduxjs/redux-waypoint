import type { Response } from 'playwright-core'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withExpectedServerErrors } from '../../../../test/fixture-server-errors.ts'
import { withProjectService } from '../../../../test/project-service.ts'
import { withBrowserFixture, withFixture } from './fixture.ts'

test(
  'navigation reveals a ready layout independently of hidden and reached child selections',
  { timeout: 60_000 },
  async () => {
    const routes = defineRoutes([
      index('./navigation-menu.tsx'),
      route('waiting', './selection-page.tsx'),
      layout('./navigation-menu.tsx', [
        route('quiet/:id', './quiet-layout.tsx', [index('./hidden.server.tsx')]),
        route('managed', './selection-page.tsx'),
        route('server', './pending-layout.server.tsx', [index('./inherited-selection.tsx')]),
        route('progress/:boundary', './selection-layout.tsx', [index('./inherited-selection.tsx')]),
      ]),
    ])

    await withProjectService(async (service, hold) => {
      await withBrowserFixture(routes, { PROJECT_SERVICE_ORIGIN: service }, async (origin, browser) => {
        const page = await browser.newPage()
        page.setDefaultTimeout(8_000)

        const documents: string[] = []
        const errors: string[] = []

        page.on('request', (request) => {
          if (request.isNavigationRequest()) documents.push(request.url())
        })
        page.on('pageerror', (error) => errors.push(error.message))

        await page.goto(origin, { waitUntil: 'commit' })
        await page.locator('nav[data-hydrated="true"]').waitFor()

        const abandoned = hold('selection', 'detail')
        hold('selection', 'update').succeed()

        await page.getByRole('link', { name: 'Waiting root' }).click()
        await abandoned.started.promise
        assert.equal(page.url(), origin + '/')

        await page.getByRole('link', { name: 'Quiet layout' }).click()
        await abandoned.closed.promise
        abandoned.succeed()
        await page.getByText(/^Selected \d+, hook \d+, store \d+$/).waitFor()

        assert.equal(page.url(), origin + '/quiet/seed')
        assert.equal(await page.getByText('Hidden Server Component pending').count(), 0)

        for (const [link, fallback, path] of [
          ['Managed child', 'Page pending', '/managed?wait'],
          ['Native child', 'Inline pending', '/progress/native?wait'],
          ['Server fallback', 'Server layout pending', '/server?wait'],
        ] as const) {
          const field = hold('selection', 'detail')
          hold('selection', 'update').succeed()

          await page.getByRole('link', { name: link }).click()
          await field.started.promise
          await page.getByText(fallback, { exact: true }).waitFor()

          assert.equal(page.url(), origin + path)
          assert.equal(await page.getByRole('navigation', { name: 'Destinations' }).isVisible(), true)

          field.succeed()
          await page.getByText('Server detail for selection', { exact: true }).waitFor()
          assert.equal(field.requests, 1)
        }

        assert.deepEqual(documents, [origin + '/'])
        assert.deepEqual(errors, [])
      })
    })
  },
)

function failedChildEnvironment(service: string) {
  return withExpectedServerErrors({ PROJECT_SERVICE_ORIGIN: service }, [
    ['Module "./required-child.server.tsx" failed.', 'Private child loader failure'],
  ])
}

const failingChild = index('./required-child.server.tsx')
const failureRoutes = defineRoutes([
  index('./navigation-menu.tsx'),
  route('waiting', './selection-page.tsx', [failingChild]),
  route('managed', './inherited-selection.tsx', [failingChild]),
  route('quiet/seed', './inherited-selection.tsx', [failingChild]),
])

test('an unowned child failure ends a navigation whose outer selection is pending', { timeout: 30_000 }, async () => {
  await withProjectService(async (service, hold) => {
    const parent = hold('selection', 'detail')
    hold('selection', 'update').succeed()
    const child = hold('child', 'detail')

    await withFixture(failureRoutes, failedChildEnvironment(service), async (origin) => {
      try {
        const [failure] = await Promise.all([
          fetch(origin + '/waiting?wait', {
            headers: { Accept: 'text/x-component' },
            signal: AbortSignal.timeout(8_000),
          }),
          Promise.all([parent.started.promise, child.started.promise]).then(() => child.fail()),
        ])

        assert.equal(failure.status, 500)

        const html = await failure.text()
        assert.match(html, /<h1>Internal Server Error<\/h1>/)
        assert.doesNotMatch(html, /Private child loader failure/)

        await parent.closed.promise
      } finally {
        parent.succeed()
      }
    })
  })
})

for (const pending of [true, false]) {
  const title = pending
    ? 'a navigation shows an enclosing ErrorBoundary while its own selection is pending'
    : 'a ready navigation layout can omit a child whose loader failed'

  test(title, { timeout: 30_000 }, async () => {
    await withProjectService(async (service, hold) => {
      const parent = hold('selection', 'detail')
      hold('selection', 'update').succeed()
      const child = hold('child', 'detail')

      await withBrowserFixture(failureRoutes, failedChildEnvironment(service), async (origin, browser) => {
        try {
          const page = await browser.newPage()
          page.setDefaultTimeout(8_000)

          const documents: string[] = []
          page.on('request', (request) => {
            if (request.isNavigationRequest()) documents.push(request.url())
          })

          await page.goto(origin)
          await page.locator('nav[data-hydrated="true"]').waitFor()

          const flights: Response[] = []
          page.on('response', (response) => {
            if (response.request().headers().accept === 'text/x-component') flights.push(response)
          })

          await page.getByRole('link', { name: pending ? 'Managed child' : 'Quiet layout' }).click()
          await Promise.all([parent.started.promise, child.started.promise])
          child.fail()

          const expected = pending ? 'Page error: Unable to load this route.' : 'Cached'
          await page.getByText(expected, { exact: true }).waitFor()

          assert.equal(flights.length, 1)
          const flight = flights[0]!
          assert.equal(flight.status(), 500)
          assert.equal(flight.headers()['content-type'], 'text/x-component')
          assert.equal(flight.headers()['cache-control'], 'no-store')

          assert.equal(page.url(), origin + (pending ? '/managed?wait' : '/quiet/seed'))
          assert.deepEqual(documents, [origin + '/'])
        } finally {
          parent.succeed()
        }
      })
    })
  })
}

test('stops upstream reads for omitted children', { timeout: 30_000 }, async (t) => {
  const child = index('./deferred-child.server.tsx')
  const routes = defineRoutes([
    route('quiet/:id', './quiet-layout.tsx', [child]),
    route('server', './omitting-layout.server.tsx', [child]),
  ])

  await withProjectService(async (service, hold) => {
    await withFixture(routes, { PROJECT_SERVICE_ORIGIN: service }, async (origin) => {
      for (const [path, accept, expected] of [
        ['/quiet/held', 'text/html', /Selected 1, hook 1, store 1/],
        ['/server', 'text/x-component', /Server layout without children/],
      ] as const) {
        await t.test(`after the ${accept} response completes`, async () => {
          const layout = hold('layout', 'detail')
          const omitted = hold('child', 'detail')

          try {
            const pending = fetch(origin + path, { headers: { Accept: accept } })
            await Promise.all([layout.started.promise, omitted.started.promise])
            layout.succeed()

            const response = await pending
            assert.equal(response.status, 200)
            assert.match(await response.text(), expected)
            await omitted.closed.promise
          } finally {
            layout.succeed()
            omitted.succeed()
          }
        })
      }

      await t.test('when a navigation is canceled while its layout loads', async () => {
        const layout = hold('layout', 'detail')
        const omitted = hold('child', 'detail')
        const request = new AbortController()

        try {
          const response = fetch(origin + '/quiet/held', {
            headers: { Accept: 'text/x-component' },
            signal: request.signal,
          })
          await Promise.all([layout.started.promise, omitted.started.promise])

          request.abort()
          await assert.rejects(response, { name: 'AbortError' })
          await Promise.all([layout.closed.promise, omitted.closed.promise])
        } finally {
          request.abort()
          layout.succeed()
          omitted.succeed()
        }
      })
    })
  })
})

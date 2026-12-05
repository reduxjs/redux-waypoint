import type { Page } from 'playwright-core'

import type { HoldRead } from '../../../../test/project-service.ts'

import { defineRoutes, layout, route } from '@reduxjs/waypoint'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withProjectService } from '../../../../test/project-service.ts'
import { deferred } from '../../../waypoint/test/helpers/async.ts'
import { withBrowserFixture } from './fixture.ts'

async function withNavigationFixture(run: (page: Page, origin: string, hold: HoldRead) => Promise<void>) {
  const file = './navigation-route.tsx'
  const routes = defineRoutes([
    layout(file, [route('one/:id', file), route('two/:id', file)]),
    route('filtered', './index.tsx'),
  ])

  await withProjectService(async (service, hold) => {
    await withBrowserFixture(routes, { PROJECT_SERVICE_ORIGIN: service }, async (origin, browser) => {
      const page = await browser.newPage()
      page.setDefaultTimeout(10_000)

      await run(page, origin, hold)
    })
  })
}

test('a shared module has distinct route instances and one live store', { timeout: 60_000 }, async () => {
  await withNavigationFixture(async (page, origin, hold) => {
    const errors: string[] = []
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(`${msg.text()} (${msg.location().url})`)
    })
    page.on('pageerror', (error) => errors.push(error.message))

    const flights: string[] = []
    page.on('request', (req) => {
      if (req.headers().accept === 'text/x-component') flights.push(req.url())
    })

    const link = (name: string) => page.getByRole('link', { name, exact: true })
    const button = (name: string) => page.getByRole('button', { name, exact: true })

    const initial = hold('shared', 'update')
    initial.succeed()

    await page.goto(origin + '/one/shared')
    await button('Layout count 0').click()
    await button('Page count 0').click()
    await button('Edit note').click()
    await button('Layout count 1').waitFor()

    assert.deepEqual(flights, [])

    const loading = hold('shared', 'update')

    await link('Two').click()
    await page.locator('#loaded').filter({ hasText: '/two/shared' }).waitFor()
    await button('Layout count 1').waitFor()
    await button('Page count 0').click()

    assert.equal(await page.locator('#route').textContent(), '/two/shared | /two/:id')
    assert.equal(await page.locator('#store').textContent(), 'Same store')
    assert.equal(await page.locator('#note').textContent(), 'my note')
    assert.equal(await page.locator('#title').textContent(), 'loaded')

    const current = hold('new', 'update')

    await link('New').click()
    await page.locator('#loaded').filter({ hasText: '/two/new' }).waitFor()
    await loading.closed.promise
    await button('Page count 0').waitFor()

    assert.equal(await page.locator('#route').textContent(), '/two/new | /two/:id')
    assert.equal(await page.locator('#title').textContent(), 'loaded')
    assert.equal(await page.locator('#store').textContent(), 'Same store')

    await button('Read detail').click()
    await page.getByText('Waiting for selected detail', { exact: true }).waitFor()

    current.succeed()
    await page.locator('#title').filter({ hasText: 'Update for new' }).waitFor()

    loading.fail()
    await button('Layout count 1').waitFor()

    assert.equal(initial.requests, 1)
    assert.equal(loading.requests, 1)
    assert.equal(current.requests, 1)
    assert.deepEqual(flights, [origin + '/two/shared?write', origin + '/two/new'])

    // The layout owns this selection failure. A new delivery must release the
    // old source even though the same layout and error boundary persist.
    const broken = hold('shared', 'update')
    broken.fail()

    await link('One').click()
    await page.getByText('Detail unavailable', { exact: true }).waitFor()

    const recovery = hold('new', 'update')
    recovery.succeed()

    await link('Return to new project').click()
    await page.locator('#loaded').filter({ hasText: '/two/new' }).waitFor()

    assert.equal(await page.locator('#note').textContent(), 'my note')
    assert.deepEqual(errors, [])
  })
})

test('links preserve anchor defaults and fall back to the document handler', { timeout: 60_000 }, async () => {
  await withNavigationFixture(async (page, origin, hold) => {
    hold('shared', 'update').succeed()

    const flights: string[] = []
    page.on('request', (request) => {
      if (request.headers().accept === 'text/x-component') flights.push(request.url())
    })

    const link = (name: string) => page.getByRole('link', { name, exact: true })

    await page.goto(origin + '/one/shared')
    await page.getByRole('button', { name: 'Layout count 0' }).click()
    await link('Prevented').click()
    await page.getByRole('button', { name: 'Layout count 2' }).waitFor()

    assert.deepEqual(flights, [])

    const [download] = await Promise.all([page.waitForEvent('download'), link('Download').click()])
    assert.equal(download.suggestedFilename(), 'project.html')

    const [tab] = await Promise.all([
      page.context().waitForEvent('page'),
      link('Two').click({ modifiers: ['ControlOrMeta'] }),
    ])
    await tab.close()

    assert.equal(flights.length, 0)

    const [native] = await Promise.all([
      page.waitForRequest((req) => req.isNavigationRequest()),
      link('Target').click(),
    ])

    assert.equal(native.url(), origin + '/two/shared')
    assert.equal(flights.length, 0)

    await page.route('https://external.example/**', (r) =>
      r.fulfill({ contentType: 'text/html', body: 'External destination' }),
    )

    for (const [label, path, status, heading] of [
      ['Missing', '/missing', 404, 'Not Found'],
      ['Invalid filter', '/filtered?size=1&size=2', 400, 'Bad Request'],
    ] as const) {
      await page.locator('button:enabled').filter({ hasText: 'Layout count' }).waitFor()
      const matches = (url: string) => url === origin + path
      const [flight, document] = await Promise.all([
        page.waitForResponse(
          (response) => response.request().headers().accept === 'text/x-component' && matches(response.url()),
        ),
        page.waitForResponse((response) => response.request().isNavigationRequest() && matches(response.url())),
        link(label).click(),
      ])
      assert.equal(flight.status(), status)
      assert.equal(document.status(), status)
      await page.getByRole('heading', { name: heading }).waitFor()
      await page.goBack()
    }
    await link('External').click()
    await page.getByText('External destination').waitFor()

    assert.deepEqual(flights, [origin + '/missing', origin + '/filtered?size=1&size=2'])
  })
})

test(
  'hooks and links share pending state, route-relative URLs and entry-scoped history',
  { timeout: 60_000 },
  async () => {
    await withNavigationFixture(async (page, origin, hold) => {
      for (const id of ['shared', 'new', 'next']) hold(id, 'update').succeed()

      const documents: string[] = []
      const flights: string[] = []
      const errors: string[] = []

      page.on('pageerror', (error) => errors.push(error.message))
      page.on('request', (request) => {
        if (request.isNavigationRequest()) documents.push(request.url())
        if (request.headers().accept === 'text/x-component') flights.push(request.url())
      })

      const link = (name: string) => page.getByRole('link', { name, exact: true })
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const navigation = page.locator('#navigation')

      const historySize = () => page.evaluate<number>('history.length')
      const entryKey = () => page.evaluate<string>('history.state.waypointEntry')
      const scroll = () => page.evaluate<number>('window.scrollY')
      const loaded = (path: string) => page.locator('#loaded').filter({ hasText: path }).waitFor()

      await page.goto(origin + '/one/shared')
      await button('Layout count 0').click()

      const initialKey = await entryKey()
      const initialSize = await historySize()

      assert.equal(await link('Layout settings').getAttribute('href'), '/settings')
      assert.equal(await link('Edit this route').getAttribute('href'), '/one/shared/edit')
      assert.equal(await link('Parent route').getAttribute('href'), '/')

      const started = deferred<void>()
      const release = deferred<void>()

      await page.route(
        '**/one/next',
        async (intercept) => {
          started.resolve()
          await release.promise
          await intercept.continue()
        },
        { times: 1 },
      )

      try {
        await button('Push project').click()
        await started.promise
        await navigation.filter({ hasText: 'push /one/next' }).waitFor()

        assert.equal(page.url(), origin + '/one/shared')
        assert.equal(await page.locator('#route').textContent(), '/one/shared | /one/:id')

        await page.evaluate('scrollTo(0, 430)')
      } finally {
        release.resolve()
      }

      await loaded('/one/next')
      await navigation.filter({ hasText: 'Idle' }).waitFor()
      const secondKey = await entryKey()

      assert.notEqual(initialKey, secondKey)
      assert.equal(await historySize(), initialSize + 1)
      assert.equal(await scroll(), 0)

      await button('Replace project').click()
      await loaded('/two/new')

      assert.equal(page.url(), origin + '/two/new?tab=my%20work')
      assert.equal(await entryKey(), secondKey)
      assert.equal(await historySize(), initialSize + 1)
      assert.equal(await link('Jump to marker').getAttribute('href'), '/two/new?tab=my%20work#marker')

      await page.evaluate('scrollTo(0, 720)')

      const backStarted = deferred<void>()
      const releaseBack = deferred<void>()

      await page.route(
        '**/one/shared',
        async (intercept) => {
          backStarted.resolve()
          await releaseBack.promise
          await intercept.continue()
        },
        { times: 1 },
      )

      await page.evaluate(`
        window.navigation?.addEventListener('navigate', event => {
          document.documentElement.dataset.precommit = String(event.cancelable && event.canIntercept &&
            event.destination.sameDocument && 'NavigationPrecommitController' in window)
        }, { once: true })
      `)
      await page.evaluate('history.back()')

      try {
        await backStarted.promise
        await navigation.filter({ hasText: 'traverse /one/shared' }).waitFor()

        const precommit = await page.locator('html').getAttribute('data-precommit')
        assert.equal(page.url(), origin + (precommit === 'true' ? '/two/new?tab=my%20work' : '/one/shared'))
        assert.equal(await page.locator('#route').textContent(), '/two/new | /two/:id')
        assert.equal(await page.locator('#store').textContent(), 'Same store')
      } finally {
        releaseBack.resolve()
      }

      await loaded('/one/shared')
      assert.equal(await entryKey(), initialKey)
      assert.equal(await scroll(), 430)

      await page.goForward()
      await loaded('/two/new')

      assert.equal(await scroll(), 720)
      assert.equal(await entryKey(), secondKey)
      assert.equal(await historySize(), initialSize + 1)
      await button('Layout count 1').waitFor()

      await link('Details query').click()
      await page.waitForURL('**/two/new?tab=details')
      assert.equal(await link('Jump to marker').getAttribute('href'), '/two/new?tab=details#marker')

      const beforeHash = flights.length
      await link('Jump to marker').click()
      await page.waitForURL((url) => url.hash === '#marker')
      assert.ok((await scroll()) > 0)

      await Promise.all([page.waitForURL(origin + '/two/new?tab=details'), page.goBack()])
      assert.equal(flights.length, beforeHash)

      await link('Stop propagation').click()
      await page.waitForURL('**/two/new')
      await button('Layout count 2').waitFor()

      assert.equal(await page.locator('#store').textContent(), 'Same store')
      assert.deepEqual(documents, [origin + '/one/shared'])
      assert.deepEqual(errors, [])
    })
  },
)

test(
  'redirects commit the final same-origin URL and follow external document redirects',
  { timeout: 60_000 },
  async () => {
    await withNavigationFixture(async (page, origin, hold) => {
      for (const id of ['shared', 'new']) hold(id, 'update').succeed()

      await page.route('**/redirect', (request) =>
        request.fulfill({ status: 302, headers: { Location: '/two/new?redirected' } }),
      )

      const external = 'https://external.example/final'
      await page.route('**/external-redirect', (request) =>
        request.fulfill({ status: 302, headers: { Location: external } }),
      )
      await page.route(external, (request) =>
        request.fulfill({ contentType: 'text/html', body: '<h1>External document</h1>' }),
      )

      await page.goto(origin + '/one/shared')
      await page.getByRole('button', { name: 'Layout count 0' }).click()

      await page.getByRole('link', { name: 'Redirect', exact: true }).click()
      await page.locator('#loaded').filter({ hasText: '/two/new' }).waitFor()

      assert.equal(page.url(), origin + '/two/new?redirected')
      assert.equal(await page.locator('#route').textContent(), '/two/new | /two/:id')
      await page.getByRole('button', { name: 'Layout count 1' }).waitFor()

      await page.getByRole('link', { name: 'External redirect', exact: true }).click()
      await page.getByRole('heading', { name: 'External document' }).waitFor()
      assert.equal(page.url(), external)
    })
  },
)

test(
  'a redirected or denied refresh reloads the page, and a failed refresh keeps it',
  { timeout: 60_000 },
  async () => {
    await withNavigationFixture(async (page, origin, hold) => {
      hold('shared', 'update').succeed()

      const current = origin + '/one/shared'
      const documents: string[] = []
      page.on('request', (request) => {
        if (request.isNavigationRequest()) documents.push(request.url())
      })

      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const redirect = { status: 302, headers: { Location: '/two/shared' } }
      let refreshAnswer: { status: number; headers?: Record<string, string> } = redirect

      // Answer only the refresh requests. The reloaded document still comes from the server.
      await page.route(current, (intercept) =>
        intercept.request().headers()['x-waypoint-revalidate']
          ? intercept.fulfill(refreshAnswer)
          : intercept.continue(),
      )

      await page.goto(current)

      for (const answer of [redirect, { status: 401 }]) {
        refreshAnswer = answer
        await button('Layout count 0').click()

        const [reload] = await Promise.all([
          page.waitForRequest((request) => request.isNavigationRequest()),
          button('Refresh page').click(),
        ])

        assert.equal(reload.url(), current)
        await button('Layout count 0').waitFor()
      }

      refreshAnswer = { status: 503 }
      await button('Layout count 0').click()

      await Promise.all([
        page.waitForResponse((response) => response.request().headers()['x-waypoint-revalidate'] === '1'),
        button('Refresh page').click(),
      ])

      await page.locator('#navigation').filter({ hasText: 'Idle' }).waitFor()
      await button('Layout count 1').click()
      await button('Layout count 2').waitFor()

      assert.equal(page.url(), current)
      assert.deepEqual(documents, [current, current, current])
    })
  },
)

for (const historyMode of ['navigation', 'popstate'] as const) {
  test(
    `a superseded Back traversal cannot replace a newer destination (${historyMode})`,
    { timeout: 60_000 },
    async () => {
      await withNavigationFixture(async (page, origin, hold) => {
        if (historyMode === 'popstate') {
          await page.addInitScript("Object.defineProperty(window, 'navigation', { value: undefined })")
        }

        for (const id of ['shared', 'new', 'next']) hold(id, 'update').succeed()

        const documents: string[] = []
        page.on('request', (request) => {
          if (request.isNavigationRequest()) documents.push(request.url())
        })

        await page.goto(origin + '/one/shared')
        const counter = page.getByRole('button', { name: 'Layout count 0' })
        await counter.click()

        await page.getByRole('link', { name: 'New', exact: true }).click()
        await page.locator('#loaded').filter({ hasText: '/two/new' }).waitFor()

        const started = deferred<void>()
        const release = deferred<void>()

        await page.route(
          '**/one/shared',
          async (intercept) => {
            started.resolve()
            await release.promise
            await intercept.continue()
          },
          { times: 1 },
        )

        const abandoned = page.waitForEvent('requestfailed', (request) => request.url() === origin + '/one/shared')
        await page.evaluate('history.back()')

        try {
          await started.promise
          await page.locator('#navigation').filter({ hasText: 'traverse /one/shared' }).waitFor()

          await page.getByRole('button', { name: 'Push project' }).click()
          await page.locator('#loaded').filter({ hasText: '/one/next' }).waitFor()
        } finally {
          release.resolve()
        }

        await abandoned

        assert.equal(page.url(), origin + '/one/next')
        assert.equal(await page.locator('#route').textContent(), '/one/next | /one/:id')
        await page.getByRole('button', { name: 'Layout count 1' }).waitFor()
        assert.deepEqual(documents, [origin + '/one/shared'])
      })
    },
  )
}

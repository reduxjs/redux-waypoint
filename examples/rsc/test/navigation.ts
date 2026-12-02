import type { Page } from 'playwright-core'

import type { HoldRead } from './project-service.ts'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'

import { deferred } from '../../../packages/waypoint/test/helpers/async.ts'
import { withBuiltExample } from '../../../test/with-waypoint-server.ts'
import { withProjectService } from './project-service.ts'
import { withFixture } from './with-fixture.ts'

const basic = new URL('../../basic/', import.meta.url)
const rsc = new URL('../', import.meta.url)

test('project links keep a hydrated layout and its browser-owned sort order', { timeout: 60_000 }, async () => {
  await withBuiltExample(basic, async (origin) => {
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
        if (request.headers().accept === 'text/x-component') flights.push(request.url())
      })
      await page.goto(origin + '/projects/42?sort=name')
      const reversed = page.getByRole('button', { name: 'Reverse order', pressed: true })
      await page.getByRole('button', { name: 'Reverse order' }).click()
      await reversed.waitFor()
      await page.getByRole('link', { name: 'Coffee map' }).click()
      await page.getByRole('heading', { name: 'Coffee map' }).waitFor()
      assert.equal(await reversed.isVisible(), true)
      assert.equal(await page.getByRole('link', { name: 'Sort by name' }).getAttribute('href'), '/projects?sort=name')
      assert.equal(await page.locator('ul a').first().textContent(), 'Trail atlas')
      assert.equal(page.url(), origin + '/projects/caf%C3%A9')

      await page.getByRole('link', { name: 'Trail atlas' }).click()
      await page.getByRole('heading', { name: 'Trail atlas' }).waitFor()
      assert.equal(await reversed.isVisible(), true)
      assert.deepEqual(flights, [origin + '/projects/caf%C3%A9', origin + '/projects/42'])
      assert.deepEqual(documents, [origin + '/projects/42?sort=name'])

      await page.goBack()
      await page.getByRole('heading', { name: 'Coffee map' }).waitFor()
      assert.equal(page.url(), origin + '/projects/caf%C3%A9')
      assert.deepEqual(documents, [origin + '/projects/42?sort=name'])
      assert.equal(await reversed.isVisible(), true)
      await page.goForward()
      await page.getByRole('heading', { name: 'Trail atlas' }).waitFor()
      assert.equal(page.url(), origin + '/projects/42')
      assert.deepEqual(errors, [])

      const plain = await browser.newPage({ javaScriptEnabled: false })
      await plain.goto(origin + '/')
      await plain.getByRole('link', { name: 'Browse projects' }).click()
      await plain.getByRole('link', { name: 'Coffee map' }).click()
      assert.equal(await plain.getByRole('heading', { name: 'Coffee map' }).isVisible(), true)
    } finally {
      await browser.close()
    }
  })
})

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

async function withNavigationFixture(run: (page: Page, origin: string, hold: HoldRead) => Promise<void>) {
  const file = './navigation-route.tsx'
  const routes = defineRoutes([layout(file, [route('one/:id', file), route('two/:id', file)])])
  await withProjectService(async (service, hold) => {
    await withFixture(routes, { PROJECT_SERVICE_ORIGIN: service }, async (origin) => {
      const browser = await chromium.launch({ channel: 'chrome' })
      try {
        const page = await browser.newPage()
        page.setDefaultTimeout(10_000)
        await run(page, origin, hold)
      } finally {
        await browser.close()
      }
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
    const [missing] = await Promise.all([
      page.waitForResponse(
        (response) => response.request().isNavigationRequest() && response.url().endsWith('/missing'),
      ),
      link('Missing').click(),
    ])
    assert.equal(missing.status(), 404)
    await page.getByRole('heading', { name: 'Not Found' }).waitFor()
    await page.goBack()
    await link('External').click()
    await page.getByText('External destination').waitFor()
    assert.equal(flights.at(-1), origin + '/missing')
    assert.equal(flights.length, 1)
  })
})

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
      await withFixture(routes, { PROJECT_SERVICE_ORIGIN: service }, async (origin) => {
        const browser = await chromium.launch({ channel: 'chrome' })
        try {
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
        } finally {
          await browser.close()
        }
      })
    })
  },
)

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

    await withFixture(failureRoutes, { PROJECT_SERVICE_ORIGIN: service }, async (origin) => {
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
    ? 'a navigation shows an enclosing Error while its own selection is pending'
    : 'a ready navigation layout can omit a child that later fails'

  test(title, { timeout: 30_000 }, async () => {
    await withProjectService(async (service, hold) => {
      const parent = hold('selection', 'detail')
      hold('selection', 'update').succeed()
      const child = hold('child', 'detail')

      await withFixture(failureRoutes, { PROJECT_SERVICE_ORIGIN: service }, async (origin) => {
        const browser = await chromium.launch({ channel: 'chrome' })
        try {
          const page = await browser.newPage()
          page.setDefaultTimeout(8_000)
          const documents: string[] = []
          page.on('request', (request) => {
            if (request.isNavigationRequest()) documents.push(request.url())
          })
          await page.goto(origin)
          await page.locator('nav[data-hydrated="true"]').waitFor()

          if (!pending) {
            // Deliver the completed Flight response so the child's failure is known at first render.
            parent.succeed()
            await page.route('**/quiet/seed', async (request) => {
              const response = await request.fetch()
              await request.fulfill({ response })
            })
          }

          const statuses: number[] = []
          page.on('response', (response) => {
            if (response.request().headers().accept === 'text/x-component') statuses.push(response.status())
          })
          await page.getByRole('link', { name: pending ? 'Managed child' : 'Quiet layout' }).click()
          await Promise.all([parent.started.promise, child.started.promise])
          child.fail()

          const expected = pending ? 'Page error: Unable to load this route.' : 'Cached'
          await page.getByText(expected, { exact: true }).waitFor()
          assert.deepEqual(statuses, [200])
          assert.equal(page.url(), origin + (pending ? '/managed?wait' : '/quiet/seed'))
          assert.deepEqual(documents, [origin + '/'])
        } finally {
          parent.succeed()
          await browser.close()
        }
      })
    })
  })
}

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

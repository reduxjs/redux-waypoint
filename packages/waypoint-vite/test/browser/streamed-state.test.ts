import type { Page } from 'playwright-core'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
import { test } from 'node:test'

import { withProjectService } from '../../../../test/project-service.ts'
import { deferred } from '../../../waypoint/test/helpers/async.ts'
import { withBrowserFixture, withFixture } from './fixture.ts'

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

for (const delivery of ['document', 'navigation'] as const) {
  test(`a managed component can update the store after its first ${delivery} view`, { timeout: 30_000 }, async () => {
    await withProjectService(async (service, hold) => {
      const background = hold('42', 'update')
      const routes = defineRoutes([index('./navigation-menu.tsx'), route('badge', './component-page.tsx')])

      await withBrowserFixture(routes, { PROJECT_SERVICE_ORIGIN: service }, async (origin, browser) => {
        const page = await browser.newPage()
        page.setDefaultTimeout(8_000)

        if (delivery === 'document') {
          await page.goto(origin + '/badge', { waitUntil: 'commit' })
        } else {
          await page.goto(origin)
          await page.locator('nav[data-hydrated="true"]').waitFor()
          await page.getByRole('link', { name: 'Project badge' }).click()
        }

        await page.getByText('Badge revision 0').waitFor()
        await page.locator('main[data-hydrated="true"]').waitFor()
        await background.started.promise

        background.succeed()
        await page.getByText('Badge revision 1').waitFor()

        assert.equal(background.requests, 1)
      })
    })
  })
}

test(
  'navigation discovers the inputs a child selects when its suspended layout reveals it',
  { timeout: 30_000 },
  async () => {
    const release = deferred<void>()
    const upstream = createServer(async (_request, response) => {
      await release.promise
      response.end('continue')
    })

    const routes = defineRoutes([
      index('./navigation-menu.tsx'),
      route('late/:mode', './delayed-layout.tsx', [index('./selected-badge.tsx')]),
    ])

    try {
      upstream.listen(0, '127.0.0.1')
      await once(upstream, 'listening')
      const address = upstream.address()
      assert.ok(address && typeof address === 'object')

      await withBrowserFixture(
        routes,
        { LAYOUT_FIXTURE_ORIGIN: `http://127.0.0.1:${address.port}` },
        async (origin, browser) => {
          const page = await browser.newPage()
          page.setDefaultTimeout(8_000)

          await page.goto(origin)
          await page.locator('nav[data-hydrated="true"]').waitFor()
          await page.getByRole('link', { name: 'Delayed layout' }).click()
          await page.getByText('Waiting for the child').waitFor()

          // The route loader dispatches before resolving the promise that reveals this child.
          release.resolve()
          await page.getByText('Badge 1-1', { exact: true }).waitFor()

          assert.equal(await page.getByRole('alert').count(), 0)
        },
      )
    } finally {
      release.resolve()
      const closed = once(upstream, 'close')
      upstream.close()
      upstream.closeAllConnections()
      await closed
    }
  },
)

for (const link of ['Project badge', 'Badge with a selector']) {
  test(
    `navigation to ${link} discovers the live Redux input when a nested use() retries`,
    { timeout: 30_000 },
    async () => {
      const routes = defineRoutes([
        index('./navigation-menu.tsx'),
        route('badge', './retry-badge.tsx'),
        route('badge/selected', './selected-retry-badge.tsx'),
      ])

      await withProjectService(async (service, hold) => {
        const parent = hold('parent', 'detail')
        const fallback = hold('waiting', 'update')
        const stale = hold('0', 'update')
        const current = hold('1', 'update')

        await withBrowserFixture(routes, { PROJECT_SERVICE_ORIGIN: service }, async (origin, browser) => {
          const page = await browser.newPage()
          page.setDefaultTimeout(8_000)

          await page.goto(origin)
          await page.locator('nav[data-hydrated="true"]').waitFor()
          await page.getByRole('link', { name: link, exact: true }).click()

          // The fallback's loader starts only once discovery has rendered the enclosing Provider and suspended.
          await page.getByText('Badge waiting', { exact: true }).waitFor()
          await fallback.started.promise
          parent.succeed()

          await Promise.race([stale.started.promise, current.started.promise])
          assert.equal(stale.requests, 0, 'Discovery requested the badge from before the dispatch')
          assert.equal(current.requests, 1)

          await page.getByText('Badge 1', { exact: true }).waitFor()
          assert.equal(await page.getByRole('alert').count(), 0)
        })
      })
    },
  )
}

test('document SSR keeps the presentation snapshot when the same descendant retries', { timeout: 30_000 }, async () => {
  await withProjectService(async (service, hold) => {
    const parent = hold('parent', 'detail')
    const fallback = hold('waiting', 'update')
    const presented = hold('0', 'update')
    const latest = hold('1', 'update')
    const routes = defineRoutes([index('./retry-badge.tsx')])

    await withFixture(routes, { PROJECT_SERVICE_ORIGIN: service }, async (origin) => {
      const request = new AbortController()

      try {
        const response = await fetch(origin, { signal: request.signal })
        await fallback.started.promise
        parent.succeed()

        await Promise.race([presented.started.promise, latest.started.promise])
        assert.equal(latest.requests, 0)
        assert.equal(presented.requests, 1)

        presented.succeed()
        fallback.succeed()
        assert.match(await response.text(), /<strong>Badge 0<\/strong>/)
      } finally {
        request.abort()
      }
    })
  })
})

test('refresh commits the store that discovery used for managed component inputs', { timeout: 30_000 }, async () => {
  const routes = defineRoutes([layout('./navigation-menu.tsx', [index('./refresh-badge.tsx')])])

  await withProjectService(async (service, hold) => {
    hold('badge', 'detail').result.resolve({ status: 200, text: 'first' })
    hold('first', 'update').succeed()

    await withBrowserFixture(routes, { PROJECT_SERVICE_ORIGIN: service }, async (origin, browser) => {
      const page = await browser.newPage()
      page.setDefaultTimeout(8_000)
      const commits: string[] = []
      page.on('console', (message) => {
        if (message.text().startsWith('Badge commit ')) commits.push(message.text())
      })

      await page.goto(origin)
      await page.getByText('Badge first', { exact: true }).waitFor()
      await page.locator('nav[data-hydrated="true"]').waitFor()

      // The layout can send its Flight shell before the child dispatches. Its component loader also
      // returns an unused Promise, held open past commit to distinguish readiness from end of stream.
      for (const name of ['cached', 'second']) {
        const detail = hold('badge', 'detail')
        const unused = hold(name, 'update')
        const shell = page.waitForResponse((response) => response.request().headers()['x-waypoint-revalidate'] === '1')
        await page.getByRole('button', { name: 'Refresh badge' }).click()
        await shell
        detail.result.resolve({ status: 200, text: name })

        await page.getByText('Badge ' + name, { exact: true }).waitFor()
        await unused.started.promise
        unused.succeed()
      }

      assert.deepEqual(commits, [
        'Badge commit first first',
        'Badge commit cached cached',
        'Badge commit second second',
      ])
    })
  })
})

const backlogRoutes = defineRoutes([
  index('./navigation-menu.tsx'),
  layout('./navigation-menu.tsx', [route('backlog', './update-backlog.tsx')]),
])

/**
 * Deliver the views of a navigation to `path` without the revision frames that the server sent ahead of them. The test
 * releases the frames by calling `sendHeldFrames()` in the page. `failHeldFrames()` breaks the response instead, and
 * `endWithoutHeldFrames()` closes the update stream without them.
 */
function holdRevisionFrames(page: Page, path: string) {
  return page.addInitScript((heldPath: string) => {
    const request = globalThis.fetch

    globalThis.fetch = async (input, init) => {
      const response = await request(input, init)
      if (new URL(String(input)).pathname !== heldPath) return response

      // Split the Flight response before the update stream closes, then take its frames out of the first part.
      const flight = await response.text()
      const updates = /"updates":"\$(\w+)"/.exec(flight)?.[1]
      const frame = new RegExp(`^${updates}:\\{"slices":\\{"revision".*\\n`, 'gm')
      const end = flight.lastIndexOf(`${updates}:C\n`)
      const views = flight.slice(0, end).replace(frame, '')
      const frames = flight.slice(0, end).match(frame)?.join('') ?? ''

      const encoder = new TextEncoder()
      let controller!: ReadableStreamDefaultController<Uint8Array>
      const body = new ReadableStream<Uint8Array>({
        start(bodyController) {
          controller = bodyController
        },
      })

      controller.enqueue(encoder.encode(views))

      Object.assign(globalThis, {
        sendHeldFrames() {
          controller.enqueue(encoder.encode(frames + flight.slice(end)))
          controller.close()
        },
        failHeldFrames() {
          controller.error(new Error('The update stream failed'))
        },
        endWithoutHeldFrames() {
          controller.enqueue(encoder.encode(flight.slice(end)))
          controller.close()
        },
      })

      return new Response(body, { status: response.status, headers: response.headers })
    }
  }, path)
}

test(
  'a view presented after a backlog of loader dispatches reads all of them on its first render',
  { timeout: 30_000 },
  async () => {
    await withProjectService(async (service, hold) => {
      const backlog = hold('backlog', 'update')

      await withBrowserFixture(backlogRoutes, { PROJECT_SERVICE_ORIGIN: service }, async (origin, browser) => {
        const page = await browser.newPage()
        page.setDefaultTimeout(8_000)

        await page.goto(origin)
        await page.locator('nav[data-hydrated="true"]').waitFor()
        await page.getByRole('link', { name: 'Update backlog' }).click()

        // Commit first, so the loader's dispatches stream as update frames.
        await page.getByText('Waiting for the backlog').waitFor()
        await backlog.started.promise

        backlog.succeed()
        await page.getByText('Selected 21, first reading 21', { exact: true }).waitFor()
      })
    })
  },
)

test('a view that arrives before the update frames sent ahead of it waits for them', { timeout: 30_000 }, async () => {
  await withProjectService(async (service, hold) => {
    hold('backlog', 'update').succeed()

    await withBrowserFixture(backlogRoutes, { PROJECT_SERVICE_ORIGIN: service }, async (origin, browser) => {
      const page = await browser.newPage()
      page.setDefaultTimeout(8_000)
      await holdRevisionFrames(page, '/backlog')

      await page.goto(origin)
      await page.locator('nav[data-hydrated="true"]').waitFor()
      await page.getByRole('link', { name: 'Update backlog' }).click()

      // The layout has no frames to wait for, so it renders from the commit. The backlog view arrived with it, but
      // waits for the held frames.
      await page.waitForURL(origin + '/backlog')
      await page.getByText('Waiting for the backlog').waitFor()
      assert.equal(await page.getByText(/^Selected/).count(), 0)

      await page.evaluate('sendHeldFrames()')
      await page.getByText('Selected 21, first reading 21', { exact: true }).waitFor()
    })
  })
})

for (const [ending, stop, failure] of [
  ['fails', 'failHeldFrames()', 'The update stream failed'],
  ['ends early', 'endWithoutHeldFrames()', 'The update stream ended before the frames a view needs.'],
] as const) {
  test(
    `a navigation whose update stream ${ending} reloads its page before a waiting view renders`,
    { timeout: 30_000 },
    async () => {
      await withProjectService(async (service, hold) => {
        hold('backlog', 'update').succeed()

        await withBrowserFixture(backlogRoutes, { PROJECT_SERVICE_ORIGIN: service }, async (origin, browser) => {
          const page = await browser.newPage()
          page.setDefaultTimeout(8_000)
          const errors: string[] = []
          const commits: string[] = []
          page.on('pageerror', (error) => errors.push(error.message))
          page.on('console', (message) => {
            if (message.text().startsWith('Backlog commit')) commits.push(message.text())
          })
          await holdRevisionFrames(page, '/backlog')

          await page.goto(origin)
          await page.locator('nav[data-hydrated="true"]').waitFor()
          await page.getByRole('link', { name: 'Update backlog' }).click()
          await page.waitForURL(origin + '/backlog')
          await page.getByText('Waiting for the backlog').waitFor()

          const reload = page.waitForRequest((request) => request.isNavigationRequest())
          const committed = page.waitForEvent('console', (message) => message.text().startsWith('Backlog commit'))
          await page.evaluate(stop)
          assert.equal((await reload).url(), origin + '/backlog')

          // The view never rendered without its frames. The reloaded document has all of them, and its server HTML
          // shows them before hydration commits the view.
          await committed
          await page.getByText('Selected 21, first reading 21', { exact: true }).waitFor()
          assert.deepEqual(commits, ['Backlog commit 21 21'])
          assert.deepEqual(errors, [failure])
        })
      })
    },
  )
}

import type { Request } from 'playwright-core'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withExpectedServerErrors } from '../../../../test/fixture-server-errors.ts'
import { withProjectService } from '../../../../test/project-service.ts'
import { withBrowserFixture } from './fixture.ts'

const routes = defineRoutes([
  layout('./visibility/layout.tsx', [
    index('./visibility/home.tsx'),
    route('shell', './visibility/shell.tsx'),
    route('managed', './visibility/managed.tsx'),
    route('selected', './visibility/selected.tsx'),
    route('streamed', './visibility/streamed.tsx', [route('child', './visibility/streamed-child.tsx')]),
    route('nested', './visibility/nested.tsx', [route('child', './visibility/nested-child.tsx')]),
    route('omitting', './visibility/omitting.tsx', [
      route('child', './visibility/omitted-child.tsx'),
      route('awaited', './visibility/omitted-awaited-child.tsx'),
    ]),
    route('abandoned', './visibility/abandoned.tsx'),
    route('superseded', './visibility/superseded.tsx'),
    route('deferred', './visibility/deferred.tsx'),
    route('failing', './visibility/failing.tsx'),
    route('revised', './visibility/revised.tsx'),
  ]),
])

/**
 * Record each element React hides behind a Suspense fallback, which it does with an inline `display: none`, and the ID
 * of each element the page ever shows. These tests compile without DOM types, so the script is a string.
 */
const recordPage = `
  window.hidden = []
  window.attached = []
  new MutationObserver((records) => {
    for (const { type, target, addedNodes } of records) {
      if (type === 'attributes' && target.style.display === 'none') window.hidden.push(target.id || target.localName)

      for (const node of addedNodes) {
        if (node.nodeType !== Node.ELEMENT_NODE) continue
        for (const element of [node, ...node.querySelectorAll('[id]')]) {
          if (element.id) window.attached.push(element.id)
        }
      }
    }
  }).observe(document, { attributes: true, attributeFilter: ['style'], childList: true, subtree: true })
`

/**
 * Hold each client module that the page loads for the first time after `holdModules()`, until `releaseModules()`, as a
 * slow network would. Flight loads modules through the loader that plugin-rsc installs, so wrap it once installed.
 * Count the loads still in progress too.
 */
const holdableModules = `
  let gate
  window.heldModules = 0
  window.loadingModules = 0
  window.holdModules = () => {
    let release
    gate = new Promise((resolve) => (release = resolve))
    window.releaseModules = () => {
      gate = undefined
      release()
    }
  }

  let load
  Object.defineProperty(globalThis, '__vite_rsc_client_require__', {
    configurable: true,
    get: () => load,
    set(installed) {
      // Waypoint wraps the held loader in turn.
      if (load) {
        load = installed
        return
      }

      // A response can tag the ids it sends, so look for a module's first load by its id without the tag.
      const seen = new Set()
      const modules = new Map()
      load = (id) => {
        if (!modules.has(id)) {
          const module = installed(id)
          const name = id.split('$$cache=')[0]
          const held = gate && !seen.has(name) && typeof module?.then === 'function'
          seen.add(name)

          if (held) window.heldModules++
          const loading = held ? Promise.all([module, gate]).then(([loaded]) => loaded) : module
          if (typeof loading?.then === 'function') {
            window.loadingModules++
            const settle = () => window.loadingModules--
            loading.then(settle, settle)
          }

          modules.set(id, loading)
        }

        return modules.get(id)
      }
    },
  })
`

/**
 * Hold decoded frames with the specified field until the test releases them. Count the streams that finish reading
 * meanwhile, so the test can tell when the rest of the response has arrived.
 */
const holdableFrames = `
  let gate
  let field
  window.holdFrames = (name) => {
    field = name
    let release
    gate = new Promise((resolve) => (release = resolve))
    window.heldFrames = 0
    window.finishedReads = 0
    window.releaseFrames = () => {
      gate = undefined
      release()
    }
  }

  const read = ReadableStreamDefaultReader.prototype.read
  ReadableStreamDefaultReader.prototype.read = function () {
    const reading = read.call(this)
    const held = gate
    if (!held) return reading

    return reading.then(async (result) => {
      if (result.done) {
        window.finishedReads++
      } else if (typeof result.value === 'object' && result.value !== null && field in result.value) {
        window.heldFrames++
        await held
      }

      return result
    })
  }
`

function isFlight(request: Request) {
  return request.headers().accept === 'text/x-component'
}

test('a navigation keeps a page on screen until its destination can show', { timeout: 120_000 }, async (t) => {
  await withProjectService(async (service, hold) => {
    const environment = withExpectedServerErrors({ PROJECT_SERVICE_ORIGIN: service }, [
      ['Module "./visibility/failing.tsx" failed.', 'Private upstream failure'],
      ['Component "components/ProjectDetail.tsx" failed.', 'Project detail unavailable'],
    ])

    await withBrowserFixture(routes, environment, async (origin, browser) => {
      const page = await browser.newPage()
      page.setDefaultTimeout(10_000)
      await page.addInitScript(recordPage)
      await page.addInitScript(holdableModules)
      await page.addInitScript(holdableFrames)

      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))

      const link = (name: string) => page.getByRole('link', { name, exact: true })
      const button = (name: string) => page.getByRole('button', { name, exact: true })
      const heading = (name: string) => page.getByRole('heading', { name, exact: true })
      const navigation = page.getByLabel('Navigation')

      await page.goto(origin)
      await page.locator('main[data-hydrated="true"]').waitFor()
      await button('Layout count 0').click()

      // Each destination keeps the layout, so its count stays where the user left it.
      const layoutCount = button('Layout count 1')
      await layoutCount.waitFor()

      await t.test('the current page stays while the server waits for the destination’s loader', async () => {
        const read = hold('shell', 'detail')
        let reading = true
        const respondedWhileReading = page
          .waitForResponse((response) => isFlight(response.request()))
          .then(() => reading)

        await link('Shell').click()
        await read.started.promise

        assert.equal(page.url(), `${origin}/`)
        assert.equal(await heading('Home').isVisible(), true)
        assert.equal(await navigation.textContent(), 'loading')
        assert.deepEqual(await page.evaluate<string[]>('window.hidden'), [])

        reading = false
        read.succeed()
        await heading('Server detail for shell').waitFor()
        assert.equal(await respondedWhileReading, false)
        assert.equal(page.url(), `${origin}/shell`)
        assert.equal(await layoutCount.isVisible(), true)
      })

      await t.test('a selection reads data that arrived with its destination in the first render', async () => {
        const read = hold('selected', 'detail')
        await link('Selected').click()
        await read.started.promise
        assert.equal(await heading('Server detail for shell').isVisible(), true)

        read.succeed()
        await heading('Server detail for selected').waitFor()
        assert.equal(await layoutCount.isVisible(), true)

        await link('Shell').click()
        await heading('Server detail for shell').waitFor()
      })

      await t.test('a first visit waits for its code, then shows its layout and Pending, then the rest', async () => {
        await page.evaluate('holdModules()')
        const read = hold('streamed', 'detail')
        await link('Streamed').click()
        await Promise.all([page.waitForFunction('window.heldModules > 0'), read.started.promise])

        assert.equal(page.url(), `${origin}/shell`)
        assert.equal(await heading('Server detail for shell').isVisible(), true)
        assert.equal(await navigation.textContent(), 'loading')

        await page.evaluate('releaseModules()')
        await page.getByText('Child pending').waitFor()
        assert.equal(page.url(), `${origin}/streamed/child`)
        assert.equal(await heading('Streamed layout').isVisible(), true)
        assert.equal(await layoutCount.isVisible(), true)

        read.succeed()
        await page.getByText('Server detail for streamed').waitFor()
        assert.equal(await heading('Streamed layout').isVisible(), true)
      })

      await t.test('a layout that omits its child does not wait for the child’s deferred data', async () => {
        const read = hold('omitted', 'detail')

        try {
          await link('Omitting').click()
          await heading('Child omitted').waitFor()
          assert.equal(page.url(), `${origin}/omitting/child`)
          assert.equal(await layoutCount.isVisible(), true)
        } finally {
          read.succeed()
        }
      })

      await t.test('a layout that omits its child still waits for the child’s loader to return', async () => {
        await link('Home').click()
        await heading('Home').waitFor()

        const read = hold('omitted-awaited', 'detail')
        let reading = true
        const respondedWhileReading = page
          .waitForResponse((response) => isFlight(response.request()))
          .then(() => reading)

        await link('Omitting awaited').click()
        await read.started.promise

        assert.equal(page.url(), `${origin}/`)
        assert.equal(await heading('Home').isVisible(), true)
        assert.equal(await navigation.textContent(), 'loading')

        reading = false
        read.succeed()
        await heading('Child omitted').waitFor()
        assert.equal(await respondedWhileReading, false)
        assert.equal(page.url(), `${origin}/omitting/awaited`)
        assert.equal(await layoutCount.isVisible(), true)
      })

      await t.test('a newer navigation replaces one whose code is still loading', async () => {
        await page.evaluate('holdModules()')
        const held = await page.evaluate<number>('window.heldModules')
        await link('Abandoned').click()
        await page.waitForFunction(`window.heldModules > ${held}`)

        await link('Home').click()
        await heading('Home').waitFor()
        assert.equal(page.url(), `${origin}/`)
        assert.equal(await layoutCount.isVisible(), true)

        // The abandoned page's code finishes loading, but that page never shows.
        await page.evaluate('releaseModules()')
        await link('Shell').click()
        await heading('Server detail for shell').waitFor()
        assert.equal((await page.evaluate<string[]>('window.attached')).includes('abandoned'), false)

        await link('Abandoned').click()
        await heading('Abandoned').waitFor()
      })

      await t.test('a newer navigation replaces one whose loader is still reading', async () => {
        const superseded = hold('superseded', 'detail')
        await link('Superseded').click()
        await superseded.started.promise

        // The server stops reading for the replaced navigation. The current page stays until the newer one can show.
        const read = hold('shell', 'detail')
        await link('Shell').click()
        await Promise.all([superseded.closed.promise, read.started.promise])
        assert.equal(page.url(), `${origin}/abandoned`)
        assert.equal(await heading('Abandoned').isVisible(), true)
        assert.equal(await navigation.textContent(), 'loading')

        read.succeed()
        await heading('Server detail for shell').waitFor()
        assert.equal(page.url(), `${origin}/shell`)
        assert.equal(await layoutCount.isVisible(), true)
        assert.equal((await page.evaluate<string[]>('window.attached')).includes('superseded'), false)
        assert.deepEqual(await page.evaluate<string[]>('window.hidden'), [])
      })

      await t.test('nested loaders read together, and their destination shows once the last one returns', async () => {
        const layoutRead = hold('nested', 'detail')
        const childRead = hold('nested-child', 'detail')
        let reading = true
        const respondedWhileReading = page
          .waitForResponse((response) => isFlight(response.request()))
          .then(() => reading)

        await link('Nested').click()
        await Promise.all([layoutRead.started.promise, childRead.started.promise])

        // The layout's loader has its reply, but the destination still waits for its child's.
        layoutRead.succeed()
        await layoutRead.closed.promise
        assert.equal(page.url(), `${origin}/shell`)
        assert.equal(await heading('Server detail for shell').isVisible(), true)
        assert.equal(await navigation.textContent(), 'loading')

        reading = false
        childRead.succeed()
        await page.getByText('Server detail for nested-child').waitFor()
        assert.equal(await respondedWhileReading, false)
        assert.equal(await heading('Server detail for nested').isVisible(), true)
        assert.equal(page.url(), `${origin}/nested/child`)

        // Neither route showed its Pending view for its own loader.
        const attached = await page.evaluate<string[]>('window.attached')
        assert.equal(attached.includes('nested-pending'), false)
        assert.equal(attached.includes('nested-child-pending'), false)
      })

      await t.test('a refresh keeps the page on screen while its deferred detail still loads', async () => {
        const read = hold('deferred', 'detail')
        await link('Deferred').click()
        await page.getByText('Detail pending').waitFor()
        await read.next()

        await button('Refresh').click()
        await read.next()

        // The server reads the detail again for the refresh. Until it arrives, the page keeps its content and fallback.
        assert.equal(await navigation.textContent(), 'loading')
        assert.equal(await heading('Deferred page').isVisible(), true)
        assert.equal(await page.getByText('Detail pending').isVisible(), true)

        read.succeed()
        await page.getByText('Server detail for deferred').waitFor()
        await navigation.filter({ hasText: 'idle' }).waitFor()
        assert.equal(await heading('Deferred page').isVisible(), true)
        assert.equal(await layoutCount.isVisible(), true)
      })

      await t.test('Back and Forward keep the page on screen until the entry they return to is ready', async () => {
        await link('Shell').click()
        await heading('Server detail for shell').waitFor()
        await link('Home').click()
        await heading('Home').waitFor()

        const read = hold('shell', 'detail')
        await page.evaluate('history.back()')
        await read.started.promise
        assert.equal(await heading('Home').isVisible(), true)

        read.succeed()
        await heading('Server detail for shell').waitFor()
        assert.equal(page.url(), `${origin}/shell`)
        assert.equal(await layoutCount.isVisible(), true)

        await page.evaluate('history.forward()')
        await heading('Home').waitFor()
        assert.equal(page.url(), `${origin}/`)
        assert.equal(await layoutCount.isVisible(), true)
      })

      await t.test('a failed destination shows its ErrorBoundary in place and recovers on retry', async () => {
        const read = hold('failing', 'detail')
        await link('Failing').click()
        await page.getByText('Failing pending').waitFor()

        read.fail()
        await page.getByText('Failing error: Unable to load this route.').waitFor()
        assert.equal(page.url(), `${origin}/failing`)
        assert.equal(await layoutCount.isVisible(), true)

        const retried = hold('failing', 'detail')
        await button('Retry').click()
        await retried.started.promise
        assert.equal(await page.getByText('Failing error: Unable to load this route.').isVisible(), true)

        retried.succeed()
        await page.getByText('Server detail for failing').waitFor()
        assert.equal(await layoutCount.isVisible(), true)
      })

      await t.test(
        'a navigation does not wait for code that a component request loads for the current page',
        async () => {
          await link('Home').click()
          await heading('Home').waitFor()

          const read = hold('shell', 'detail')
          await link('Shell').click()
          await read.started.promise

          // While the navigation prepares, the current page asks for a component whose code it has never loaded.
          await page.evaluate('holdModules()')
          const held = await page.evaluate<number>('window.heldModules')
          await button('Remind me').click()
          await page.getByText('Reminder pending').waitFor()
          await page.waitForFunction(`window.heldModules > ${held}`)

          // The destination doesn't use that component, so it shows while the component's code is still loading.
          read.succeed()
          await heading('Server detail for shell').waitFor()
          assert.equal(await layoutCount.isVisible(), true)

          await page.evaluate('releaseModules()')
        },
      )

      await t.test(
        'a navigation waits for the update frames its shell needs, with the page still on screen',
        async () => {
          await link('Home').click()
          await heading('Home').waitFor()

          await page.evaluate("holdFrames('slices')")
          const read = hold('revised', 'detail')
          const response = page.waitForResponse((response) => isFlight(response.request()))
          await link('Revised').click()

          // The loader dispatches after the server responds, so the change streams as an update frame.
          await response
          read.succeed()

          // The destination's frame is still on its way. The rest of the response and the code it needs have arrived.
          await page.waitForFunction('window.heldFrames > 0 && window.finishedReads > 0 && window.loadingModules === 0')
          assert.equal(await page.evaluate<string>('location.pathname'), '/')
          assert.equal(await heading('Home').isVisible(), true)
          assert.equal(await navigation.textContent(), 'loading')
          assert.deepEqual(await page.evaluate<string[]>('window.hidden'), [])

          await page.evaluate('releaseFrames()')
          await heading('Revision 1').waitFor()
          assert.equal(page.url(), `${origin}/revised`)
          assert.equal(await layoutCount.isVisible(), true)
        },
      )

      await t.test(
        'the current page stays visible until the destination shell’s managed component frame arrives',
        async () => {
          await link('Home').click()
          await heading('Home').waitFor()

          hold('managed', 'detail').succeed()
          await page.evaluate("holdFrames('key')")
          await link('Managed').click()
          await page.waitForFunction('window.heldFrames > 0 && window.finishedReads > 0 && window.loadingModules === 0')
          assert.equal(await heading('Home').isVisible(), true)
          assert.equal(await navigation.textContent(), 'loading')
          assert.equal(page.url(), `${origin}/`)

          await page.evaluate('releaseFrames()')
          await page.getByText('Badge shell', { exact: true }).waitFor()
          assert.equal(page.url(), `${origin}/managed`)
          assert.equal(await layoutCount.isVisible(), true)
        },
      )

      await t.test('a newer visit can commit while a managed component frame is still in transit', async () => {
        await link('Home').click()
        await heading('Home').waitFor()
        await page.evaluate("holdFrames('key')")
        await link('Managed').click()
        await page.waitForFunction('window.heldFrames > 0')

        await link('Shell').click()
        await heading('Server detail for shell').waitFor()
        await page.evaluate('releaseFrames()')
        assert.equal(page.url(), `${origin}/shell`)
        assert.equal(await layoutCount.isVisible(), true)
      })

      await t.test('a managed component inside Pending can fail after the shell commits', async () => {
        await link('Home').click()
        await heading('Home').waitFor()

        const detail = hold('managed', 'detail')
        await link('Managed').click()
        await detail.started.promise
        await page.getByText('Loading managed detail').waitFor()
        assert.equal(await page.getByText('Badge shell', { exact: true }).isVisible(), true)
        assert.equal(await navigation.textContent(), 'idle')

        detail.fail()
        await page.getByText('Managed detail unavailable').waitFor()
        assert.equal(await layoutCount.isVisible(), true)
      })

      assert.deepEqual(await page.evaluate<string[]>('window.hidden'), [])
      assert.deepEqual(errors, [])
    })
  })
})

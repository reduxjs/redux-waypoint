import type { Page } from 'playwright-core'

import type { HoldRead } from '../../../test/project-service.ts'

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'

import { withProjectService } from '../../../test/project-service.ts'
import { withBuiltExample } from '../../../test/with-waypoint-server.ts'

const application = new URL('../', import.meta.url)

type Example = {
  hold: HoldRead
  /** Open a page in its own browser context, so pages share no browser cache or connections. */
  openPage(): Promise<Page>
}

/**
 * Run the built example against a project service the test controls. The test fails if a page reports an error or
 * cancels a request to the project service.
 */
async function withExample(run: (example: Example) => Promise<void>) {
  await withProjectService(async (service, hold) => {
    // Every project page also reads its update, which these tests don't control.
    for (const id of ['alpha', 'beta', 'gamma']) hold(id, 'update').succeed()

    await withBuiltExample(
      application,
      async (origin) => {
        const browser = await chromium.launch({ channel: 'chrome' })
        const errors: string[] = []

        async function openPage() {
          const context = await browser.newContext({ baseURL: origin })
          const page = await context.newPage()
          page.setDefaultTimeout(10_000)

          page.on('pageerror', (error) => errors.push(error.message))
          page.on('console', (message) => {
            // Chrome also logs the 503 responses that these tests send on purpose.
            if (message.type() === 'error' && !message.text().includes('status of 503')) errors.push(message.text())
          })
          page.on('requestfailed', (request) => {
            if (request.url().startsWith(service)) errors.push(`Canceled ${request.url()}`)
          })

          return page
        }

        try {
          await run({ hold, openPage })
          assert.deepEqual(errors, [])
        } finally {
          await browser.close()
        }
      },
      { PROJECT_SERVICE_ORIGIN: service },
    )
  })
}

function summary(id: string, openTasks: number) {
  return JSON.stringify({ id, openTasks })
}

/**
 * The visible element with this ID, once its text is exactly `text`. Streaming SSR keeps a hidden copy of content until
 * React reveals it.
 */
function showing(page: Page, id: string, text: string) {
  return page
    .locator(`#${id}`)
    .and(page.getByText(text, { exact: true }))
    .filter({ visible: true })
}

/** Wait until the route's selector, the OpenTasks component and the query hook all show `count` open tasks. */
async function waitForOpenTasks(page: Page, count: number) {
  await Promise.all([
    showing(page, 'open-tasks', `${count} open tasks`).waitFor(),
    showing(page, 'open-tasks-component', `Component: ${count} open tasks`).waitFor(),
    showing(page, 'summary-hook', `Query hook: ${count} open tasks`).waitFor(),
  ])
}

/** The project enables its button from an effect, so the page has hydrated once the button is enabled. */
function hydrated(page: Page) {
  return page.locator('#increment:enabled').waitFor()
}

/**
 * A request that never starts has no event to wait for. Give any hook that would request a summary long enough to
 * start before the test counts browser requests.
 */
function settle() {
  return delay(500)
}

/**
 * Record each text the summary hook shows from now on. The observer runs in the page, so it also sees a render that
 * the next render quickly replaces. These tests compile without DOM types, so the script is a string.
 */
async function recordHookTexts(page: Page) {
  await page.evaluate(`{
    const texts = (globalThis.summaryHookTexts = [])
    new MutationObserver(() => {
      const text = document.getElementById('summary-hook')?.textContent
      if (text && text !== texts.at(-1)) texts.push(text)
    }).observe(document.body, { childList: true, characterData: true, subtree: true })
  }`)

  return () => page.evaluate<string[]>('summaryHookTexts')
}

test('a document sends one summary that its selector, component and hook all reuse', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    const alpha = hold('alpha', 'summary')
    const pinned = hold('gamma', 'summary')
    pinned.succeed()

    const page = await openPage()
    await page.goto('/projects/alpha/summary', { waitUntil: 'commit' })

    // The summary route has no Error view, so the project's Error would show anything it throws. The document streams
    // the project's Pending until the summary is ready.
    await page.locator('#project-pending').waitFor()
    await alpha.started.promise
    alpha.succeed()

    await hydrated(page)
    await waitForOpenTasks(page, 3)
    await showing(page, 'pinned-summary', 'Gamma: 3 open tasks').waitFor()
    await settle()

    // The route loader and the OpenTasks loader share one request, and the hook uses the delivered result.
    assert.equal(alpha.requests, 1)
    assert.equal(alpha.browserRequests, 0)

    // Only the browser requests the pinned summary.
    assert.equal(pinned.requests, 1)
    assert.equal(pinned.browserRequests, 1)
  })
})

test(
  'navigation delivers each project’s summary and keeps the pinned summary cached',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ hold, openPage }) => {
      const alpha = hold('alpha', 'summary')
      const beta = hold('beta', 'summary')
      const pinned = hold('gamma', 'summary')
      alpha.result.resolve({ status: 200, text: summary('alpha', 2) })
      beta.result.resolve({ status: 200, text: summary('beta', 5) })
      pinned.succeed()

      const page = await openPage()
      await page.goto('/projects/alpha/summary')
      await hydrated(page)
      await waitForOpenTasks(page, 2)
      await showing(page, 'pinned-summary', 'Gamma: 3 open tasks').waitFor()

      await page.getByRole('link', { name: 'Beta summary' }).click()
      await page.getByRole('heading', { name: 'Project details for beta' }).waitFor()
      await waitForOpenTasks(page, 5)

      // Going back requests alpha's summary on the server again, and the new result replaces the cached one.
      const alphaAgain = hold('alpha', 'summary')
      alphaAgain.result.resolve({ status: 200, text: summary('alpha', 4) })

      await page.goBack()
      await page.getByRole('heading', { name: 'Project details for alpha' }).waitFor()
      await waitForOpenTasks(page, 4)
      await showing(page, 'pinned-summary', 'Gamma: 3 open tasks').waitFor()
      await settle()

      for (const read of [alpha, beta, alphaAgain]) {
        assert.equal(read.requests, 1)
        assert.equal(read.browserRequests, 0)
      }

      // The pinned hook kept its result, so it never requested it again.
      assert.equal(pinned.requests, 1)

      // The pinned hook still responds after navigation.
      const reloaded = hold('gamma', 'summary')
      await page.getByRole('button', { name: 'Reload pinned' }).click()
      const reload = await reloaded.next()
      reload.respond(200, summary('gamma', 9))

      await showing(page, 'pinned-summary', 'Gamma: 9 open tasks').waitFor()
    })
  },
)

test('Refresh page replaces the summary while the current one stays visible', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    const pinned = hold('gamma', 'summary')
    pinned.succeed()

    const page = await openPage()
    await page.goto('/projects/alpha/summary')
    await hydrated(page)
    await waitForOpenTasks(page, 3)
    await showing(page, 'pinned-summary', 'Gamma: 3 open tasks').waitFor()

    const refreshed = hold('alpha', 'summary')
    await page.getByRole('button', { name: 'Refresh page', exact: true }).click()
    const refresh = await refreshed.next()
    await page.getByRole('button', { name: 'Refreshing page…' }).waitFor()

    await waitForOpenTasks(page, 3)
    for (const pending of ['#project-pending', '#summary-pending', '#open-tasks-pending']) {
      assert.equal(await page.locator(pending).count(), 0, pending)
    }

    refresh.respond(200, summary('alpha', 7))
    await waitForOpenTasks(page, 7)
    await page.getByRole('button', { name: 'Refresh page', exact: true }).waitFor()
    await settle()

    assert.equal(refreshed.requests, 1)
    assert.equal(refreshed.browserRequests, 0)
    assert.equal(pinned.requests, 1)
    assert.equal(await showing(page, 'pinned-summary', 'Gamma: 3 open tasks').isVisible(), true)
  })
})

test(
  'a delivered summary wins over a running browser request but not over a later one',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ hold, openPage }) => {
      const page = await openPage()
      await page.goto('/projects/alpha/summary')
      await hydrated(page)
      await waitForOpenTasks(page, 3)

      const summaries = hold('alpha', 'summary')
      await page.getByRole('button', { name: 'Refresh summary' }).click()
      const browserRequest = await summaries.next()
      await showing(page, 'summary-hook', 'Query hook: 3 open tasks (refreshing)').waitFor()

      await page.getByRole('button', { name: 'Refresh page', exact: true }).click()
      const serverRequest = await summaries.next()

      assert.equal(browserRequest.browser, true)
      assert.equal(serverRequest.browser, false)

      // The delivered result shows at once. The hook still reports the browser request, which keeps running.
      serverRequest.respond(200, summary('alpha', 8))
      await showing(page, 'open-tasks', '8 open tasks').waitFor()
      await showing(page, 'open-tasks-component', 'Component: 8 open tasks').waitFor()
      await showing(page, 'summary-hook', 'Query hook: 8 open tasks (refreshing)').waitFor()

      // Refreshing again joins the running request instead of starting another one.
      await page.getByRole('button', { name: 'Refresh summary' }).click()

      // The browser request started before the delivery arrived, so its result is ignored when it completes.
      browserRequest.respond(200, summary('alpha', 5))
      await waitForOpenTasks(page, 8)

      assert.equal(summaries.browserRequests, 1)

      // A browser request that starts after the delivery replaces it.
      await page.getByRole('button', { name: 'Refresh summary' }).click()
      const laterRequest = await summaries.next()
      laterRequest.respond(200, summary('alpha', 9))
      await waitForOpenTasks(page, 9)

      assert.equal(laterRequest.browser, true)
      assert.equal(summaries.requests, 3)
    })
  },
)

test('a failed summary in a document stays unavailable while the hook retries it', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    const failing = hold('alpha', 'summary')

    const page = await openPage()
    const response = await page.goto('/projects/alpha/summary', { waitUntil: 'commit' })
    assert.ok(response)

    // RTK Query requests a failed result without a value again, so the OpenTasks loader makes a second request.
    const routeRequest = await failing.next()
    routeRequest.respond(503, 'Internal service failure')
    const componentRequest = await failing.next()
    componentRequest.respond(503, 'Internal service failure')

    const html = await response.text()
    assert.match(html, /<p id="summary-failed">Summary unavailable<\/p>/)
    assert.match(html, /<p role="alert" id="open-tasks-error">/)
    assert.doesNotMatch(html, /id="project-error"/)

    // A mounting hook retries the failure once. The route still shows the summary as unavailable meanwhile.
    const retry = await failing.next()
    await hydrated(page)

    assert.equal(retry.browser, true)
    await showing(page, 'summary-failed', 'Summary unavailable').waitFor()
    await showing(page, 'summary-hook', 'Query hook: no data').waitFor()

    retry.respond(200, summary('alpha', 4))
    await showing(page, 'open-tasks', '4 open tasks').waitFor()
    await showing(page, 'summary-hook', 'Query hook: 4 open tasks').waitFor()

    // OpenTasks unwrapped the failure, so it keeps its Error until it retries.
    assert.equal(await page.locator('#summary-failed').count(), 0)
    await page.locator('#open-tasks-error').filter({ visible: true }).waitFor()
    assert.equal(failing.browserRequests, 1)
  })
})

test('a failed summary leaves the value the browser cached in place', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    hold('alpha', 'summary').result.resolve({ status: 200, text: summary('alpha', 4) })

    const page = await openPage()
    await page.goto('/projects/alpha/summary')
    await hydrated(page)
    await waitForOpenTasks(page, 4)

    // The OpenTasks loader fails too, so the whole refresh fails and the page stays as it was.
    const refreshed = hold('alpha', 'summary')
    await page.getByRole('button', { name: 'Refresh page', exact: true }).click()
    const refreshRequest = await refreshed.next()
    await page.getByRole('button', { name: 'Refreshing page…' }).waitFor()
    refreshRequest.respond(503, 'Internal service failure')
    const componentRequest = await refreshed.next()
    componentRequest.respond(503, 'Internal service failure')

    await page.getByRole('button', { name: 'Refresh page', exact: true }).waitFor()
    await waitForOpenTasks(page, 4)
    assert.equal(await page.locator('#summary-failed').count(), 0)

    // Return after leaving. The navigation commits with the failure, which keeps the value the browser cached.
    await page.getByRole('link', { name: 'Beta summary' }).click()
    await page.getByRole('heading', { name: 'Project details for beta' }).waitFor()
    await waitForOpenTasks(page, 3)

    const failing = hold('alpha', 'summary')
    failing.fail()
    await page.getByRole('link', { name: 'Alpha summary' }).click()
    await page.getByRole('heading', { name: 'Project details for alpha' }).waitFor()

    await showing(page, 'open-tasks', '4 open tasks').waitFor()
    await showing(page, 'summary-hook', 'Query hook: 4 open tasks').waitFor()
    await page.locator('#open-tasks-error').waitFor()
    assert.equal(await page.locator('#summary-failed').count(), 0)
    await settle()

    // The hook has a value, so it doesn't retry the failure.
    assert.equal(failing.requests, 2)
    assert.equal(failing.browserRequests, 0)
  })
})

test('ending a response aborts the summary request its server store started', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    hold('gamma', 'detail').succeed()

    const page = await openPage()
    await page.goto('/projects/alpha/summary')
    await hydrated(page)

    const beta = hold('beta', 'summary')
    await page.getByRole('link', { name: 'Beta summary' }).click()
    const superseded = await beta.next()
    await page.locator('#summary-pending').waitFor()

    // Leaving cancels the beta response, so its request store resets and aborts the summary request.
    await page.getByRole('link', { name: 'Gamma', exact: true }).click()
    await page.getByText('Server detail for gamma', { exact: true }).waitFor()
    await superseded.closed

    assert.equal(beta.requests, 1)

    // Closing a page while its document waits for the summary does the same.
    const alpha = hold('alpha', 'summary')
    const closing = await openPage()
    await closing.goto('/projects/alpha/summary', { waitUntil: 'commit' })
    const abandoned = await alpha.next()
    await closing.locator('#project-pending').waitFor()

    // Let the pinned summary load first, so closing the page cancels only the document.
    await showing(closing, 'pinned-summary', 'Gamma: 3 open tasks').waitFor()

    await closing.close()
    await abandoned.closed

    assert.equal(alpha.requests, 1)
  })
})

test('leaving a page doesn’t abort a summary request that the pinned hook shares', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    const page = await openPage()
    await page.goto('/projects/gamma/summary')
    await hydrated(page)
    await waitForOpenTasks(page, 3)
    await showing(page, 'pinned-summary', 'Gamma: 3 open tasks').waitFor()

    const refetched = hold('gamma', 'summary')
    await page.getByRole('button', { name: 'Refresh summary' }).click()
    const shared = await refetched.next()
    await showing(page, 'pinned-summary', 'Gamma: 3 open tasks (refreshing)').waitFor()

    // The page's hook unmounts, and the pinned hook still uses the request.
    await page.getByRole('link', { name: 'Alpha summary' }).click()
    await page.getByRole('heading', { name: 'Project details for alpha' }).waitFor()
    await waitForOpenTasks(page, 3)

    shared.respond(200, summary('gamma', 11))
    await showing(page, 'pinned-summary', 'Gamma: 11 open tasks').waitFor()

    assert.equal(refetched.requests, 1)
  })
})

test('concurrent documents each request and show their own summary', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    const alpha = hold('alpha', 'summary')
    const pages = [await openPage(), await openPage()]
    await Promise.all(pages.map((page) => page.goto('/projects/alpha/summary', { waitUntil: 'commit' })))

    // Both requests run at the same time, and each request store keeps its own result.
    const first = await alpha.next()
    const second = await alpha.next()
    first.respond(200, summary('alpha', 1))
    second.respond(200, summary('alpha', 2))

    const shown = await Promise.all(
      pages.map(async (page) => {
        await hydrated(page)
        const count = Number.parseInt(await page.locator('#open-tasks').filter({ visible: true }).innerText())
        await waitForOpenTasks(page, count)

        return count
      }),
    )
    await settle()

    shown.sort((a, b) => a - b)
    assert.deepEqual(shown, [1, 2])
    assert.equal(alpha.requests, 2)
    assert.equal(alpha.browserRequests, 0)
  })
})

test('a summary view first renders with the result sent before it', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    const page = await openPage()
    await page.goto('/projects/alpha/summary')
    await hydrated(page)

    const beta = hold('beta', 'summary')
    await page.getByRole('link', { name: 'Beta summary' }).click()
    const request = await beta.next()

    // The navigation commits the project before its summary is ready.
    await page.getByRole('heading', { name: 'Project details for beta' }).waitFor()
    await page.locator('#summary-pending').waitFor()

    const hookTexts = await recordHookTexts(page)
    request.respond(200, summary('beta', 12))
    await waitForOpenTasks(page, 12)
    await settle()

    // A hook that rendered before the result arrived would show no data and request the summary from the browser.
    assert.deepEqual(await hookTexts(), ['Query hook: 12 open tasks'])
    assert.equal(beta.browserRequests, 0)
  })
})

test('Retry open tasks refreshes a failed summary while the hook retries it', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    const page = await openPage()
    await page.goto('/projects/alpha/summary')
    await hydrated(page)

    const beta = hold('beta', 'summary')
    await page.getByRole('link', { name: 'Beta summary' }).click()

    // The route and OpenTasks loaders each request the summary on the server, and the hook retries once.
    const routeRequest = await beta.next()
    routeRequest.respond(503, 'Internal service failure')
    const componentRequest = await beta.next()
    componentRequest.respond(503, 'Internal service failure')
    const hookRetry = await beta.next()
    assert.equal(hookRetry.browser, true)

    await showing(page, 'summary-failed', 'Summary unavailable').waitFor()
    await page.locator('#open-tasks-error').getByRole('button', { name: 'Retry open tasks' }).waitFor()
    assert.equal(await page.locator('#project-error').count(), 0)

    // Retrying refreshes the page. Both loaders run again on the server and share one request.
    const retried = hold('beta', 'summary')
    await page.getByRole('button', { name: 'Retry open tasks' }).click()
    const refresh = await retried.next()
    await page.getByRole('button', { name: 'Refreshing page…' }).waitFor()
    refresh.respond(200, summary('beta', 6))

    // The delivered summary shows at once, and the hook's retry keeps running.
    await showing(page, 'open-tasks', '6 open tasks').waitFor()
    await showing(page, 'open-tasks-component', 'Component: 6 open tasks').waitFor()
    await showing(page, 'summary-hook', 'Query hook: 6 open tasks (refreshing)').waitFor()

    // The retry started before the delivery arrived. Its failure is recorded next to the delivered summary, so the
    // page still shows the summary.
    hookRetry.respond(503, 'Internal service failure')
    await waitForOpenTasks(page, 6)
    await settle()

    assert.equal(await page.locator('#open-tasks-error').count(), 0)
    assert.equal(await page.locator('#summary-failed').count(), 0)
    assert.equal(retried.requests, 1)
    assert.equal(retried.browserRequests, 0)
  })
})

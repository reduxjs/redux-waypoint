import type { Page } from 'playwright-core'

import type { ExpectedServerError } from '../../../../test/fixture-server-errors.ts'

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { afterEarlierRequests, hydrated, openPage, showing, withBuiltWorkspace } from './workspace.ts'

/** Chrome logs the 503 responses that these tests send on purpose. */
const expectedErrors = [/status of 503/]

function summary(id: string, openTasks: number) {
  return JSON.stringify({ id, openTasks })
}

function members(id: string, ...names: string[]) {
  return JSON.stringify({ id, members: names })
}

/** Wait until the route's selector, the OpenTasks component and the query hook all show `count` open tasks. */
async function waitForOpenTasks(page: Page, count: number) {
  await Promise.all([
    showing(page, '#open-tasks', `${count} open tasks`).waitFor(),
    showing(page, '#open-tasks-component', `Component: ${count} open tasks`).waitFor(),
    showing(page, '#summary-hook', `Query hook: ${count} open tasks`).waitFor(),
  ])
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

test(
  'RTK Query entries that the server delivers serve every reader in the browser',
  { timeout: 120_000 },
  async (t) => {
    const expectedServerErrors: ExpectedServerError[] = [
      ['Component "components/OpenTasks.tsx" failed.', { status: 503 }],
    ]

    await withBuiltWorkspace(async (workspace) => {
      const { hold } = workspace

      await t.test(
        'a document’s summary serves the route’s selector, a managed component and a query hook',
        async () => {
          const alpha = hold('alpha', 'summary')
          hold('pinned', 'summary').succeed()

          const { page, errors, serviceRequests } = await openPage(workspace)
          await page.goto('/projects/alpha/summary', { waitUntil: 'commit' })
          await alpha.started.promise
          alpha.succeed()

          await hydrated(page)
          await waitForOpenTasks(page, 3)
          await afterEarlierRequests(page)

          // The route loader and the OpenTasks loader share one server request, and the hydrated hook uses its result.
          assert.equal(alpha.requests, 1)
          assert.equal(alpha.browserRequests, 0)

          // Only the browser requests the layout's pinned summary: once on mount, and once to reload it.
          assert.deepEqual(serviceRequests, ['/projects/pinned/summary', '/projects/pinned/summary'])
          assert.deepEqual(errors, [])
        },
      )

      await t.test('a query hook first renders after a navigation with the summary the navigation sent', async () => {
        const { page, errors } = await openPage(workspace)
        await page.goto('/projects/alpha/summary')
        await hydrated(page)
        await waitForOpenTasks(page, 3)

        const beta = hold('beta', 'summary')
        await page.getByRole('link', { name: 'Beta summary' }).click()
        const request = await beta.next()

        // The navigation commits the project before its summary is ready.
        await showing(page, '#summary-pending', 'Loading summary').waitFor()

        const hookTexts = await recordHookTexts(page)
        request.respond(200, summary('beta', 12))
        await waitForOpenTasks(page, 12)
        await afterEarlierRequests(page)

        // A hook that rendered before the result arrived would show no data and request the summary from the browser.
        assert.deepEqual(await hookTexts(), ['Query hook: 12 open tasks'])
        assert.equal(beta.browserRequests, 0)
        assert.deepEqual(errors, [])
      })

      await t.test('a failed summary stays unavailable to the selector until the hook’s retry succeeds', async () => {
        const failing = hold('alpha', 'summary')

        const { page, errors } = await openPage(workspace, { expectedErrors })
        const response = await page.goto('/projects/alpha/summary', { waitUntil: 'commit' })
        assert.ok(response)

        // RTK Query requests a failed entry without data again, so the OpenTasks loader makes a second request.
        const routeRequest = await failing.next()
        routeRequest.respond(503, 'Internal service failure')
        const componentRequest = await failing.next()
        componentRequest.respond(503, 'Internal service failure')

        const html = await response.text()
        assert.match(html, /<p id="summary-failed">Summary unavailable<\/p>/)
        assert.match(html, /<p role="alert" id="open-tasks-error">/)

        // A mounting hook retries the failure once. The route still shows the summary as unavailable meanwhile.
        const retry = await failing.next()
        await hydrated(page)

        assert.equal(retry.browser, true)
        await showing(page, '#summary-failed', 'Summary unavailable').waitFor()
        await showing(page, '#summary-hook', 'Query hook: no data').waitFor()

        // The selector reads the entry that the browser's retry filled in.
        retry.respond(200, summary('alpha', 4))
        await showing(page, '#open-tasks', '4 open tasks').waitFor()
        await showing(page, '#summary-hook', 'Query hook: 4 open tasks').waitFor()

        // OpenTasks unwrapped the failure, so it keeps its ErrorBoundary until it retries.
        assert.equal(await page.locator('#summary-failed').count(), 0)
        await page.locator('#open-tasks-error').filter({ visible: true }).waitFor()
        assert.equal(failing.requests - failing.browserRequests, 2)
        assert.equal(failing.browserRequests, 1)
        assert.deepEqual(errors, [])
      })

      await t.test('a managed ErrorBoundary retries the page with one shared summary request', async () => {
        hold('alpha', 'summary').succeed()

        const { page, errors } = await openPage(workspace, { expectedErrors })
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

        await showing(page, '#summary-failed', 'Summary unavailable').waitFor()
        const retryButton = page.locator('#open-tasks-error').getByRole('button', { name: 'Retry open tasks' })

        // Retrying refreshes the page. Both loaders run again on the server and share one request.
        const retried = hold('beta', 'summary')
        await retryButton.click()
        const refresh = await retried.next()
        await page.getByRole('button', { name: 'Refreshing page…' }).waitFor()
        refresh.respond(200, summary('beta', 6))

        // The delivered summary shows at once, and the hook's retry keeps running.
        await showing(page, '#open-tasks', '6 open tasks').waitFor()
        await showing(page, '#open-tasks-component', 'Component: 6 open tasks').waitFor()
        await showing(page, '#summary-hook', 'Query hook: 6 open tasks (refreshing)').waitFor()

        // The retry started before the delivery arrived, so its failure leaves the delivered summary in place.
        hookRetry.respond(503, 'Internal service failure')
        await waitForOpenTasks(page, 6)
        await afterEarlierRequests(page)

        assert.equal(await page.locator('#open-tasks-error').count(), 0)
        assert.equal(await page.locator('#summary-failed').count(), 0)
        assert.equal(retried.requests, 1)
        assert.equal(retried.browserRequests, 0)
        assert.deepEqual(errors, [])
      })
    }, expectedServerErrors)
  },
)

function compare(page: Page, projectId: string) {
  return page.getByRole('region', { name: 'Comparison' }).getByRole('button', { name: projectId, exact: true }).click()
}

function compared(page: Page, projectId: string) {
  return page.getByRole('list', { name: `Members of ${projectId}` })
}

/** The members the route shows for its own project. */
function routeMembers(page: Page, name: string) {
  return page.locator('#members').getByText(name).waitFor()
}

/** The header a refresh sends to name the comparison it shows, so the server renders it with the page. */
const betaComparison = JSON.stringify([['components/ProjectMembers.tsx', '{"projectId":"beta"}']])

test(
  'a member’s RTK Query requests carry their credential from the request context',
  { timeout: 120_000 },
  async (t) => {
    const expectedServerErrors: ExpectedServerError[] = [
      ['Component "components/ProjectMembers.tsx" failed.', 'Only members of gamma can see its members.'],
      ['Component "components/ProjectMembers.tsx" failed.', { status: 503 }],
    ]

    await withBuiltWorkspace(async (workspace) => {
      const { origin, hold } = workspace

      await t.test(
        'a route loader’s query renders after a navigation, and the browser never calls the service',
        async () => {
          const alpha = hold('alpha', 'members')
          const beta = hold('beta', 'members')
          alpha.succeed()
          beta.succeed()

          const { page, errors, documents, serviceRequests } = await openPage(workspace, { user: 'ada' })
          await page.goto('/projects/alpha/members')
          await hydrated(page)
          await routeMembers(page, 'Lead for alpha')

          await page.getByRole('link', { name: 'Beta members' }).click()
          await page.getByRole('heading', { name: 'Members of beta' }).waitFor()
          await routeMembers(page, 'Lead for beta')

          // The server read each project's members with Ada's credential. The browser never requested them.
          for (const read of [alpha, beta]) {
            assert.equal(read.requests, 1)
            assert.equal(read.browserRequests, 0)
            assert.equal((await read.next()).authorization, 'Bearer demo-token-ada')
          }

          assert.deepEqual(documents, [`GET ${origin}/projects/alpha/members`])
          assert.equal(serviceRequests.filter((path) => path.endsWith('/members')).length, 0)
          assert.deepEqual(errors, [])
        },
      )

      await t.test(
        'a component the browser shows loads on the server with the user’s credential and props',
        async () => {
          hold('alpha', 'members').succeed()
          const beta = hold('beta', 'members')
          const gamma = hold('gamma', 'members')

          const { page, errors, componentRequests, serviceRequests } = await openPage(workspace, { user: 'ada' })
          await page.goto('/projects/alpha/members')
          await hydrated(page)
          await routeMembers(page, 'Lead for alpha')

          await compare(page, 'beta')
          await page.getByText('Loading members of beta…').waitFor()

          // The browser asks the server for the component, whose store sends the credential from the request context.
          const read = await beta.next()
          assert.equal(read.browser, false)
          assert.equal(read.authorization, 'Bearer demo-token-ada')
          read.respond(200, members('beta', 'Lead for beta'))

          await compared(page, 'beta').getByText('Lead for beta').waitFor()
          await routeMembers(page, 'Lead for alpha')

          // The component's loader checks the props the browser chose. Ada isn't a member of gamma.
          await compare(page, 'gamma')
          await page.getByText('Members of gamma are unavailable.').waitFor()

          assert.deepEqual(componentRequests, ['{"projectId":"beta"}', '{"projectId":"gamma"}'])
          assert.equal(gamma.requests, 0)
          assert.equal(serviceRequests.filter((path) => path.endsWith('/members')).length, 0)
          assert.deepEqual(errors, [])
        },
      )

      await t.test(
        'a component that the document rendered hydrates with its entry, and loads anew once reshown',
        async () => {
          hold('alpha', 'members').succeed()
          const beta = hold('beta', 'members')
          beta.succeed()

          const { page, errors, componentRequests } = await openPage(workspace, { user: 'ada' })
          await page.goto('/projects/alpha/members?compare=beta')
          await hydrated(page)
          await compared(page, 'beta').getByText('Lead for beta').waitFor()

          // The entry that the component's loader dispatched on the server arrived with the page.
          assert.deepEqual(componentRequests, [])
          assert.equal(beta.requests, 1)

          // The document's result belongs to the comparison it rendered. Showing beta again after hiding it loads it anew.
          await compare(page, 'No project')
          assert.equal(await compared(page, 'beta').count(), 0)
          await compare(page, 'beta')
          await compared(page, 'beta').getByText('Lead for beta').waitFor()

          assert.deepEqual(componentRequests, ['{"projectId":"beta"}'])
          assert.equal(beta.requests, 2)
          assert.deepEqual(errors, [])
        },
      )

      await t.test('a failed component retries only itself, through its Pending view', async () => {
        const alpha = hold('alpha', 'members')
        alpha.succeed()
        const beta = hold('beta', 'members')

        const { page, errors, componentRequests } = await openPage(workspace, { user: 'ada', expectedErrors })
        await page.goto('/projects/alpha/members')
        await hydrated(page)

        await compare(page, 'beta')
        await page.getByText('Loading members of beta…').waitFor()
        ;(await beta.next()).respond(503, 'Internal service failure')
        await page.getByText('Members of beta are unavailable.').waitFor()

        await page.getByRole('button', { name: 'Retry members of beta' }).click()
        await page.getByText('Loading members of beta…').waitFor()
        ;(await beta.next()).respond(200, members('beta', 'Lead for beta'))
        await compared(page, 'beta').getByText('Lead for beta').waitFor()

        // The route's members loaded once, with the document.
        assert.deepEqual(componentRequests, ['{"projectId":"beta"}', '{"projectId":"beta"}'])
        assert.equal(alpha.requests, 1)
        assert.deepEqual(errors, [])
      })

      await t.test('a refresh retires a component request in flight, and its late entries never apply', async () => {
        hold('alpha', 'members').succeed()
        const beta = hold('beta', 'members')

        const { page, errors, componentRequests, refreshedComponents } = await openPage(workspace, { user: 'ada' })
        await page.goto('/projects/alpha/members')
        await hydrated(page)
        await compare(page, 'beta')
        await page.getByText('Loading members of beta…').waitFor()
        const browserRead = await beta.next()

        // The refresh names the comparison, so the server reads beta's members again with the page.
        await page.getByRole('button', { name: 'Refresh page' }).click()
        const refreshRead = await beta.next()
        browserRead.respond(200, members('beta', 'From the retired request'))
        refreshRead.respond(200, members('beta', 'Lead for beta'))

        await compared(page, 'beta').getByText('Lead for beta').waitFor()
        await page.getByRole('button', { name: 'Refresh page' }).waitFor()
        assert.equal(await page.getByText('From the retired request').count(), 0)

        assert.deepEqual(refreshedComponents, [betaComparison])
        assert.deepEqual(componentRequests, ['{"projectId":"beta"}'])
        assert.equal(beta.requests, 2)
        assert.deepEqual(errors, [])
      })

      await t.test(
        'after a refresh, a nested count follows the new entry and a relative link names the page',
        async () => {
          hold('alpha', 'members').succeed()
          const beta = hold('beta', 'members')
          const refreshedMembers = members('beta', 'Lead for beta', 'Reviewer for beta', 'New to beta')

          const { page, errors, componentRequests, refreshedComponents } = await openPage(workspace, { user: 'ada' })
          await page.goto('/projects/alpha/members')
          await hydrated(page)
          await compare(page, 'beta')
          ;(await beta.next()).respond(200, members('beta', 'Lead for beta', 'Reviewer for beta'))
          await page.getByText('beta has 2 members').waitFor()

          // The refresh renders the selector-only count inside the comparison too, and the count follows the new members.
          await page.getByRole('button', { name: 'Refresh page' }).click()
          ;(await beta.next()).respond(200, refreshedMembers)
          await compared(page, 'beta').getByText('New to beta').waitFor()
          await page.getByText('beta has 3 members').waitFor()
          await page.getByRole('button', { name: 'Refresh page' }).waitFor()

          assert.deepEqual(refreshedComponents, [betaComparison])
          assert.deepEqual(componentRequests, ['{"projectId":"beta"}'])

          // The comparison's link resolves from the members route that renders it.
          const link = page.getByRole('link', { name: 'Link to this comparison' })
          assert.equal(await link.getAttribute('href'), '/projects/alpha/members?compare=beta')

          // Following it renders the comparison with the page, so the browser asks for nothing more.
          await link.click()
          ;(await beta.next()).respond(200, refreshedMembers)
          await page.waitForURL(`${origin}/projects/alpha/members?compare=beta`)
          await compared(page, 'beta').getByText('New to beta').waitFor()
          await page.getByText('beta has 3 members').waitFor()

          assert.deepEqual(componentRequests, ['{"projectId":"beta"}'])
          assert.equal(beta.requests, 3)
          assert.deepEqual(errors, [])
        },
      )
    }, expectedServerErrors)
  },
)

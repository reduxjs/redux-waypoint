import type { Page, Request } from 'playwright-core'

import type { HoldRead } from '../../../test/project-service.ts'

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'

import { withProjectService } from '../../../test/project-service.ts'
import { withBuiltExample } from '../../../test/with-waypoint-server.ts'

const application = new URL('../', import.meta.url)

type Example = {
  origin: string
  hold: HoldRead
  /** Open a page signed in as Ada, who is a member of alpha and beta. */
  openPage(): Promise<Page>
}

/**
 * Run the built example against a project service the test controls. The test fails if a page reports an error that
 * the test didn't expect with `expectErrors`.
 */
async function withExample(run: (example: Example) => Promise<void>, expectErrors: RegExp[] = []) {
  await withProjectService(async (service, hold) => {
    for (const id of ['alpha', 'beta', 'gamma']) {
      hold(id, 'update').succeed()
      hold(id, 'detail').succeed()
    }

    await withBuiltExample(
      application,
      async (origin) => {
        const browser = await chromium.launch({ channel: 'chrome' })
        const errors: string[] = []

        async function openPage() {
          const context = await browser.newContext({ baseURL: origin })
          await context.addCookies([{ name: 'demo-user', value: 'ada', url: origin }])

          const page = await context.newPage()
          page.setDefaultTimeout(10_000)

          page.on('pageerror', (error) => errors.push(error.message))
          page.on('console', (message) => {
            if (message.type() === 'error') errors.push(message.text())
          })

          return page
        }

        try {
          await run({ origin, hold, openPage })
          assert.deepEqual(
            errors.filter((error) => !expectErrors.some((expected) => expected.test(error))),
            [],
          )
        } finally {
          await browser.close()
        }
      },
      { PROJECT_SERVICE_ORIGIN: service },
    )
  })
}

/** Record the component requests a page sends, by the props they name. */
function recordComponentRequests(page: Page) {
  const requests: string[] = []
  page.on('request', (request: Request) => {
    const props = request.headers()['x-waypoint-component-props']
    if (props) requests.push(decodeURIComponent(props))
  })

  return requests
}

/**
 * Wait until the browser stops reading the component request for these props. The runtime stops reading a response
 * once it has applied the last update, which Chrome reports as an aborted request even after a complete answer.
 */
function requestEnded(page: Page, props: string) {
  const matches = (request: Request) => request.headers()['x-waypoint-component-props'] === encodeURIComponent(props)

  return Promise.race([page.waitForEvent('requestfinished', matches), page.waitForEvent('requestfailed', matches)])
}

/** The project page enables its button from an effect, so the page has hydrated once the button is enabled. */
function hydrated(page: Page) {
  return page.locator('#increment:enabled').waitFor()
}

function compared(page: Page, projectId: string) {
  return page.getByRole('list', { name: `Members of ${projectId}` })
}

function compare(page: Page, projectId: string) {
  return page.getByRole('region', { name: 'Comparison' }).getByRole('button', { name: projectId, exact: true }).click()
}

test('a component first shown after hydration loads its members from the server', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    hold('alpha', 'members').succeed()
    const beta = hold('beta', 'members')

    const page = await openPage()
    const requests = recordComponentRequests(page)
    await page.goto('/projects/alpha/members')
    await hydrated(page)
    await page.locator('#members').getByText('Lead for alpha').waitFor()

    await compare(page, 'beta')
    await page.getByText('Loading members of beta…').waitFor()

    const read = await beta.next()
    assert.equal(read.browser, false)
    assert.equal(read.authorization, 'Bearer demo-token-ada')
    read.respond(200, JSON.stringify({ id: 'beta', members: ['Lead for beta'] }))

    await compared(page, 'beta').getByText('Lead for beta').waitFor()

    // The route's own members stay as they were, and the browser never asked the project service.
    await page.locator('#members').getByText('Lead for alpha').waitFor()
    assert.deepEqual(requests, ['{"projectId":"beta"}'])
    assert.equal(beta.browserRequests, 0)
  })
})

test(
  'a newer choice replaces one that is still loading, and an earlier result is reused',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ hold, openPage }) => {
      hold('alpha', 'members').succeed()
      const beta = hold('beta', 'members')

      const page = await openPage()
      const requests = recordComponentRequests(page)
      await page.goto('/projects/alpha/members')
      await hydrated(page)

      await compare(page, 'beta')
      const betaRead = await beta.next()

      // Alpha's members arrive while beta's are still loading.
      await compare(page, 'alpha')
      await compared(page, 'alpha').getByText('Lead for alpha').waitFor()

      // Beta's answer arrives late, and the page keeps showing alpha.
      const finished = requestEnded(page, '{"projectId":"beta"}')
      betaRead.respond(200, JSON.stringify({ id: 'beta', members: ['Lead for beta'] }))
      await finished
      assert.equal(await compared(page, 'beta').count(), 0)
      await compared(page, 'alpha').getByText('Lead for alpha').waitFor()

      // Each choice asked once. Choosing them again shows what they loaded without asking again.
      await compare(page, 'beta')
      await compared(page, 'beta').getByText('Lead for beta').waitFor()
      await compare(page, 'alpha')
      await compared(page, 'alpha').getByText('Lead for alpha').waitFor()

      assert.deepEqual(requests, ['{"projectId":"beta"}', '{"projectId":"alpha"}'])
      assert.equal(beta.requests, 1)
    })
  },
)

test('the page renders the comparison it names without loading it in the browser', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    hold('alpha', 'members').succeed()
    const beta = hold('beta', 'members')
    beta.succeed()

    const page = await openPage()
    const requests = recordComponentRequests(page)
    await page.goto('/projects/alpha/members?compare=beta')
    await hydrated(page)
    await compared(page, 'beta').getByText('Lead for beta').waitFor()

    assert.deepEqual(requests, [])
    assert.equal(beta.requests, 1)

    // The document's result belongs to the comparison it rendered. Showing beta again after hiding it loads it anew.
    await compare(page, 'No project')
    assert.equal(await compared(page, 'beta').count(), 0)
    await compare(page, 'beta')
    await compared(page, 'beta').getByText('Lead for beta').waitFor()

    assert.deepEqual(requests, ['{"projectId":"beta"}'])
    assert.equal(beta.requests, 2)
  })
})

test('a failed comparison retries only itself', { timeout: 60_000 }, async () => {
  await withExample(
    async ({ hold, openPage }) => {
      const alpha = hold('alpha', 'members')
      alpha.succeed()
      const beta = hold('beta', 'members')

      const page = await openPage()
      const requests = recordComponentRequests(page)
      await page.goto('/projects/alpha/members')
      await hydrated(page)

      await compare(page, 'beta')
      await page.getByText('Loading members of beta…').waitFor()
      ;(await beta.next()).respond(503, 'Internal service failure')
      await page.getByText('Members of beta are unavailable.').waitFor()

      await page.getByRole('button', { name: 'Retry members of beta' }).click()
      await page.getByText('Loading members of beta…').waitFor()
      ;(await beta.next()).respond(200, JSON.stringify({ id: 'beta', members: ['Lead for beta'] }))
      await compared(page, 'beta').getByText('Lead for beta').waitFor()

      // The route's members loaded once, with the document.
      assert.deepEqual(requests, ['{"projectId":"beta"}', '{"projectId":"beta"}'])
      assert.equal(alpha.requests, 1)
    },
    [/503/],
  )
})

test('navigating away while a comparison loads leaves the next page alone', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, hold, openPage }) => {
    hold('alpha', 'members').succeed()
    const beta = hold('beta', 'members')

    const page = await openPage()
    const failed: string[] = []
    page.on('requestfailed', (request) => {
      if (request.headers()['x-waypoint-component']) failed.push(request.failure()?.errorText ?? '')
    })

    await page.goto('/projects/alpha/members')
    await hydrated(page)

    await compare(page, 'beta')
    const betaRead = await beta.next()

    await page.getByRole('link', { name: 'Alpha', exact: true }).click()
    await page.waitForURL(`${origin}/projects/alpha`)
    await hydrated(page)

    // The navigation aborted the component request, so its late answer reaches nothing.
    assert.deepEqual(failed, ['net::ERR_ABORTED'])
    betaRead.respond(200, JSON.stringify({ id: 'beta', members: ['Lead for beta'] }))
    await betaRead.closed
    assert.equal(await page.getByRole('region', { name: 'Comparison' }).count(), 0)
  })
})

/** Record the components each refresh names, as the server reads them. */
function recordRefreshes(page: Page) {
  const named: string[] = []
  page.on('request', (request) => {
    const headers = request.headers()
    if (headers['x-waypoint-revalidate']) named.push(decodeURIComponent(headers['x-waypoint-refresh-components'] ?? ''))
  })

  return named
}

const betaMembers = JSON.stringify([['components/ProjectMembers.tsx', '{"projectId":"beta"}']])

test(
  'a refresh renders the comparison the page shows, which stays on screen until it commits',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ hold, openPage }) => {
      hold('alpha', 'members').succeed()
      const beta = hold('beta', 'members')

      const page = await openPage()
      const requests = recordComponentRequests(page)
      const refreshes = recordRefreshes(page)

      await page.goto('/projects/alpha/members')
      await hydrated(page)
      await compare(page, 'beta')
      ;(await beta.next()).respond(200, JSON.stringify({ id: 'beta', members: ['Lead for beta'] }))
      await compared(page, 'beta').getByText('Lead for beta').waitFor()

      // The refresh waits for the server to read beta's members again, and the page keeps showing the earlier ones.
      await page.getByRole('button', { name: 'Refresh page' }).click()
      const refreshRead = await beta.next()

      // Give an early commit time to happen, so the page would no longer show beta's members if it did.
      await page.waitForTimeout(1000)
      assert.equal(await page.getByRole('button', { name: 'Refreshing page…' }).count(), 1)
      assert.equal(await page.getByText('Loading members of beta…').count(), 0)
      assert.equal(await compared(page, 'beta').getByText('Lead for beta').count(), 1)

      refreshRead.respond(200, JSON.stringify({ id: 'beta', members: ['Lead for beta', 'New to beta'] }))
      await compared(page, 'beta').getByText('New to beta').waitFor()
      await page.getByRole('button', { name: 'Refresh page' }).waitFor()

      assert.deepEqual(refreshes, [betaMembers])
      assert.deepEqual(requests, ['{"projectId":"beta"}'])
      assert.equal(beta.requests, 2)
    })
  },
)

test(
  'a refresh while a comparison loads renders it with the page and asks for it no more',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ hold, openPage }) => {
      hold('alpha', 'members').succeed()
      const beta = hold('beta', 'members')

      const page = await openPage()
      const requests = recordComponentRequests(page)
      const refreshes = recordRefreshes(page)

      await page.goto('/projects/alpha/members')
      await hydrated(page)
      await compare(page, 'beta')
      await page.getByText('Loading members of beta…').waitFor()
      const browserRead = await beta.next()

      // The refresh replaces the delivery that asked for beta, and names the comparison so the server reads it again.
      await page.getByRole('button', { name: 'Refresh page' }).click()
      const refreshRead = await beta.next()
      browserRead.respond(200, JSON.stringify({ id: 'beta', members: ['From the abandoned request'] }))
      refreshRead.respond(200, JSON.stringify({ id: 'beta', members: ['Lead for beta'] }))

      await compared(page, 'beta').getByText('Lead for beta').waitFor()
      await page.getByRole('button', { name: 'Refresh page' }).waitFor()
      assert.equal(await page.getByText('From the abandoned request').count(), 0)

      assert.deepEqual(refreshes, [betaMembers])
      assert.deepEqual(requests, ['{"projectId":"beta"}'])
      assert.equal(beta.requests, 2)
    })
  },
)

test(
  'a refresh keeps a loaded comparison’s nested count working and its link relative to the page',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ origin, hold, openPage }) => {
      hold('alpha', 'members').succeed()
      const beta = hold('beta', 'members')
      const refreshedMembers = { id: 'beta', members: ['Lead for beta', 'Reviewer for beta', 'New to beta'] }

      const page = await openPage()
      const requests = recordComponentRequests(page)
      const refreshes = recordRefreshes(page)

      await page.goto('/projects/alpha/members')
      await hydrated(page)
      await compare(page, 'beta')
      ;(await beta.next()).respond(200, JSON.stringify({ id: 'beta', members: ['Lead for beta', 'Reviewer for beta'] }))
      await page.getByText('beta has 2 members').waitFor()

      // The refresh renders the count inside the comparison too, so it commits and the count follows the new members.
      await page.getByRole('button', { name: 'Refresh page' }).click()
      ;(await beta.next()).respond(200, JSON.stringify(refreshedMembers))
      await compared(page, 'beta').getByText('New to beta').waitFor()
      await page.getByText('beta has 3 members').waitFor()
      await page.getByRole('button', { name: 'Refresh page' }).waitFor()

      assert.deepEqual(refreshes, [betaMembers])
      assert.deepEqual(requests, ['{"projectId":"beta"}'])

      // The comparison's link resolves from the members route that renders it.
      const link = page.getByRole('link', { name: 'Link to this comparison' })
      assert.equal(await link.getAttribute('href'), '/projects/alpha/members?compare=beta')

      // Following it renders the comparison with the page, so the browser asks for nothing more.
      await link.click()
      ;(await beta.next()).respond(200, JSON.stringify(refreshedMembers))
      await page.waitForURL(`${origin}/projects/alpha/members?compare=beta`)
      await compared(page, 'beta').getByText('New to beta').waitFor()
      await page.getByText('beta has 3 members').waitFor()

      assert.deepEqual(requests, ['{"projectId":"beta"}'])
      assert.equal(beta.requests, 3)
    })
  },
)

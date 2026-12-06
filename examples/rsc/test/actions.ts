import type { Page, Route } from 'playwright-core'

import type { HoldRead } from '../../../test/project-service.ts'

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { chromium } from 'playwright-core'

import { deferred } from '../../../packages/waypoint/test/helpers/async.ts'
import { withProjectService } from '../../../test/project-service.ts'
import { withBuiltExample } from '../../../test/with-waypoint-server.ts'

const application = new URL('../', import.meta.url)

type PageOptions = { javaScriptEnabled?: boolean }

type Example = {
  origin: string
  /** Hold a project read again, in place of the answer every read starts with. */
  hold: HoldRead
  /** Open a page in its own browser context, signed in as `user` when one is given. */
  openPage(user?: string, options?: PageOptions): Promise<Page>
}

/**
 * Run the built example with every project read answered. The test fails if a page reports an error, other than
 * Chrome's log of an expected denial, an invalid input or a request the test cut off.
 *
 * Without JavaScript, a page shows only the content the server had ready for the first part of its HTML. Content that
 * streams in later needs a script to replace its fallback, and with the project service the whole project view
 * streams in. Most pages without JavaScript use the example's local sample data, which puts the forms in the first
 * part. The edit page asks for complete documents, and the page that answers an invalid submission is complete too,
 * so they need no script.
 */
async function withExample(run: (example: Example) => Promise<void>, { localData = false } = {}) {
  await withProjectService(async (service, hold) => {
    for (const id of ['alpha', 'beta', 'gamma']) {
      hold(id, 'update').succeed()
      hold(id, 'detail').succeed()
      hold(id, 'activity').succeed()
    }

    await withBuiltExample(
      application,
      async (origin) => {
        const browser = await chromium.launch({ channel: 'chrome' })
        const errors: string[] = []

        async function openPage(user?: string, { javaScriptEnabled = true }: PageOptions = {}) {
          const context = await browser.newContext({ baseURL: origin, javaScriptEnabled })
          if (user) await context.addCookies([{ name: 'demo-user', value: user, url: origin }])

          const page = await context.newPage()
          page.setDefaultTimeout(10_000)

          page.on('pageerror', (error) => errors.push(error.message))
          page.on('console', (message) => {
            // A denial's plain text page has no icon, so the browser asks for /favicon.ico.
            const expected =
              /status of (403|422)|net::ERR_CONNECTION_RESET/.test(message.text()) ||
              message.location().url.endsWith('/favicon.ico')
            if (message.type() === 'error' && !expected) errors.push(`${message.text()} ${message.location().url}`)
          })

          return page
        }

        try {
          await run({ origin, hold, openPage })
          assert.deepEqual(errors, [])
        } finally {
          await browser.close()
        }
      },
      localData ? {} : { PROJECT_SERVICE_ORIGIN: service },
    )
  })
}

/**
 * Record the requests that reach the server by kind: document loads, action calls from Waypoint's fetch, native form
 * submissions and page refreshes.
 */
function recordRequests(page: Page) {
  const requests = { documents: [] as string[], actions: 0, submissions: 0, refreshes: 0 }

  page.on('request', (request) => {
    const isDocument = request.isNavigationRequest() && request.frame() === page.mainFrame()

    if (isDocument) requests.documents.push(`${request.method()} ${request.url()}`)
    if (isDocument && request.method() === 'POST') requests.submissions++
    if (request.headers()['x-waypoint-action']) requests.actions++
    if (request.headers()['x-waypoint-revalidate']) requests.refreshes++
  })

  return requests
}

/**
 * Hold each call of the project action `name` in the browser until the test releases it. `answer` decides what the
 * browser receives, after the request reaches the server.
 */
async function holdAction(page: Page, name: string, answer = (route: Route) => route.continue()) {
  const arrived = deferred<void>()
  const release = deferred<void>()

  await page.route('**/projects/**', async (route) => {
    if (!route.request().headers()['x-waypoint-action']?.endsWith(`:${name}`)) return route.fallback()

    arrived.resolve()
    await release.promise
    await answer(route)
  })

  return { arrived: arrived.promise, release: () => release.resolve() }
}

/**
 * Hold the next navigation or refresh after the server has rendered it, so it shows the data it read then. The browser
 * receives the page when the test releases it, unless a newer visit cancels it first. `delivered` tells which happened.
 */
async function holdPage(page: Page, kind: 'navigation' | 'refresh') {
  const rendered = deferred<void>()
  const release = deferred<void>()
  const delivered = deferred<boolean>()
  let held = false

  await page.route('**/*', async (route) => {
    const request = route.request()
    const headers = request.headers()
    const isRefresh = headers['x-waypoint-revalidate'] === '1'
    const isFlight = headers.accept === 'text/x-component'
    if (held || !isFlight || isRefresh !== (kind === 'refresh')) return route.fallback()

    held = true
    page.on('requestfinished', (finished) => finished === request && delivered.resolve(true))
    page.on('requestfailed', (failed) => failed === request && delivered.resolve(false))

    const response = await route.fetch()
    rendered.resolve()

    await release.promise
    await route.fulfill({ response }).catch(() => delivered.resolve(false))
  })

  return { rendered: rendered.promise, delivered: delivered.promise, release: () => release.resolve() }
}

/** Cut off the connection for the next refresh after the server has rendered it. */
async function failRefresh(page: Page) {
  const failed = deferred<void>()
  let cut = false

  await page.route('**/*', async (route) => {
    if (cut || route.request().headers()['x-waypoint-revalidate'] !== '1') return route.fallback()

    cut = true
    await route.fetch()
    await route.abort('connectionreset')
    failed.resolve()
  })

  return { failed: failed.promise }
}

/** Mark the project's element, so a test can tell whether React kept it or replaced it. */
function markProject(page: Page) {
  return page.evaluate(`document.querySelector('#project').setAttribute('data-marked', '')`)
}

function submitButton(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

/** Open a project and wait until the app hydrates, so its forms submit through Waypoint. */
async function openProject(page: Page, id: string) {
  await page.goto(`/projects/${id}`)
  await page.locator('#increment:enabled').waitFor()
}

async function rename(page: Page, name: string) {
  await page.getByLabel('New name').fill(name)
  await page.getByRole('button', { name: 'Rename', exact: true }).click()
}

function projectName(page: Page) {
  return page.locator('#project-name').textContent()
}

function nameField(page: Page) {
  return page.getByLabel('New name')
}

test('a member renames the project, and the page refreshes with the new name', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, openPage }) => {
    const page = await openPage('ada')
    const requests = recordRequests(page)
    await openProject(page, 'alpha')

    const held = await holdAction(page, 'rename')
    await rename(page, '  Apollo ')
    await held.arrived

    // React reports the form as pending while the request runs.
    await page.getByRole('button', { name: 'Renaming…' }).waitFor()
    assert.equal(await projectName(page), 'Project alpha')

    held.release()
    await page.locator('#rename-result', { hasText: 'Renamed to Apollo' }).waitFor()

    // The page refreshed before the action finished, so the name and the result appear together.
    assert.equal(await projectName(page), 'Apollo')
    assert.deepEqual(requests.documents, [`GET ${origin}/projects/alpha`])
    assert.equal(requests.actions, 1)
    assert.equal(requests.refreshes, 1)

    // The project service kept the name, so a new document loads it too.
    await page.reload()
    await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()
  })
})

test('an invalid name keeps what was typed until the corrected name succeeds', { timeout: 60_000 }, async () => {
  await withExample(async ({ openPage }) => {
    const page = await openPage('ada')
    const requests = recordRequests(page)
    await openProject(page, 'alpha')

    const tooLong = 'Apollo'.repeat(8)
    await rename(page, tooLong)
    await page.locator('#rename-result', { hasText: 'Use at most 40 characters.' }).waitFor()

    // React reset the form, and the field's default is what was sent.
    assert.equal(await nameField(page).inputValue(), tooLong)
    assert.equal(await projectName(page), 'Project alpha')
    assert.equal(requests.refreshes, 0)

    await nameField(page).press('End')
    await nameField(page).fill('Apollo')
    await nameField(page).press('Enter')
    await page.locator('#rename-result', { hasText: 'Renamed to Apollo' }).waitFor()

    assert.equal(await projectName(page), 'Apollo')
    assert.equal(await nameField(page).inputValue(), '')
    assert.equal(requests.actions, 2)
    assert.equal(requests.submissions, 0)
  })
})

test('an anonymous visitor who renames goes to sign in without loading a document', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, openPage }) => {
    const page = await openPage()
    const requests = recordRequests(page)
    await openProject(page, 'alpha')

    await rename(page, 'Anonymous')
    await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor()

    assert.equal(page.url(), `${origin}/sign-in?next=%2Fprojects%2Falpha`)
    assert.deepEqual(requests.documents, [`GET ${origin}/projects/alpha`])
  })
})

test('a signed-in user outside the project can’t rename it', { timeout: 60_000 }, async () => {
  await withExample(async ({ openPage }) => {
    const page = await openPage('grace')
    const requests = recordRequests(page)
    await openProject(page, 'alpha')

    await rename(page, 'Outsider')
    await page.locator('#rename-result', { hasText: 'Only project members can rename it.' }).waitFor()

    assert.equal(await projectName(page), 'Project alpha')
    assert.equal(requests.refreshes, 0)
  })
})

test('a navigation that starts during a rename keeps its destination', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, openPage }) => {
    const page = await openPage('ada')
    await openProject(page, 'alpha')

    const held = await holdAction(page, 'rename')
    const responded = page.waitForResponse((response) => response.request().method() === 'POST')
    await rename(page, 'Apollo')
    await held.arrived

    await page.getByRole('link', { name: 'Beta', exact: true }).click()
    await page.getByRole('heading', { name: 'Project details for beta' }).waitFor()

    held.release()
    await responded
    await page.getByRole('button', { name: 'Refresh page' }).waitFor()

    // The rename's refresh reloads beta's data instead of returning to alpha.
    assert.equal(page.url(), `${origin}/projects/beta`)
    assert.equal(await projectName(page), 'Project beta')

    await page.getByRole('link', { name: 'Alpha', exact: true }).click()
    await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()
  })
})

test(
  'a rename answered while a navigation loads keeps the destination, then refreshes it with the new name',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ origin, openPage }) => {
      const page = await openPage('ada')
      const requests = recordRequests(page)
      await openProject(page, 'alpha')
      await markProject(page)

      // The root layout's pinned summary is a query that only the browser makes.
      const pinned = page.locator('#pinned-summary')
      await pinned.filter({ hasText: 'open tasks' }).waitFor()
      const pinnedSummary = await pinned.textContent()

      const renaming = await holdAction(page, 'rename')
      await rename(page, 'Apollo')
      await renaming.arrived

      // The server renders the activity page before the rename reaches it.
      const navigation = await holdPage(page, 'navigation')
      await page.getByRole('link', { name: 'Project activity' }).click()
      await navigation.rendered

      const answered = page.waitForResponse((response) => response.request().method() === 'POST')
      renaming.release()
      await answered

      // The navigation the user chose keeps loading, and the form stays pending.
      assert.equal(await page.getByRole('heading', { name: 'Activity' }).count(), 0)
      assert.equal(await submitButton(page, 'Renaming…').isVisible(), true)

      // The destination commits with the name the server read before the rename, then refreshes.
      const refresh = await holdPage(page, 'refresh')
      navigation.release()
      await page.waitForURL(`${origin}/projects/alpha/activity`)
      await refresh.rendered
      assert.equal(await projectName(page), 'Project alpha')
      assert.equal(await page.locator('#rename button').textContent(), 'Renaming…')

      refresh.release()
      await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()
      await page.locator('#activity').waitFor()
      await submitButton(page, 'Rename').waitFor()

      // The answer belongs to the visit that submitted it, so the new page doesn't show it.
      assert.equal(await page.locator('#rename-result').textContent(), '')
      assert.equal(page.url(), `${origin}/projects/alpha/activity`)
      assert.equal(await page.locator('#project[data-marked]').count(), 1)
      assert.equal(await pinned.textContent(), pinnedSummary)
      assert.equal(requests.refreshes, 1)
      assert.deepEqual(requests.documents, [`GET ${origin}/projects/alpha`])
    })
  },
)

test('a status change answered during a rename’s refresh gets the refresh after it', { timeout: 60_000 }, async () => {
  await withExample(async ({ openPage }) => {
    const page = await openPage('ada')
    const requests = recordRequests(page)
    await openProject(page, 'alpha')

    const renaming = await holdAction(page, 'rename')
    const pausing = await holdAction(page, 'setStatus')
    await rename(page, 'Apollo')
    await submitButton(page, 'Pause').click()
    await Promise.all([renaming.arrived, pausing.arrived])

    // The rename's refresh renders before the status changes.
    const firstRefresh = await holdPage(page, 'refresh')
    renaming.release()
    await firstRefresh.rendered

    const paused = page.waitForResponse(
      (response) => response.request().headers()['x-waypoint-action']?.endsWith(':setStatus') === true,
    )
    pausing.release()
    await paused

    // The first refresh still commits, since it's newer than the page. It can't answer the status change.
    const secondRefresh = await holdPage(page, 'refresh')
    firstRefresh.release()
    assert.equal(await firstRefresh.delivered, true)
    await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()
    assert.equal(await page.locator('#project-status').textContent(), 'Status: active')
    assert.equal(await submitButton(page, 'Saving…').count(), 2)

    // React shows both forms' answers once neither action is pending.
    await secondRefresh.rendered
    secondRefresh.release()
    await page.locator('#status-result', { hasText: 'Marked paused' }).waitFor()
    assert.equal(await page.locator('#rename-result').textContent(), 'Renamed to Apollo')
    assert.equal(await page.locator('#project-status').textContent(), 'Status: paused')
    assert.equal(requests.actions, 2)
    assert.equal(requests.refreshes, 2)
  })
})

test('a rename answered during Refresh page gets a refresh of its own', { timeout: 60_000 }, async () => {
  await withExample(async ({ openPage }) => {
    const page = await openPage('ada')
    const requests = recordRequests(page)
    await openProject(page, 'alpha')

    const renaming = await holdAction(page, 'rename')
    await rename(page, 'Apollo')
    await renaming.arrived

    const refresh = await holdPage(page, 'refresh')
    await page.getByRole('button', { name: 'Refresh page' }).click()
    await refresh.rendered

    const answered = page.waitForResponse((response) => response.request().method() === 'POST')
    renaming.release()
    await answered

    // The refresh started before the answer, so it commits without the new name, and another refresh follows.
    refresh.release()
    assert.equal(await refresh.delivered, true)
    await page.locator('#rename-result', { hasText: 'Renamed to Apollo' }).waitFor()
    assert.equal(await projectName(page), 'Apollo')
    assert.equal(requests.refreshes, 2)
  })
})

test('a navigation during a rename’s refresh replaces it and shows the new name', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, openPage }) => {
    const page = await openPage('ada')
    const requests = recordRequests(page)
    await openProject(page, 'alpha')

    const refresh = await holdPage(page, 'refresh')
    await rename(page, 'Apollo')
    await refresh.rendered

    // The navigation starts after the answer, so it reads the new name and no second refresh follows.
    await page.getByRole('link', { name: 'Project activity' }).click()
    await page.locator('#activity').waitFor()
    assert.equal(await projectName(page), 'Apollo')
    await submitButton(page, 'Rename').waitFor()

    refresh.release()
    await page.waitForLoadState('networkidle')
    assert.equal(page.url(), `${origin}/projects/alpha/activity`)
    assert.equal(requests.refreshes, 1)
  })
})

test(
  'a refresh that fails after a rename keeps the page and still reports the rename',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ origin, openPage }) => {
      const page = await openPage('ada')
      const requests = recordRequests(page)
      await openProject(page, 'alpha')

      const refresh = await failRefresh(page)
      await rename(page, 'Apollo')
      await refresh.failed

      // The rename ran, so the form reports it and doesn't invite sending it again.
      await page.locator('#rename-result', { hasText: 'Renamed to Apollo' }).waitFor()
      assert.equal(await projectName(page), 'Project alpha')
      assert.equal(requests.actions, 1)
      assert.equal(requests.refreshes, 1)
      assert.deepEqual(requests.documents, [`GET ${origin}/projects/alpha`])

      await page.getByRole('button', { name: 'Refresh page' }).click()
      await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()
    })
  },
)

test('a redirect for a rename doesn’t replace a newer navigation', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, openPage }) => {
    const page = await openPage()
    const requests = recordRequests(page)
    await openProject(page, 'alpha')

    const held = await holdAction(page, 'rename')
    const responded = page.waitForResponse((response) => response.request().method() === 'POST')
    await rename(page, 'Anonymous')
    await held.arrived

    await page.getByRole('link', { name: 'Beta', exact: true }).click()
    await page.getByRole('heading', { name: 'Project details for beta' }).waitFor()

    const refreshed = page.waitForResponse((response) => response.request().headers()['x-waypoint-revalidate'] === '1')
    held.release()
    assert.equal((await responded).status(), 204)

    await page.waitForLoadState('networkidle')
    assert.equal(page.url(), `${origin}/projects/beta`)

    // The handler could have changed data before it redirected, so the page that stays refreshes.
    await refreshed
    assert.equal(requests.refreshes, 1)
  })
})

test('a redirect for a rename doesn’t apply after the user leaves and returns', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, openPage }) => {
    const page = await openPage()
    await openProject(page, 'alpha')

    const held = await holdAction(page, 'rename')
    const responded = page.waitForResponse((response) => response.request().method() === 'POST')
    await rename(page, 'Anonymous')
    await held.arrived

    await page.getByRole('link', { name: 'Beta', exact: true }).click()
    await page.getByRole('heading', { name: 'Project details for beta' }).waitFor()
    await page.goBack()
    await page.getByRole('heading', { name: 'Project details for alpha' }).waitFor()

    // The page shows the same URL, but the visit that called the action has ended.
    held.release()
    assert.equal((await responded).status(), 204)

    await page.waitForLoadState('networkidle')
    assert.equal(page.url(), `${origin}/projects/alpha`)
  })
})

test('a refresh during a rename keeps its redirect', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, openPage }) => {
    const page = await openPage()
    await openProject(page, 'alpha')

    const held = await holdAction(page, 'rename')
    await rename(page, 'Anonymous')
    await held.arrived

    const refreshed = page.waitForResponse((response) => response.request().headers()['x-waypoint-revalidate'] === '1')
    await page.getByRole('button', { name: 'Refresh page' }).click()
    await refreshed
    await page.getByRole('button', { name: 'Refresh page', exact: true }).waitFor()

    held.release()
    await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor()
    assert.equal(page.url(), `${origin}/sign-in?next=%2Fprojects%2Falpha`)
  })
})

test('losing the answer doesn’t undo a rename, and the browser doesn’t retry it', { timeout: 60_000 }, async () => {
  await withExample(async ({ openPage }) => {
    const page = await openPage('ada')
    const requests = recordRequests(page)
    await openProject(page, 'alpha')

    // The server renames the project, but the connection drops before the browser reads the answer.
    const held = await holdAction(page, 'rename', async (route) => {
      await route.fetch()
      await route.abort('connectionreset')
    })
    await rename(page, 'Apollo')
    held.release()

    await page.locator('#rename-result', { hasText: 'Rename failed.' }).waitFor()
    assert.equal(await projectName(page), 'Project alpha')
    assert.equal(requests.actions, 1)
    assert.equal(requests.refreshes, 0)

    await page.getByRole('button', { name: 'Refresh page' }).click()
    await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()
  })
})

test('a second form on the page runs its own action, chosen by its submit button', { timeout: 60_000 }, async () => {
  await withExample(async ({ openPage }) => {
    const page = await openPage('ada')
    const requests = recordRequests(page)
    await openProject(page, 'alpha')

    await page.getByRole('button', { name: 'Pause' }).click()
    await page.locator('#status-result', { hasText: 'Marked paused' }).waitFor()
    assert.equal(await page.locator('#project-status').textContent(), 'Status: paused')

    await rename(page, 'Apollo')
    await page.locator('#rename-result', { hasText: 'Renamed to Apollo' }).waitFor()

    // Each form shows only its own answers.
    assert.equal(await page.locator('#status-result').textContent(), 'Marked paused')
    assert.equal(requests.actions, 2)
    assert.equal(requests.submissions, 0)
  })
})

test('a route component can still call an action directly', { timeout: 60_000 }, async () => {
  await withExample(async ({ openPage }) => {
    const page = await openPage('ada')
    await openProject(page, 'alpha')

    await rename(page, 'Apollo')
    await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()

    await page.getByRole('button', { name: 'Restore name' }).click()
    await page.locator('#project-name', { hasText: 'Project alpha' }).waitFor()
  })
})

test('without JavaScript, a rename posts the form and redirects back to the page', { timeout: 60_000 }, async () => {
  await withExample(
    async ({ origin, openPage }) => {
      const page = await openPage('ada', { javaScriptEnabled: false })
      const requests = recordRequests(page)
      await page.goto('/projects/alpha')

      // The form submits on Enter, as any form does.
      await nameField(page).fill('Apollo')
      await nameField(page).press('Enter')
      await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()

      assert.equal(page.url(), `${origin}/projects/alpha`)
      assert.deepEqual(requests.documents, [
        `GET ${origin}/projects/alpha`,
        `POST ${origin}/projects/alpha`,
        `GET ${origin}/projects/alpha`,
      ])

      // The browser landed on the page with a GET, so reloading it doesn't send the form again.
      await page.reload()
      await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()
      assert.equal(requests.submissions, 1)
      assert.equal(requests.actions, 0)
    },
    { localData: true },
  )
})

test(
  'without JavaScript, an invalid name shows the page with its message and the name',
  { timeout: 60_000 },
  async () => {
    await withExample(
      async ({ origin, openPage }) => {
        const page = await openPage('ada', { javaScriptEnabled: false })
        await page.goto('/projects/alpha')

        const tooLong = 'Apollo'.repeat(8)
        await nameField(page).fill(tooLong)
        const answer = page.waitForResponse((response) => response.request().method() === 'POST')
        await page.getByRole('button', { name: 'Rename', exact: true }).click()

        assert.equal((await answer).status(), 422)
        await page.locator('#rename-result', { hasText: 'Use at most 40 characters.' }).waitFor()
        assert.equal(await nameField(page).inputValue(), tooLong)
        assert.equal(await projectName(page), 'Project alpha')

        // The corrected name succeeds from the page that showed the message.
        await nameField(page).fill('Apollo')
        await page.getByRole('button', { name: 'Rename', exact: true }).click()
        await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()
        assert.equal(page.url(), `${origin}/projects/alpha`)
        assert.equal(await page.locator('#rename-result').textContent(), '')
      },
      { localData: true },
    )
  },
)

test('without JavaScript, a second form’s submit button chooses its action’s input', { timeout: 60_000 }, async () => {
  await withExample(
    async ({ openPage }) => {
      const page = await openPage('ada', { javaScriptEnabled: false })
      await page.goto('/projects/alpha')

      await page.getByRole('button', { name: 'Pause' }).click()
      await page.locator('#project-status', { hasText: 'Status: paused' }).waitFor()

      await page.getByRole('button', { name: 'Mark active' }).click()
      await page.locator('#project-status', { hasText: 'Status: active' }).waitFor()
    },
    { localData: true },
  )
})

test(
  'without JavaScript, the page for an invalid name shows content that a loader finished later',
  { timeout: 60_000 },
  async () => {
    await withExample(
      async ({ openPage }) => {
        const page = await openPage('ada', { javaScriptEnabled: false })
        // The slow demo takes two seconds to read the project's update, after the page's first part is sent.
        await page.goto('/projects/alpha?demo=slow')

        // An ordinary page streams, and the update it streams in stays hidden without a script.
        assert.equal(await page.locator('#update-pending').isVisible(), true)
        assert.equal(await page.locator('#deferred').isVisible(), false)

        await nameField(page).fill('   ')
        const answer = page.waitForResponse((response) => response.request().method() === 'POST')
        await page.getByRole('button', { name: 'Rename', exact: true }).click()

        assert.equal((await answer).status(), 422)
        await page.locator('#rename-result', { hasText: 'Enter a project name.' }).waitFor()
        assert.equal(await nameField(page).inputValue(), '   ')
        assert.equal(await page.locator('#deferred').textContent(), 'Update for alpha')
        assert.equal(await page.locator('#deferred').isVisible(), true)
        assert.equal(await page.locator('#update-pending').count(), 0)
      },
      { localData: true },
    )
  },
)

test(
  'without JavaScript, an anonymous rename goes to sign in and an outsider is denied',
  { timeout: 60_000 },
  async () => {
    await withExample(
      async ({ origin, openPage }) => {
        const anonymous = await openPage(undefined, { javaScriptEnabled: false })
        await anonymous.goto('/projects/alpha')
        await rename(anonymous, 'Anonymous')
        await anonymous.getByRole('heading', { name: 'Sign in', exact: true }).waitFor()
        assert.equal(anonymous.url(), `${origin}/sign-in?next=%2Fprojects%2Falpha`)

        const outsider = await openPage('grace', { javaScriptEnabled: false })
        await outsider.goto('/projects/alpha')
        const answer = outsider.waitForResponse((response) => response.request().method() === 'POST')
        await rename(outsider, 'Outsider')

        assert.equal((await answer).status(), 403)
        await outsider.getByText('Only project members can change this project.').waitFor()

        await outsider.goto('/projects/alpha')
        assert.equal(await projectName(outsider), 'Project alpha')
      },
      { localData: true },
    )
  },
)

function detailField(page: Page) {
  return page.getByRole('textbox', { name: 'Detail' })
}

function saveDetail(page: Page) {
  return page.getByRole('button', { name: 'Save detail' }).click()
}

test(
  'without JavaScript, a first visit to the edit page shows its form once the project service answers',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ origin, hold, openPage }) => {
      const detail = hold('alpha', 'detail')
      const update = hold('alpha', 'update')
      const page = await openPage('ada', { javaScriptEnabled: false })
      const requests = recordRequests(page)
      let answered = false
      page.on('response', (response) => {
        if (response.request().isNavigationRequest()) answered = true
      })

      const visiting = page.goto('/projects/alpha/edit')
      await Promise.all([detail.started.promise, update.started.promise])
      await delay(250)
      assert.equal(answered, false, 'The edit page waits for its loaders before it answers.')

      detail.succeed()
      update.succeed()
      await visiting

      // The project view and the update that its loader finished later are in place, with no script to reveal them.
      assert.equal(await detailField(page).inputValue(), 'Server detail for alpha')
      assert.equal(await page.locator('#deferred').textContent(), 'Update for alpha')
      assert.equal(await page.locator('#deferred').isVisible(), true)
      assert.equal(await page.locator('#project-pending').count(), 0)

      await detailField(page).fill('   ')
      const invalid = page.waitForResponse((response) => response.request().method() === 'POST')
      await saveDetail(page)

      assert.equal((await invalid).status(), 422)
      await page.locator('#edit-result', { hasText: 'Describe the project.' }).waitFor()
      assert.equal(await detailField(page).inputValue(), '   ')

      await detailField(page).fill('Ready for launch')
      await saveDetail(page)
      await page.locator('#edit-result', { hasText: 'Describe the project.' }).waitFor({ state: 'detached' })

      assert.equal(await detailField(page).inputValue(), 'Ready for launch')
      assert.equal(page.url(), `${origin}/projects/alpha/edit`)
      assert.deepEqual(requests.documents, [
        `GET ${origin}/projects/alpha/edit`,
        `POST ${origin}/projects/alpha/edit`,
        `POST ${origin}/projects/alpha/edit`,
        `GET ${origin}/projects/alpha/edit`,
      ])
    })
  },
)

test(
  'the complete edit page hydrates, saves through Waypoint and navigates in the browser',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ origin, openPage }) => {
      const page = await openPage('ada')
      const requests = recordRequests(page)
      await page.goto('/projects/alpha/edit')
      await page.locator('#increment:enabled').waitFor()

      await detailField(page).fill('Hydrated detail')
      await saveDetail(page)
      await page.locator('#edit-result', { hasText: 'Saved' }).waitFor()
      assert.equal(await detailField(page).inputValue(), 'Hydrated detail')
      assert.equal(requests.refreshes, 1)

      await page.getByRole('link', { name: 'Beta', exact: true }).click()
      await page.locator('#project-name', { hasText: 'Project beta' }).waitFor()

      assert.equal(page.url(), `${origin}/projects/beta`)
      assert.deepEqual(requests.documents, [`GET ${origin}/projects/alpha/edit`])
      assert.equal(requests.actions, 1)
    })
  },
)

/** Open the project's edit page and wait until the app hydrates, so its forms submit through Waypoint. */
async function openEditPage(page: Page, id: string) {
  await page.goto(`/projects/${id}/edit`)
  await page.locator('#increment:enabled').waitFor()
}

/** Pause a project as Ada in another tab. A page that is already open shows it only once that page refreshes. */
async function pauseElsewhere(openPage: Example['openPage'], id: string) {
  const other = await openPage('ada')
  await openEditPage(other, id)
  await submitButton(other, 'Pause').click()
  await other.locator('#status-result', { hasText: 'Marked paused' }).waitFor()
  await other.context().close()
}

function projectStatus(page: Page) {
  return page.locator('#project-status').textContent()
}

function progressField(page: Page) {
  return page.getByRole('textbox', { name: 'Progress' })
}

function logProgress(page: Page) {
  return page.getByRole('button', { name: 'Log progress' }).click()
}

function progressAnswered(page: Page) {
  return page.waitForResponse(
    (response) => response.request().headers()['x-waypoint-action']?.endsWith(':logProgress') === true,
  )
}

test(
  'logged progress shows its answer with no refresh, and a rename on the same page still refreshes it',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ origin, hold, openPage }) => {
      const page = await openPage('ada')
      const requests = recordRequests(page)
      await openEditPage(page, 'alpha')
      await markProject(page)

      // The page shows this status only after something refreshes it.
      await pauseElsewhere(openPage, 'alpha')
      // The project's loader reads its update each time the server renders the page, so a refresh reads it again.
      const update = hold('alpha', 'update')
      update.succeed()

      await progressField(page).fill('   ')
      await logProgress(page)
      await page.locator('#progress-result', { hasText: 'Describe the progress.' }).waitFor()
      assert.equal(await progressField(page).inputValue(), '   ')

      // The form is pending until the answer arrives, then shows the entry the server logged, which it trimmed.
      const logging = await holdAction(page, 'logProgress')
      await progressField(page).fill('  Wrote the brief  ')
      await logProgress(page)
      await logging.arrived
      await page.getByRole('button', { name: 'Logging…' }).waitFor()

      logging.release()
      await page.locator('#progress-result', { hasText: 'Logged “Wrote the brief”' }).waitFor()
      await page.getByRole('button', { name: 'Log progress' }).waitFor()
      assert.equal(await progressField(page).inputValue(), '')
      assert.equal(await projectStatus(page), 'Status: active')
      assert.equal(requests.actions, 2)
      assert.equal(requests.refreshes, 0)
      assert.equal(update.requests, 0)

      await rename(page, 'Apollo')
      await page.locator('#rename-result', { hasText: 'Renamed to Apollo' }).waitFor()
      assert.equal(await projectName(page), 'Apollo')
      assert.equal(await projectStatus(page), 'Status: paused')
      assert.equal(requests.actions, 3)
      assert.equal(requests.refreshes, 1)
      assert.equal(update.requests, 1)

      // Neither action loads a document or replaces the project's element.
      assert.equal(await page.locator('#project[data-marked]').count(), 1)
      assert.deepEqual(requests.documents, [`GET ${origin}/projects/alpha/edit`])

      await page.getByRole('link', { name: 'Project activity' }).click()
      await page.locator('#progress', { hasText: 'Wrote the brief' }).waitFor()
    })
  },
)

test(
  'logged progress whose answer is lost shows the failure, and refreshes the page once the server logged it',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ openPage }) => {
      const page = await openPage('ada')
      const requests = recordRequests(page)
      await openEditPage(page, 'alpha')
      await pauseElsewhere(openPage, 'alpha')

      // When no answer arrives, the browser can't tell whether the action ran, so nothing refreshes.
      const aborting = await holdAction(page, 'logProgress', (route) => route.abort('connectionreset'))
      aborting.release()
      await progressField(page).fill('Never sent')
      await logProgress(page)
      await page.locator('#progress-result', { hasText: 'Logging failed.' }).waitFor()
      assert.equal(await progressField(page).inputValue(), '')
      assert.equal(requests.refreshes, 0)

      // The server logged this one, but its answer is cut short. The page can't show what it didn't get, so it
      // refreshes, and the status the other tab set appears.
      const cutting = await holdAction(page, 'logProgress', async (route) => {
        const response = await route.fetch()
        await route.fulfill({ response, body: '{"data":' })
      })
      await progressField(page).fill('Cut short')
      await logProgress(page)
      await cutting.arrived
      await page.getByRole('button', { name: 'Logging…' }).waitFor()

      cutting.release()
      await page.getByRole('button', { name: 'Log progress' }).waitFor()
      assert.equal(await page.locator('#progress-result').textContent(), 'Logging failed.')
      assert.equal(await progressField(page).inputValue(), '')
      await page.locator('#project-status', { hasText: 'Status: paused' }).waitFor()
      assert.equal(requests.actions, 2)
      assert.equal(requests.refreshes, 1)

      await page.getByRole('link', { name: 'Project activity' }).click()
      await page.locator('#progress', { hasText: 'Cut short' }).waitFor()
      assert.deepEqual(await page.locator('#progress li').allTextContents(), ['Cut short'])
    })
  },
)

test(
  'progress logged while a rename runs starts no refresh, and the rename still gets its own',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ openPage }) => {
      const page = await openPage('ada')
      const requests = recordRequests(page)
      await openEditPage(page, 'alpha')

      const renaming = await holdAction(page, 'rename')
      await rename(page, 'Apollo')
      await renaming.arrived

      await progressField(page).fill('Wrote the brief')
      const logged = progressAnswered(page)
      await logProgress(page)
      await logged

      // React shows the results of overlapping form submissions together, once the rename's refresh commits.
      renaming.release()
      await page.locator('#rename-result', { hasText: 'Renamed to Apollo' }).waitFor()
      await page.locator('#progress-result', { hasText: 'Logged “Wrote the brief”' }).waitFor()
      assert.equal(await projectName(page), 'Apollo')
      await page.waitForLoadState('networkidle')
      assert.equal(requests.actions, 2)
      assert.equal(requests.refreshes, 1)
    })
  },
)

test(
  'progress logged while the visitor opens the activity page refreshes the page they reach',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ origin, openPage }) => {
      const page = await openPage('ada')
      const requests = recordRequests(page)
      await openEditPage(page, 'alpha')

      const logging = await holdAction(page, 'logProgress')
      await progressField(page).fill('Wrote the brief')
      await logProgress(page)
      await logging.arrived

      // The activity page shows the log, and the server renders it before the entry is logged.
      const navigation = await holdPage(page, 'navigation')
      await page.getByRole('link', { name: 'Project activity' }).click()
      await navigation.rendered

      const logged = progressAnswered(page)
      logging.release()
      await logged

      // The action declines the refresh only for the edit page, which shows the answer itself.
      navigation.release()
      assert.equal(await navigation.delivered, true)
      await page.locator('#progress', { hasText: 'Wrote the brief' }).waitFor()

      assert.equal(page.url(), `${origin}/projects/alpha/activity`)
      assert.equal(requests.refreshes, 1)
    })
  },
)

test(
  'progress logged during Refresh page gets one more refresh, since that one started first',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ openPage }) => {
      const page = await openPage('ada')
      const requests = recordRequests(page)
      await openEditPage(page, 'alpha')

      const refresh = await holdPage(page, 'refresh')
      await page.getByRole('button', { name: 'Refresh page' }).click()
      await refresh.rendered
      await pauseElsewhere(openPage, 'alpha')

      await progressField(page).fill('Wrote the brief')
      const logged = progressAnswered(page)
      await logProgress(page)
      await logged

      // The held refresh read the page before the entry, so the form stays pending through one more refresh.
      const nextRefresh = await holdPage(page, 'refresh')
      refresh.release()
      assert.equal(await refresh.delivered, true)
      await nextRefresh.rendered
      await page.getByRole('button', { name: 'Refreshing page…' }).waitFor()
      await page.getByRole('button', { name: 'Logging…' }).waitFor()
      assert.equal(await projectStatus(page), 'Status: active')

      nextRefresh.release()
      assert.equal(await nextRefresh.delivered, true)
      await page.locator('#progress-result', { hasText: 'Logged “Wrote the brief”' }).waitFor()
      assert.equal(await projectStatus(page), 'Status: paused')
      assert.equal(requests.refreshes, 2)
    })
  },
)

test(
  'signed-out progress redirects like any action and refreshes the page that stays',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ origin, openPage }) => {
      const page = await openPage()
      const requests = recordRequests(page)
      await openEditPage(page, 'alpha')

      const held = await holdAction(page, 'logProgress')
      await progressField(page).fill('Wrote the brief')
      await logProgress(page)
      await held.arrived

      await page.getByRole('link', { name: 'Beta', exact: true }).click()
      await page.getByRole('heading', { name: 'Project details for beta' }).waitFor()
      await pauseElsewhere(openPage, 'beta')

      // The project's middleware sends a signed-out visitor to sign in before the action runs. Like any action's
      // redirect, it could follow a change to the session, so the page that stays refreshes.
      const answered = progressAnswered(page)
      held.release()
      assert.equal((await answered).status(), 204)

      await page.locator('#project-status', { hasText: 'Status: paused' }).waitFor()
      await page.waitForLoadState('networkidle')
      assert.equal(page.url(), `${origin}/projects/beta`)
      assert.equal(requests.refreshes, 1)
    })
  },
)

test(
  'without JavaScript, logging progress posts the form and redirects back to the edit page',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ origin, openPage }) => {
      const page = await openPage('ada', { javaScriptEnabled: false })
      const requests = recordRequests(page)
      await page.goto('/projects/alpha/edit')

      await progressField(page).fill('   ')
      const invalid = page.waitForResponse((response) => response.request().method() === 'POST')
      await logProgress(page)
      assert.equal((await invalid).status(), 422)
      await page.locator('#progress-result', { hasText: 'Describe the progress.' }).waitFor()
      assert.equal(await progressField(page).inputValue(), '   ')

      await progressField(page).fill('Wrote the brief')
      await logProgress(page)
      await page.locator('#progress-result', { hasText: 'Describe the progress.' }).waitFor({ state: 'detached' })
      assert.equal(await progressField(page).inputValue(), '')
      assert.deepEqual(requests.documents, [
        `GET ${origin}/projects/alpha/edit`,
        `POST ${origin}/projects/alpha/edit`,
        `POST ${origin}/projects/alpha/edit`,
        `GET ${origin}/projects/alpha/edit`,
      ])

      // The activity page streams in behind its Pending view, so a page with JavaScript reads the log.
      const viewer = await openPage()
      await viewer.goto('/projects/alpha/activity')
      await viewer.locator('#progress', { hasText: 'Wrote the brief' }).waitFor()
    })
  },
)

test('a rename submitted before the app hydrates posts the form once', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, openPage }) => {
    const page = await openPage('ada')
    const requests = recordRequests(page)

    // Hold the app's scripts so React can't hydrate. The server's HTML still has the whole form.
    const scripts = deferred<void>()
    await page.route('**/assets/*.js', async (route) => {
      await scripts.promise
      await route.continue()
    })

    await page.goto('/projects/alpha', { waitUntil: 'commit' })
    await nameField(page).fill('Apollo')
    const redirected = page.waitForResponse((response) => response.request().method() === 'POST')
    await nameField(page).press('Enter')

    assert.equal((await redirected).status(), 303)
    scripts.resolve()
    await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()
    await page.locator('#increment:enabled').waitFor()

    assert.equal(requests.submissions, 1)
    assert.equal(requests.actions, 0)
    assert.equal(requests.documents.at(-1), `GET ${origin}/projects/alpha`)
  })
})

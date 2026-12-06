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
 * Hold each rename request in the browser until the test releases it. `answer` decides what the browser receives,
 * after the request reaches the server.
 */
async function holdRenames(page: Page, answer = (route: Route) => route.continue()) {
  const arrived = deferred<void>()
  const release = deferred<void>()

  await page.route('**/projects/*', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback()

    arrived.resolve()
    await release.promise
    await answer(route)
  })

  return { arrived: arrived.promise, release: () => release.resolve() }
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

    const held = await holdRenames(page)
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

    const held = await holdRenames(page)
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

test('a redirect for a rename doesn’t replace a newer navigation', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, openPage }) => {
    const page = await openPage()
    await openProject(page, 'alpha')

    const held = await holdRenames(page)
    const responded = page.waitForResponse((response) => response.request().method() === 'POST')
    await rename(page, 'Anonymous')
    await held.arrived

    await page.getByRole('link', { name: 'Beta', exact: true }).click()
    await page.getByRole('heading', { name: 'Project details for beta' }).waitFor()

    held.release()
    assert.equal((await responded).status(), 204)

    await page.waitForLoadState('networkidle')
    assert.equal(page.url(), `${origin}/projects/beta`)
  })
})

test('a redirect for a rename doesn’t apply after the user leaves and returns', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, openPage }) => {
    const page = await openPage()
    await openProject(page, 'alpha')

    const held = await holdRenames(page)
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

    const held = await holdRenames(page)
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
    const held = await holdRenames(page, async (route) => {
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

      await page.getByRole('link', { name: 'Beta', exact: true }).click()
      await page.locator('#project-name', { hasText: 'Project beta' }).waitFor()

      assert.equal(page.url(), `${origin}/projects/beta`)
      assert.deepEqual(requests.documents, [`GET ${origin}/projects/alpha/edit`])
      assert.equal(requests.actions, 1)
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

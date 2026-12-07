import type { Page } from 'playwright-core'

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
  /** Open a page in its own browser context. */
  openPage(options?: { javaScriptEnabled?: boolean }): Promise<Page>
}

/**
 * Run the built example against the test's project service. Alpha's and beta's detail and update answer right away, so
 * only the reads a test holds keep a route pending. The test fails if a page logs an error, which includes React's
 * hydration mismatches.
 */
async function withExample(run: (example: Example) => Promise<void>) {
  await withProjectService(async (service, hold) => {
    for (const id of ['alpha', 'beta']) {
      hold(id, 'detail').succeed()
      hold(id, 'update').succeed()
    }

    await withBuiltExample(
      application,
      async (origin) => {
        const browser = await chromium.launch({ channel: 'chrome' })
        const errors: string[] = []

        async function openPage({ javaScriptEnabled = true } = {}) {
          const context = await browser.newContext({ baseURL: origin, javaScriptEnabled })
          const page = await context.newPage()
          page.setDefaultTimeout(10_000)

          page.on('pageerror', (error) => errors.push(error.message))
          page.on('console', (message) => {
            if (message.type() === 'error') errors.push(`${message.text()} ${message.location().url}`)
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
      { PROJECT_SERVICE_ORIGIN: service },
    )
  })
}

/** Mark the project's element, so a test can tell whether React kept it or replaced it. */
function markProject(page: Page) {
  return page.evaluate(`document.querySelector('#project').setAttribute('data-marked', '')`)
}

function hydrated(page: Page) {
  return page.locator('#increment:enabled').waitFor()
}

function recordDocuments(page: Page) {
  const documents: string[] = []
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(request.url())
  })

  return documents
}

/**
 * Record the activity's heading beside its activity text after every change to the page, in
 * `globalThis.shownActivity`, so a test can check every state the page showed and not just the last one.
 */
function recordActivity(page: Page) {
  return page.evaluate(`{
    const shown = (globalThis.shownActivity = [])
    const record = () => {
      const heading = document.querySelector('section[aria-label="Activity"] h2')?.textContent
      const activity = document.querySelector('#activity')?.textContent
      const last = shown.at(-1)
      if (heading && activity && (last?.[0] !== heading || last?.[1] !== activity)) shown.push([heading, activity])
    }

    record()
    new MutationObserver(record).observe(document.body, { subtree: true, childList: true, characterData: true })
  }`)
}

test(
  'the project appears while its activity loads, then the activity fills in beside it',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ hold, openPage }) => {
      const activity = hold('alpha', 'activity')
      const page = await openPage()

      await page.goto('/projects/alpha/activity', { waitUntil: 'commit' })
      await page.locator('#activity-pending').waitFor()
      await activity.started.promise

      // The project's own data is ready, so its view and forms show while the activity is still being read.
      assert.equal(await page.locator('#project-name').textContent(), 'Project alpha')
      assert.equal(await page.getByRole('button', { name: 'Rename', exact: true }).isVisible(), true)
      assert.equal(await page.locator('#activity').count(), 0)

      await hydrated(page)
      await markProject(page)

      activity.succeed()
      await page.locator('#activity', { hasText: 'Recent activity for alpha' }).waitFor()

      assert.equal(await page.locator('#activity-pending').count(), 0)
      assert.equal(await page.locator('#project[data-marked]').count(), 1)
    })
  },
)

test('without JavaScript, the project and its forms show while the activity loads', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    const activity = hold('alpha', 'activity')
    const page = await openPage({ javaScriptEnabled: false })

    await page.goto('/projects/alpha/activity', { waitUntil: 'commit' })
    await page.locator('#activity-pending').waitFor()
    await activity.started.promise

    assert.equal(await page.locator('#project-name').isVisible(), true)
    assert.equal(await page.getByLabel('New name').isVisible(), true)

    activity.succeed()
  })
})

test('a navigation keeps the project while the activity loads, then fills it in', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, hold, openPage }) => {
    const activity = hold('alpha', 'activity')
    const page = await openPage()
    const documents: string[] = []
    page.on('request', (request) => {
      if (request.isNavigationRequest()) documents.push(request.url())
    })

    await page.goto('/projects/alpha')
    await hydrated(page)
    await markProject(page)

    await page.getByRole('link', { name: 'Project activity' }).click()
    await activity.started.promise
    await page.locator('#activity-pending').waitFor()
    assert.equal(await page.locator('#project[data-marked]').count(), 1)

    activity.succeed()
    await page.locator('#activity', { hasText: 'Recent activity for alpha' }).waitFor()

    assert.equal(page.url(), `${origin}/projects/alpha/activity`)
    assert.equal(await page.locator('#project[data-marked]').count(), 1)
    assert.deepEqual(documents, [`${origin}/projects/alpha`])
  })
})

test('a refresh reads the activity again and keeps the project in place', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    const activity = hold('alpha', 'activity')
    const page = await openPage()

    await page.goto('/projects/alpha/activity', { waitUntil: 'commit' })
    const first = await activity.next()
    first.respond(200, 'First activity')
    await page.locator('#activity', { hasText: 'First activity' }).waitFor()
    await hydrated(page)
    await markProject(page)

    await page.getByRole('button', { name: 'Refresh page' }).click()
    const second = await activity.next()

    // The refresh keeps showing the current activity until the new one arrives.
    assert.equal(await page.locator('#activity').textContent(), 'First activity')

    second.respond(200, 'Second activity')
    await page.locator('#activity', { hasText: 'Second activity' }).waitFor()
    assert.equal(await page.locator('#project[data-marked]').count(), 1)
  })
})

test('a navigation away while the activity loads stops reading it', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, hold, openPage }) => {
    const activity = hold('alpha', 'activity')
    const page = await openPage()

    await page.goto('/projects/alpha')
    await hydrated(page)

    await page.getByRole('link', { name: 'Project activity' }).click()
    await page.locator('#activity-pending').waitFor()

    await page.getByRole('link', { name: 'Beta', exact: true }).click()
    await page.locator('#project-name', { hasText: 'Project beta' }).waitFor()
    await activity.closed.promise

    assert.equal(page.url(), `${origin}/projects/beta`)
    assert.equal(await page.locator('#activity-pending').count(), 0)
  })
})

test(
  'when the activity fails after the project appeared, the project’s Error view shows in its place',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ hold, openPage }) => {
      const activity = hold('alpha', 'activity')
      const page = await openPage()

      await page.goto('/projects/alpha/activity', { waitUntil: 'commit' })
      await page.locator('#activity-pending').waitFor()
      await hydrated(page)
      await markProject(page)

      activity.fail()

      // The activity route has no Error view. The page has already shown the project, so the project's Error view shows
      // where the activity would be.
      await page.locator('#project[data-marked] #project-error').waitFor()
      assert.equal(await page.getByRole('button', { name: 'Retry project' }).isVisible(), true)
      assert.equal(await page.locator('#activity-pending').count(), 0)
    })
  },
)

test(
  'when the activity fails during a navigation, the project’s Error view replaces the project',
  { timeout: 60_000 },
  async () => {
    await withExample(async ({ hold, openPage }) => {
      const activity = hold('alpha', 'activity')
      const page = await openPage()

      await page.goto('/projects/alpha')
      await hydrated(page)

      await page.getByRole('link', { name: 'Project activity' }).click()
      await page.locator('#activity-pending').waitFor()

      activity.fail()

      await page.locator('#project-error').waitFor()
      assert.equal(await page.locator('#project').count(), 0)
      assert.equal(await page.getByRole('button', { name: 'Retry project' }).isVisible(), true)
    })
  },
)

test('the activity names its project and shows the title the project selects', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    hold('alpha', 'activity').succeed()
    const page = await openPage()
    const documents = recordDocuments(page)

    await page.goto('/projects/alpha/activity')
    await page.getByRole('heading', { name: 'Activity for Project alpha' }).waitFor()
    await hydrated(page)

    // The project's update renames the project in the store, and the activity follows it.
    await page.locator('#selected', { hasText: 'Updated alpha' }).waitFor()
    assert.equal(await page.locator('#activity-title').textContent(), 'Updated alpha')

    await page.getByRole('button', { name: 'Rename locally' }).click()
    await page.locator('#activity-title', { hasText: 'Local alpha' }).waitFor()

    assert.equal(await page.locator('#selected').textContent(), 'Local alpha')
    assert.equal(await page.getByRole('heading', { name: 'Activity for Project alpha' }).count(), 1)
    assert.equal(documents.length, 1)
  })
})

test('without JavaScript, the activity names its project and shows its title', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    hold('alpha', 'activity').succeed()
    const page = await openPage({ javaScriptEnabled: false })

    await page.goto('/projects/alpha/activity')

    assert.equal(await page.getByRole('heading', { name: 'Activity for Project alpha' }).isVisible(), true)
    assert.equal(await page.locator('#activity-title').textContent(), 'Project alpha')
  })
})

test('the activity shows the update from the project’s own read', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    hold('alpha', 'activity').succeed()
    const update = hold('alpha', 'update')
    update.succeed()
    const page = await openPage()

    await page.goto('/projects/alpha/activity')
    await page.locator('#project #activity-update', { hasText: 'Latest: Update for alpha' }).waitFor()
    await page.locator('#project #deferred', { hasText: 'Update for alpha' }).waitFor()
    await hydrated(page)

    assert.equal(update.requests, 1)
    assert.equal(update.browserRequests, 0)
  })
})

test('the activity shows while the project’s update loads, then shows the update', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    hold('alpha', 'activity').succeed()
    const update = hold('alpha', 'update')
    const page = await openPage()

    await page.goto('/projects/alpha/activity', { waitUntil: 'commit' })
    await page.locator('#activity', { hasText: 'Recent activity for alpha' }).waitFor()
    await update.started.promise

    assert.equal(await page.locator('#activity-update-pending').isVisible(), true)
    assert.equal(await page.locator('#update-pending').isVisible(), true)
    assert.equal(await page.locator('#activity-update').count(), 0)

    await hydrated(page)
    await markProject(page)

    update.succeed()
    await page.locator('#project #activity-update', { hasText: 'Latest: Update for alpha' }).waitFor()
    await page.locator('#project #deferred', { hasText: 'Update for alpha' }).waitFor()

    assert.equal(await page.locator('#activity-update-pending').count(), 0)
    assert.equal(await page.locator('#project[data-marked]').count(), 1)
    assert.equal(update.requests, 1)
  })
})

test('a navigation to the activity shows the update that the project read for it', { timeout: 60_000 }, async () => {
  await withExample(async ({ hold, openPage }) => {
    hold('alpha', 'activity').succeed()
    const update = hold('alpha', 'update')
    const page = await openPage()

    await page.goto('/projects/alpha', { waitUntil: 'commit' })
    const first = await update.next()
    first.respond(200, 'Update for alpha')
    await page.locator('#project #deferred', { hasText: 'Update for alpha' }).waitFor()
    await hydrated(page)

    // A navigation reads the whole page again, so the project reads a new update that the activity shows too.
    await page.getByRole('link', { name: 'Project activity' }).click()
    const second = await update.next()
    second.respond(200, 'Second update for alpha')

    await page.locator('#project #activity-update', { hasText: 'Latest: Second update for alpha' }).waitFor()
    await page.locator('#project #deferred', { hasText: 'Second update for alpha' }).waitFor()

    assert.equal(update.requests, 2)
    assert.equal(update.browserRequests, 0)
  })
})

test('a navigation to another project’s activity names only that project', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, hold, openPage }) => {
    hold('alpha', 'activity').succeed()
    hold('beta', 'activity').succeed()
    const page = await openPage()
    const documents = recordDocuments(page)

    // The example links only to alpha's activity, so the page starts at beta's and returns to it with Back.
    await page.goto('/projects/beta/activity')
    await hydrated(page)
    await page.getByRole('link', { name: 'Project activity' }).click()
    await page.getByRole('heading', { name: 'Activity for Project alpha' }).waitFor()
    await page.locator('#activity', { hasText: 'Recent activity for alpha' }).waitFor()

    await recordActivity(page)
    await page.goBack()
    await page.getByRole('heading', { name: 'Activity for Project beta' }).waitFor()
    await page.locator('#activity', { hasText: 'Recent activity for beta' }).waitFor()

    // The heading never pairs one project's name with the other project's activity.
    const shown: [string, string][] = await page.evaluate('globalThis.shownActivity')
    for (const [heading, activity] of shown) {
      assert.equal(heading.split(' ').at(-1), activity.split(' ').at(-1), `${heading} beside ${activity}`)
    }

    const headings = shown.map(([heading]) => heading)
    const beta = headings.indexOf('Activity for Project beta')
    assert.notEqual(beta, -1)
    assert.deepEqual(new Set(headings.slice(beta)), new Set(['Activity for Project beta']))

    assert.equal(page.url(), `${origin}/projects/beta/activity`)
    assert.deepEqual(documents, [`${origin}/projects/beta/activity`])
  })
})

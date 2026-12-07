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
  /** Open a page in its own browser context, signed in as `user` when one is given. */
  openPage(user?: string): Promise<Page>
}

/**
 * Run the built example against a project service the test controls. The test fails if a page reports an error
 * other than an expected denial.
 */
async function withExample(run: (example: Example) => Promise<void>) {
  await withProjectService(async (service, hold) => {
    // Project pages also read their update and detail, which these tests don't control.
    for (const id of ['alpha', 'beta', 'gamma']) {
      hold(id, 'update').succeed()
      hold(id, 'detail').succeed()
    }

    await withBuiltExample(
      application,
      async (origin) => {
        const browser = await chromium.launch({ channel: 'chrome' })
        const errors: string[] = []

        async function openPage(user?: string) {
          const context = await browser.newContext({ baseURL: origin })
          if (user) await context.addCookies([{ name: 'demo-user', value: user, url: origin }])

          const page = await context.newPage()
          page.setDefaultTimeout(10_000)

          page.on('pageerror', (error) => errors.push(error.message))
          page.on('console', (message) => {
            if (message.type() !== 'error') return

            // Chrome logs the denials that these tests expect, and the missing favicon of the plain-text denial page.
            const denial = message.text().includes('status of 403') || message.location().url.endsWith('/favicon.ico')
            if (!denial) errors.push(message.text())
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

function recordDocuments(page: Page) {
  const documents: string[] = []
  page.on('request', (request) => {
    if (request.isNavigationRequest() && request.frame() === page.mainFrame()) documents.push(request.url())
  })

  return documents
}

/** The project enables its button from an effect, so the page has hydrated once the button is enabled. */
function hydrated(page: Page) {
  return page.locator('#increment:enabled').waitFor()
}

test('an anonymous visitor signs in and returns to the project members', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, hold, openPage }) => {
    const alpha = hold('alpha', 'members')
    const beta = hold('beta', 'members')
    alpha.succeed()
    beta.succeed()

    const page = await openPage()
    const documents = recordDocuments(page)
    await page.goto('/projects/alpha')
    await hydrated(page)
    await page.evaluate('globalThis.sameDocument = true')

    // The navigation follows the redirect, so the browser shows the sign-in page without loading a document.
    await page.getByRole('link', { name: 'Project members' }).click()
    await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor()

    assert.equal(page.url(), `${origin}/sign-in?next=%2Fprojects%2Falpha%2Fmembers`)
    assert.equal(await page.evaluate('globalThis.sameDocument'), true)
    assert.deepEqual(documents, [`${origin}/projects/alpha`])

    // Choosing a user loads a document, whose response sets the cookie and redirects back to the members page.
    await page.getByRole('link', { name: 'Ada Lovelace' }).click()
    await page.getByRole('heading', { name: 'Members of alpha' }).waitFor()
    await page.getByRole('listitem').filter({ hasText: 'Lead for alpha' }).waitFor()

    assert.equal(page.url(), `${origin}/projects/alpha/members`)
    assert.deepEqual(documents, [
      `${origin}/projects/alpha`,
      `${origin}/sign-in?as=ada&next=%2Fprojects%2Falpha%2Fmembers`,
      `${origin}/projects/alpha/members`,
    ])

    await hydrated(page)
    await page.getByRole('link', { name: 'Beta members' }).click()
    await page.getByRole('heading', { name: 'Members of beta' }).waitFor()
    await page.getByRole('listitem').filter({ hasText: 'Lead for beta' }).waitFor()

    assert.equal(page.url(), `${origin}/projects/beta/members`)
    assert.equal(documents.length, 3)

    // The server read each project's members with Ada's credential. The browser never requested them.
    for (const read of [alpha, beta]) {
      assert.equal(read.requests, 1)
      assert.equal(read.browserRequests, 0)
      assert.equal((await read.next()).authorization, 'Bearer demo-token-ada')
    }

    await page.getByRole('link', { name: 'Sign out' }).click()
    await page.getByText('Not signed in', { exact: true }).waitFor()

    assert.equal(page.url(), `${origin}/sign-in`)
  })
})

test('a signed-in user outside the project gets the denial as a document', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, hold, openPage }) => {
    const alpha = hold('alpha', 'members')

    const page = await openPage('grace')
    const documents = recordDocuments(page)
    await page.goto('/projects/gamma')
    await hydrated(page)

    // A navigation can't show the denial, so the browser loads the members page as a document instead.
    await page.getByRole('link', { name: 'Project members' }).click()
    await page.getByText('Only project members can see this page.').waitFor()

    assert.equal(page.url(), `${origin}/projects/alpha/members`)
    assert.deepEqual(documents, [`${origin}/projects/gamma`, `${origin}/projects/alpha/members`])
    assert.equal(alpha.requests, 0)
  })
})

test('refreshing the members page after the session ends reloads it to sign in', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, openPage }) => {
    // The members read isn't held. The project service answers it only when the request has a demo credential.
    const page = await openPage('ada')
    const documents = recordDocuments(page)
    await page.goto('/projects/alpha/members')
    await hydrated(page)
    await page.getByRole('listitem').filter({ hasText: 'Lead for alpha' }).waitFor()

    // The refresh is redirected, so the browser reloads the page, and the document request follows the redirect.
    await page.context().clearCookies()
    await page.getByRole('button', { name: 'Refresh page' }).click()
    await page.waitForURL(`${origin}/sign-in?next=%2Fprojects%2Falpha%2Fmembers`)
    await page.getByRole('heading', { name: 'Sign in', exact: true }).waitFor()

    assert.equal(await page.locator('#members').count(), 0)
    assert.deepEqual(documents, [
      `${origin}/projects/alpha/members`,
      `${origin}/projects/alpha/members`,
      `${origin}/sign-in?next=%2Fprojects%2Falpha%2Fmembers`,
    ])
  })
})

test('the members page compares with the project its address names', { timeout: 60_000 }, async () => {
  await withExample(async ({ origin, hold, openPage }) => {
    for (const id of ['alpha', 'beta']) hold(id, 'members').succeed()

    const page = await openPage('ada')
    const documents = recordDocuments(page)
    const comparison = page.getByRole('region', { name: 'Comparison' })

    await page.goto('/projects/alpha/members?compare=beta')
    await page.getByRole('heading', { name: 'Members of alpha' }).waitFor()
    await hydrated(page)

    // The project validated `?compare=`, and the members page starts its comparison there.
    await comparison.getByRole('list', { name: 'Members of beta' }).getByText('Lead for beta').waitFor()
    assert.equal(
      await comparison.getByRole('button', { name: 'beta', exact: true }).getAttribute('aria-pressed'),
      'true',
    )

    // Beta's members page has no `?compare=`, so its comparison starts empty.
    await page.getByRole('link', { name: 'Beta members' }).click()
    await page.getByRole('heading', { name: 'Members of beta' }).waitFor()
    await page.locator('#members', { hasText: 'Lead for beta' }).waitFor()

    assert.equal(
      await comparison.getByRole('button', { name: 'No project', exact: true }).getAttribute('aria-pressed'),
      'true',
    )
    assert.equal(await comparison.getByRole('list').count(), 0)
    assert.equal(page.url(), `${origin}/projects/beta/members`)
    assert.deepEqual(documents, [`${origin}/projects/alpha/members?compare=beta`])
  })
})

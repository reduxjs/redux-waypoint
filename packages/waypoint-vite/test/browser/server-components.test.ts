import type { AddressInfo } from 'node:net'
import type { Browser } from 'playwright-core'

import type { HoldRead } from '../../../../test/project-service.ts'

import { defineRoutes, index, layout, route } from '@reduxjs/waypoint'
import { waypoint } from '@reduxjs/waypoint-vite'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { findPackageJSON } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createBuilder, createServer } from 'vite'

import { withProjectService } from '../../../../test/project-service.ts'
import { withWaypointServer } from '../../../../test/with-waypoint-server.ts'
import { copyDevelopmentFixture } from '../development-fixture.ts'

const root = fileURLToPath(new URL('../fixtures/server-components/', import.meta.url))

const routes = defineRoutes([
  layout('./routes/shell.tsx', [
    index('./routes/projects.server.tsx'),
    route('schedule', './routes/schedule.server.jsx'),
    route('projects/:id', './routes/project.server.tsx'),
    route('panels/:id', './routes/panels.server.tsx'),
    route('notes', './routes/notes.tsx', [index('./routes/pinned.server.tsx')]),
  ]),
])

/** Build the Server Component pages, and serve them with a project service whose reads the test can hold. */
async function withServerComponentApp(run: (origin: string, browser: Browser, hold: HoldRead) => Promise<void>) {
  const deployment = await mkdtemp(join(tmpdir(), 'waypoint-server-components-'))

  try {
    const builder = await createBuilder({
      root,
      configFile: false,
      logLevel: 'error',
      plugins: [waypoint({ routes })],
      build: { outDir: join(deployment, 'dist') },
    })

    await builder.buildApp()

    const runner = findPackageJSON('@reduxjs/waypoint-server', import.meta.url)
    assert.ok(runner)

    await withProjectService(async (service, hold) => {
      await withWaypointServer(
        runner,
        deployment,
        async (origin) => {
          const browser = await chromium.launch({ channel: 'chrome' })

          try {
            await run(origin, browser, hold)
          } finally {
            await browser.close()
          }
        },
        { PROJECT_SERVICE_ORIGIN: service },
      )
    })
  } finally {
    await rm(deployment, { recursive: true, force: true, maxRetries: 3 })
  }
}

/** Open a page in a context of its own, and record its errors and the documents it loads. */
async function openPage(browser: Browser, url: string) {
  const context = await browser.newContext()
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)

  const errors: string[] = []
  const documents: string[] = []

  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('request', (request) => {
    if (request.resourceType() === 'document') documents.push(request.url())
  })

  await page.goto(url)

  return { page, errors, documents, close: () => context.close() }
}

/** The two interactive leaves receive rich Flight props and inherit context from a client layout on either side of hydration. */
async function checkSchedule(origin: string, browser: Browser) {
  const url = origin + '/schedule'
  const { page, errors, documents, close } = await openPage(browser, url)

  try {
    await page.locator('main[data-hydrated="true"]').waitFor({ timeout: 60_000 })
    const agenda = page.getByRole('button', { name: 'Agenda for 2027-02-01' })
    const heading = page.getByRole('heading', { name: 'AT Project atlas' })
    const confirm = page.getByRole('button', { name: 'Confirm Atlas for Ada' })
    await heading.waitFor()
    await agenda.click()
    await heading.waitFor({ state: 'detached' })
    await agenda.click()
    await heading.waitFor()
    await confirm.click()
    await page.getByRole('button', { name: 'Confirmed Atlas for Ada' }).waitFor()

    // Re-enter on a Flight navigation. The managed panel inside the ordinary client leaf stays interactive.
    await page.getByRole('link', { name: 'Notes' }).click()
    await page.getByRole('button', { name: 'Pinned' }).waitFor()
    await page.getByRole('link', { name: 'Schedule' }).click()
    await heading.waitFor()
    await confirm.waitFor()
    await page.getByRole('button', { name: 'Project', exact: true }).click()
    await heading.waitFor({ state: 'detached' })
    assert.deepEqual(documents, [url])
    assert.deepEqual(errors, [])
  } finally {
    await close()
  }
}

test(
  'the development server hydrates ordinary JSX and TSX leaves rendered by a server route',
  { timeout: 120_000 },
  async () => {
    const cacheDir = await mkdtemp(join(tmpdir(), 'waypoint-leaf-cache-'))
    const app = await copyDevelopmentFixture(root)
    const server = await createServer({
      root: app,
      cacheDir,
      configFile: false,
      logLevel: 'error',
      plugins: [waypoint({ routes })],
      server: { host: '127.0.0.1', port: 0 },
    })
    try {
      await server.listen()
      const browser = await chromium.launch({ channel: 'chrome' })
      try {
        const { port } = server.httpServer!.address() as AddressInfo
        await checkSchedule(`http://127.0.0.1:${port}`, browser)
      } finally {
        await browser.close()
      }
    } finally {
      await server.close()
      await rm(app, { recursive: true, force: true, maxRetries: 3 })
      await rm(cacheDir, { recursive: true, force: true, maxRetries: 3 })
    }
  },
)

test(
  'reusable Server Components compose with client components in a document, a navigation and a refresh',
  { timeout: 120_000 },
  async (t) => {
    await withServerComponentApp(async (origin, browser, hold) => {
      await t.test('ordinary JSX and TSX leaves hydrate with their Flight props and server-rendered children', () =>
        checkSchedule(origin, browser),
      )

      await t.test('a managed component hydrates around the Server Component output it receives', async () => {
        hold('atlas', 'activity').succeed()
        hold('atlas', 'detail').succeed()

        const { page, errors, close } = await openPage(browser, origin + '/panels/atlas')
        const toggle = page.getByRole('button', { name: 'Activity' })

        await page.locator('main[data-hydrated="true"]').waitFor()

        await toggle.click()
        await page.locator('#activity').waitFor({ state: 'detached' })
        assert.equal(await toggle.getAttribute('aria-expanded'), 'false')

        await toggle.click()
        assert.equal(await page.locator('#activity').textContent(), 'Recent activity for atlas')
        assert.equal(await page.locator('#detail').textContent(), 'Server detail for atlas')
        assert.deepEqual(errors, [])

        await close()
      })

      await t.test('a navigation shows the page, then streams an async Server Component into it', async () => {
        const activity = hold('beacon', 'activity')
        const detail = hold('beacon', 'detail')

        const { page, errors, documents, close } = await openPage(browser, origin + '/')
        await page.locator('main[data-hydrated="true"]').waitFor()

        // The link's children are Server Component output.
        await page.getByRole('link', { name: 'BE Open beacon' }).click()
        await page.locator('#project-heading').filter({ hasText: 'Project beacon' }).waitFor()
        await page.locator('#activity-pending').waitFor()

        activity.succeed()
        await page.locator('#activity').filter({ hasText: 'Recent activity for beacon' }).waitFor()

        // A managed component shows its Pending view while the Server Component passed to it waits.
        await page.getByRole('link', { name: 'Panels' }).click()
        await page.locator('#detail-panel-pending').waitFor()

        detail.succeed()
        await page.locator('#detail').filter({ hasText: 'Server detail for beacon' }).waitFor()

        // The managed component that the navigation rendered responds in the browser.
        await page.getByRole('button', { name: 'Detail' }).click()
        await page.locator('#detail').waitFor({ state: 'detached' })

        assert.deepEqual(documents, [origin + '/'])
        assert.deepEqual(errors, [])

        await close()
      })

      await t.test('a client route passes its server-rendered child to a managed component', async () => {
        const { page, errors, documents, close } = await openPage(browser, origin + '/notes')
        const notes = page.getByRole('button', { name: 'Notes' })
        const pinned = page.getByRole('button', { name: 'Pinned' })

        await page.locator('main[data-hydrated="true"]').waitFor()

        await pinned.click()
        await page.locator('#pinned').waitFor({ state: 'detached' })

        // Closing the outer panel unmounts the child route, so it opens again with a new inner panel.
        await notes.click()
        await pinned.waitFor({ state: 'detached' })
        await notes.click()
        assert.equal(await page.locator('#pinned').textContent(), 'Pinned by the server')

        // A navigation renders the same composition in the browser.
        await page.getByRole('link', { name: 'Projects' }).click()
        await page.locator('#projects').waitFor()
        await page.getByRole('link', { name: 'Notes' }).click()
        await pinned.click()
        await page.locator('#pinned').waitFor({ state: 'detached' })
        assert.equal(await notes.getAttribute('aria-expanded'), 'true')

        assert.deepEqual(documents, [origin + '/notes'])
        assert.deepEqual(errors, [])

        await close()
      })

      await t.test('a refresh renders them again, and the managed component keeps its state', async () => {
        const { page, errors, documents, close } = await openPage(browser, origin + '/panels/atlas')
        const activityToggle = page.getByRole('button', { name: 'Activity' })

        await page.locator('main[data-hydrated="true"]').waitFor()
        await activityToggle.click()
        await page.locator('#activity').waitFor({ state: 'detached' })

        const activity = hold('atlas', 'activity')
        const detail = hold('atlas', 'detail')

        await page.getByRole('button', { name: 'Refresh page' }).click()
        await detail.started.promise

        // The page stays as it was until the refreshed output is ready.
        assert.equal(await page.locator('#detail').textContent(), 'Server detail for atlas')

        activity.result.resolve({ status: 200, text: 'Atlas refreshed its activity' })
        detail.result.resolve({ status: 200, text: 'Atlas has five open tasks' })

        await page.locator('#detail').filter({ hasText: 'Atlas has five open tasks' }).waitFor()
        await page.locator('output[aria-label="Navigation"]').filter({ hasText: 'idle' }).waitFor()
        assert.equal(await activityToggle.getAttribute('aria-expanded'), 'false')

        await activityToggle.click()
        assert.equal(await page.locator('#activity').textContent(), 'Atlas refreshed its activity')

        assert.deepEqual(documents, [origin + '/panels/atlas'])
        assert.deepEqual(errors, [])

        await close()
      })
    })
  },
)

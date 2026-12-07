import type { Browser, Page } from 'playwright-core'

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
import { createBuilder } from 'vite'

import { withProjectService } from '../../../../test/project-service.ts'
import { withWaypointServer } from '../../../../test/with-waypoint-server.ts'

/**
 * The root layout renders only on the server, and the catalog and the project are client routes below it. The team’s
 * routes all render in the browser. The board is a pathless layout that shares its parent’s pattern in both.
 */
const routes = defineRoutes([
  layout('./root.server.tsx', [
    route('projects', './projects.tsx', [
      route(':id', './project.tsx', [index('./overview.tsx'), layout('./board.tsx', [route('tasks', './tasks.tsx')])]),
    ]),
  ]),
  route('teams/:team', './team.tsx', [layout('./board.tsx', [route('tasks', './tasks.tsx')])]),
])

/** Build the catalog app once, and serve it with a project service whose reads each test can hold. */
async function withCatalogApp(run: (origin: string, browser: Browser, hold: HoldRead) => Promise<void>) {
  const deployment = await mkdtemp(join(tmpdir(), 'waypoint-component-ancestry-'))

  try {
    const builder = await createBuilder({
      root: fileURLToPath(new URL('../fixtures/component-ancestry/', import.meta.url)),
      configFile: false,
      logLevel: 'error',
      plugins: [waypoint({ routes, store: './store.ts' })],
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

/**
 * Open a page that records every error it reports, including hydration mismatches, the components the browser
 * requests on its own, and the components each refresh names.
 */
async function openPage(browser: Browser, origin: string, javaScriptEnabled = true) {
  const context = await browser.newContext({ baseURL: origin, javaScriptEnabled })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)

  const errors: string[] = []
  const requested: string[] = []
  const refreshed: string[] = []

  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })
  page.on('request', (request) => {
    const headers = request.headers()
    const component = headers['x-waypoint-component']
    if (component) {
      requested.push(`${decodeURIComponent(component)} ${decodeURIComponent(headers['x-waypoint-component-props']!)}`)
    }

    const named = headers['x-waypoint-refresh-components']
    if (named) refreshed.push(decodeURIComponent(named))
  })

  return { page, errors, requested, refreshed }
}

function hydrated(page: Page) {
  return page.locator('main[data-hydrated="true"]').waitFor()
}

function text(page: Page, selector: string, value: string) {
  return page.locator(selector).filter({ hasText: value }).waitFor()
}

/** Refresh the page and wait until the refreshed route shows its new visit and nothing loads. */
async function refresh(page: Page, visit: string, value: string) {
  await page.getByRole('button', { name: 'Refresh page' }).click()
  await text(page, visit, value)
  await text(page, 'output[aria-label="Navigation"]', 'idle')
}

/** The visit that the catalog’s stamp shows. Every test’s page load runs the catalog’s loader again. */
async function catalogVisit(page: Page) {
  const stamp = await page.locator('.stamp').textContent()
  return Number(/visit (\d+)$/.exec(stamp ?? '')?.[1])
}

test('a refresh renders managed components with their actual enclosing routes', { timeout: 180_000 }, async (t) => {
  await withCatalogApp(async (origin, browser, hold) => {
    await t.test('a component in the project’s view reads the project below a server-only root', async () => {
      const server = await openPage(browser, origin, false)
      await server.page.goto('/projects/alpha')
      assert.equal(await server.page.locator('.card').textContent(), 'Project card for Project alpha, visit 1')
      await server.page.context().close()

      const { page, errors, requested, refreshed } = await openPage(browser, origin)
      await page.goto('/projects/alpha')
      await hydrated(page)

      assert.equal(await page.locator('.card').textContent(), 'Project card for Project alpha, visit 2')

      // The refresh renders the card with the page, so the browser never asks for it on its own.
      await refresh(page, '#project-visit', 'Visit 3')
      await text(page, '.card', 'Project card for Project alpha, visit 3')

      assert.equal(refreshed.length, 1)
      assert.match(refreshed[0]!, /ProjectCard/)
      assert.deepEqual(requested, [])
      assert.deepEqual(errors, [])
    })

    await t.test('a panel the browser opened reads the refreshed project, then its activity loads', async () => {
      hold('beta-v1', 'activity').succeed()
      const refreshedActivity = hold('beta-v2', 'activity')

      const { page, errors, requested, refreshed } = await openPage(browser, origin)
      await page.goto('/projects/beta')
      await hydrated(page)

      // The server never rendered the panel, so the browser asks for it, then for the activity inside it.
      await page.getByRole('button', { name: 'Open panel' }).click()
      await text(page, '.panel', 'Project panel for Project beta, visit 1')
      await text(page, '.activity', 'Recent activity for beta-v1')

      assert.equal(requested.length, 2)
      assert.match(requested[0]!, /ProjectPanel.*"label":"Project panel"/)
      assert.match(requested[1]!, /ActivityNote.*"visit":1/)

      // The refresh renders the panel it names and commits. The panel then reads the refreshed project in the
      // browser, and the activity for the new visit loads with a request of its own.
      await refresh(page, '#project-visit', 'Visit 2')
      await text(page, '.panel', 'Project panel for Project beta, visit 2')
      await refreshedActivity.started.promise

      assert.equal(await page.locator('.activity').textContent(), 'Loading activity for visit 2')

      refreshedActivity.succeed()
      await text(page, '.activity', 'Recent activity for beta-v2')

      assert.equal(refreshed.length, 1)
      assert.match(refreshed[0]!, /ProjectPanel/)
      assert.equal(requested.length, 3)
      assert.match(requested[2]!, /ActivityNote.*"visit":2/)
      assert.equal(refreshedActivity.requests, 1)
      assert.deepEqual(errors, [])
    })

    await t.test('components above a pathless layout read their own routes after a refresh', async () => {
      const { page, errors, requested, refreshed } = await openPage(browser, origin)
      await page.goto('/projects/gamma/tasks')
      await hydrated(page)

      // The board shares the project’s pattern, but the card renders above it and reads only the project.
      assert.equal(await page.locator('.card').textContent(), 'Project card for Project gamma, visit 1')
      const catalog = await catalogVisit(page)

      await refresh(page, '#project-visit', 'Visit 2')
      await text(page, '.card', 'Project card for Project gamma, visit 2')
      await text(page, '.stamp', `Catalog stamp, visit ${catalog + 1}`)

      assert.equal(await page.locator('#tasks').textContent(), 'Tasks')
      assert.equal(refreshed.length, 1)
      assert.match(refreshed[0]!, /CatalogStamp.*ProjectCard|ProjectCard.*CatalogStamp/)
      assert.deepEqual(requested, [])
      assert.deepEqual(errors, [])
    })

    await t.test('a card above the board reads only the team in a chain of client routes', async () => {
      const { page, errors, requested, refreshed } = await openPage(browser, origin)
      await page.goto('/teams/red/tasks')
      await hydrated(page)

      assert.equal(await page.locator('.card').textContent(), 'Team card for red, visit 1')

      // Below the board, the team’s pattern names two routes. The card renders above the board, so it names one.
      await refresh(page, '#team-visit', 'Visit 2')
      await text(page, '.card', 'Team card for red, visit 2')

      assert.equal(refreshed.length, 1)
      assert.match(refreshed[0]!, /TeamCard/)
      assert.deepEqual(requested, [])
      assert.deepEqual(errors, [])
    })
  })
})

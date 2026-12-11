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

import { withExpectedServerErrors } from '../../../../test/fixture-server-errors.ts'
import { withProjectService } from '../../../../test/project-service.ts'
import { withWaypointServer } from '../../../../test/with-waypoint-server.ts'

/**
 * The section and the area are pathless layouts with error boundaries, so each shares the pattern of the route above it.
 * The area occurs twice, below the team and again below the project.
 */
const routes = defineRoutes([
  route('teams/:team', './team.tsx', [
    index('./team-home.tsx'),
    layout('./section.tsx', [route('board', './board.tsx')]),
    layout('./area.tsx', [
      route('projects/:project', './project.tsx', [layout('./area.tsx', [route('tasks', './tasks.tsx')])]),
    ]),
  ]),
])

/** Build the team app once, and serve it with a project service whose reads each test can fail. */
async function withTeamApp(run: (origin: string, browser: Browser, hold: HoldRead) => Promise<void>) {
  const deployment = await mkdtemp(join(tmpdir(), 'waypoint-error-ancestry-'))

  try {
    const builder = await createBuilder({
      root: fileURLToPath(new URL('../fixtures/error-ancestry/', import.meta.url)),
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
        withExpectedServerErrors({ PROJECT_SERVICE_ORIGIN: service }, [
          ['Module "./section.tsx" failed.', 'The summary of section-red is unavailable'],
          ['Module "./section.tsx" failed.', 'The summary of section-blue is unavailable'],
          ['Module "./board.tsx" failed.', 'The summary of board-green is unavailable'],
          ['Module "./board.tsx" failed.', 'The summary of board-teal is unavailable'],
          ['Module "./tasks.tsx" failed.', 'The summary of tasks-apollo is unavailable'],
          ['Module "./project.tsx" failed.', 'The summary of project-zephyr is unavailable'],
        ]),
      )
    })
  } finally {
    await rm(deployment, { recursive: true, force: true, maxRetries: 3 })
  }
}

/** Open a page that records every error it reports, including hydration mismatches, so the test can fail on them. */
async function openPage(browser: Browser, origin: string, errors: string[]) {
  const context = await browser.newContext({ baseURL: origin })
  const page = await context.newPage()
  page.setDefaultTimeout(10_000)

  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
  })

  return page
}

function hydrated(page: Page) {
  return page.locator('nav[data-hydrated="true"]').waitFor()
}

async function textOf(page: Page, selector: string) {
  return (await page.locator(selector).textContent())?.trim() ?? ''
}

test('an inherited ErrorBoundary reads routes above its declaring layout', { timeout: 180_000 }, async (t) => {
  await withTeamApp(async (origin, browser, hold) => {
    await t.test('a pathless layout’s ErrorBoundary reads its parent in place of the layout', async () => {
      const errors: string[] = []

      hold('section-red', 'summary').fail()

      const page = await openPage(browser, origin, errors)
      await page.goto('/teams/red/board')
      await hydrated(page)

      assert.equal(await page.locator('#section').count(), 0)
      assert.equal(await textOf(page, '#section-error'), 'The section of Team red is unavailable')

      // A navigation renders the ErrorBoundary in the browser.
      hold('section-blue', 'summary').fail()

      const navigation = await openPage(browser, origin, errors)
      await navigation.goto('/teams/blue')
      await hydrated(navigation)

      await navigation.getByRole('link', { name: 'Board' }).click()
      await navigation.locator('#section-error').waitFor()

      assert.equal(await navigation.locator('#section').count(), 0)
      assert.equal(await textOf(navigation, '#section-error'), 'The section of Team blue is unavailable')
      assert.deepEqual(errors, [])
    })

    await t.test('the layout’s ErrorBoundary reads its parent in a failed child’s place', async () => {
      const errors: string[] = []

      // The child fails after the document streamed the section, so the ErrorBoundary shows in the child’s place.
      const late = hold('board-green', 'summary')

      const page = await openPage(browser, origin, errors)
      await page.goto('/teams/green/board', { waitUntil: 'commit' })
      await page.locator('#board-pending').waitFor()
      await hydrated(page)

      late.fail()
      await page.locator('#section #section-error').waitFor()

      assert.equal(await page.locator('#board-pending').count(), 0)
      assert.equal(await textOf(page, '#section-error'), 'The section of Team green is unavailable')

      // During a navigation, the ErrorBoundary replaces the section.
      hold('board-teal', 'summary').fail()

      const navigation = await openPage(browser, origin, errors)
      await navigation.goto('/teams/teal')
      await hydrated(navigation)

      await navigation.getByRole('link', { name: 'Board' }).click()
      await navigation.locator('#section-error').waitFor()

      assert.equal(await navigation.locator('#section').count(), 0)
      assert.equal(await textOf(navigation, '#section-error'), 'The section of Team teal is unavailable')
      assert.deepEqual(errors, [])
    })

    await t.test('a reused layout’s ErrorBoundary reads routes above its declaring occurrence', async () => {
      const errors: string[] = []

      // The tasks fail after the document streamed the inner area, so its ErrorBoundary shows in their place. The
      // project is above that area, and the outer area shares the team’s pattern.
      const tasks = hold('tasks-apollo', 'summary')

      const page = await openPage(browser, origin, errors)
      await page.goto('/teams/red/projects/apollo/tasks', { waitUntil: 'commit' })
      await page.locator('#tasks-pending').waitFor()
      await hydrated(page)

      tasks.fail()
      await page.locator('#project .area .area-error').waitFor()

      assert.equal(await textOf(page, '.area-project'), 'Project: reads Project apollo')
      assert.match(await textOf(page, '.area-team'), /The pattern "\/teams\/:team" names more than one/)

      // During a navigation, the ErrorBoundary replaces the inner area.
      const navigation = await openPage(browser, origin, errors)
      await navigation.goto('/teams/red')
      await hydrated(navigation)

      await navigation.getByRole('link', { name: 'Apollo tasks' }).click()
      await navigation.locator('#project .area-error').waitFor()

      assert.equal(await textOf(navigation, '.area-project'), 'Project: reads Project apollo')
      assert.match(await textOf(navigation, '.area-team'), /The pattern "\/teams\/:team" names more than one/)

      // The project fails, so the outer area shows its ErrorBoundary in the project’s place. It reads the team, and the
      // project isn’t above it.
      const project = hold('project-zephyr', 'summary')

      const outer = await openPage(browser, origin, errors)
      await outer.goto('/teams/red/projects/zephyr/tasks', { waitUntil: 'commit' })
      await outer.locator('#project-pending').waitFor()
      await hydrated(outer)

      project.fail()
      await outer.locator('.area .area-error').waitFor()

      assert.equal(await outer.locator('#project').count(), 0)
      assert.equal(await textOf(outer, '.area-team'), 'Team: reads Team red')
      assert.match(await textOf(outer, '.area-project'), /No enclosing route has the pattern "\/teams\/:team\/projects/)
      assert.deepEqual(errors, [])
    })
  })
})

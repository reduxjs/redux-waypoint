import type { Browser, Page } from 'playwright-core'

import type { HoldRead } from '../../../../test/project-service.ts'

import { defineRoutes, route } from '@reduxjs/waypoint'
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

const routes = defineRoutes([
  route('projects/:id', './project.tsx', [
    route('overview', './overview.tsx'),
    route('notes', './notes.tsx'),
    route('activity', './activity.tsx'),
  ]),
])

/** Build the project app once, and serve it with a project service whose reads each test can hold. */
async function withProjectApp(run: (origin: string, browser: Browser, hold: HoldRead) => Promise<void>) {
  const deployment = await mkdtemp(join(tmpdir(), 'waypoint-route-data-'))

  try {
    const builder = await createBuilder({
      root: fileURLToPath(new URL('../fixtures/ancestor-data/', import.meta.url)),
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
        withExpectedServerErrors({ PROJECT_SERVICE_ORIGIN: service }, ['The project’s detail is unavailable']),
      )
    })
  } finally {
    await rm(deployment, { recursive: true, force: true, maxRetries: 3 })
  }
}

/** Answer the project’s update and detail reads at once. A summary arrives at once unless a test keeps it waiting. */
function serve(hold: HoldRead, ...ids: string[]) {
  for (const id of ids) {
    hold(id, 'update').succeed()
    hold(id, 'detail').succeed()
  }
}

/**
 * Open a project page and wait until the project and its child have hydrated. Record what the fixtures log. A page
 * error or a console error, such as a hydration mismatch, fails the test.
 */
async function openProject(browser: Browser, address: string, child: 'overview' | 'notes' | 'activity') {
  const page = await browser.newPage()
  page.setDefaultTimeout(10_000)

  const errors: string[] = []
  const logs: string[] = []

  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
    if (message.type() === 'info') logs.push(message.text())
  })

  await page.goto(address, { waitUntil: 'commit' })
  await page.locator('#project-hydrated[data-ready="true"]').waitFor()
  await page.locator(`#${child}-hydrated[data-ready="true"]`).waitFor({ state: 'attached' })

  return { page, errors, logs }
}

function text(page: Page, selector: string, value: string) {
  return page.locator(selector).filter({ hasText: value }).waitFor()
}

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

test('a child reads the data its enclosing project shows', { timeout: 180_000 }, async (t) => {
  await withProjectApp(async (origin, browser, hold) => {
    await t.test('a child follows the project’s selected data without suspending or remounting', async () => {
      serve(hold, 'follow')

      const { page, errors, logs } = await openProject(browser, origin + '/projects/follow/overview', 'overview')

      await button(page, 'Overview count 0').click()
      await button(page, 'Overview count 1').waitFor()

      await button(page, 'Edit project').click()
      await text(page, '#overview-title', 'Project follow (edit 1)')

      assert.equal(await page.locator('#project-title').textContent(), 'Project follow (edit 1)')
      assert.equal(await button(page, 'Overview count 1').isVisible(), true)
      assert.equal(logs.filter((log) => log === 'Overview mounted').length, 1)
      assert.equal(logs.includes('Child suspended'), false)
      assert.deepEqual(errors, [])
    })

    await t.test('a child’s use() of a deferred project field waits for the project’s own read', async () => {
      const update = hold('stream', 'update')
      hold('stream', 'detail').succeed()

      const { page, errors } = await openProject(browser, origin + '/projects/stream/activity', 'activity')
      await update.started.promise

      assert.equal(await page.locator('#activity-update-pending').isVisible(), true)

      // A change to the project's data leaves the child's waiting boundary to the server's stream.
      await button(page, 'Edit project').click()
      await text(page, '#project-title', 'Project stream (edit 1)')

      // The update streams in after hydration.
      update.succeed()
      await text(page, '#activity-update', 'Latest: Update for stream')
      await page.waitForLoadState('load')

      // A boundary that React rendered in the browser instead would leave the streamed copy hidden beside it.
      assert.equal(await page.locator('#activity-update').count(), 1)
      assert.equal(update.requests, 1)
      assert.deepEqual(errors, [])
    })

    await t.test('after a navigation, a child’s use() of a project field shows the project’s new read', async () => {
      hold('navigate', 'detail').succeed()
      const update = hold('navigate', 'update')

      const { page, errors } = await openProject(browser, origin + '/projects/navigate/overview', 'overview')
      const first = await update.next()
      first.respond(200, 'Update for navigate')

      // The project shows its update too, so both reads of the field can be compared.
      await button(page, 'Follow updates').click()
      await text(page, '#project-update', 'Update for navigate')

      // A navigation runs the project's loader again, and the activity waits for that delivery's read.
      await page.getByRole('link', { name: 'Project activity' }).click()
      const second = await update.next()
      second.respond(200, 'Second update for navigate')

      await text(page, '#activity-update', 'Latest: Second update for navigate')
      await text(page, '#project-update', 'Second update for navigate')

      assert.equal(update.requests, 2)
      assert.equal(update.browserRequests, 0)
      assert.deepEqual(errors, [])
    })

    await t.test('a child’s selector reads the project’s inputs and loader record and follows Redux', async () => {
      serve(hold, 'select')

      const { page, errors } = await openProject(browser, origin + '/projects/select/notes', 'notes')

      assert.equal(await page.locator('#notes-heading').textContent(), 'Notes for select')
      assert.equal(await page.locator('#notes-tasks').textContent(), '3 open tasks')

      await button(page, 'Edit project').click()
      await text(page, '#notes-tasks', '4 open tasks')

      assert.equal(await page.locator('#notes-project').textContent(), 'Project select')
      assert.deepEqual(errors, [])
    })

    await t.test('the next page’s child reads the persistent project from the new delivery', async () => {
      serve(hold, 'p1', 'p2', 'p3')
      const summary = hold('p2', 'summary')

      const { page, errors, logs } = await openProject(browser, origin + '/projects/p1/overview', 'overview')

      await page.getByRole('link', { name: 'p2 notes' }).click()
      await summary.started.promise

      assert.equal(await page.locator('#overview-name').textContent(), 'Project p1')

      summary.succeed()
      await text(page, '#notes-heading', 'Notes for p2')

      assert.equal(await page.locator('#notes-project').textContent(), 'Project p2')

      await page.getByRole('link', { name: 'p3 notes' }).click()
      await text(page, '#notes-heading', 'Notes for p3')

      assert.equal(await page.locator('#notes-project').textContent(), 'Project p3')

      // Every render of the notes shows one project, whether the child came with the page or stayed for it.
      const shown = new Set(logs.filter((log) => log.startsWith('Notes show')))
      assert.deepEqual(
        [...shown],
        ['Notes show p2 | Project p2 | Notes for p2', 'Notes show p3 | Project p3 | Notes for p3'],
      )
      assert.deepEqual(errors, [])
    })

    await t.test('a child never shows a project delivery that a later navigation replaced', async () => {
      serve(hold, 'p1', 'p2', 'p3')
      const replaced = hold('p2', 'summary')
      const current = hold('p3', 'summary')

      const { page, errors, logs } = await openProject(browser, origin + '/projects/p1/overview', 'overview')

      await page.getByRole('link', { name: 'p2 overview' }).click()
      await replaced.started.promise

      await page.getByRole('link', { name: 'p3 overview' }).click()
      await current.started.promise

      // The browser abandons the replaced delivery, and the server stops reading for it.
      await replaced.closed.promise

      current.succeed()
      await text(page, '#overview-name', 'Project p3')
      await page.locator('output[aria-label="Navigation"]').filter({ hasText: 'idle' }).waitFor()

      assert.equal(await page.locator('#project-name').textContent(), 'Project p3')
      const replacedRenders = logs.filter((log) => log.includes('p2'))
      assert.deepEqual(replacedRenders, [])
      assert.deepEqual(errors, [])
    })

    await t.test('a refresh and an action keep a child on the project’s shown fields until both update', async () => {
      hold('refresh', 'update').succeed()
      hold('refresh', 'detail').succeed()

      const { page, errors, logs } = await openProject(browser, origin + '/projects/refresh/overview', 'overview')

      await button(page, 'Follow updates').click()
      await text(page, '#overview-update', 'Update for refresh')

      // Record what the project and its child show after every commit.
      await page.evaluate(`
        window.shown = []
        new MutationObserver(() => {
          const read = (id) => document.getElementById(id)?.textContent
          const ids = ['project-visit', 'overview-visit', 'project-update', 'overview-update']
          window.shown.push(ids.map(read))
        }).observe(document.body, { subtree: true, childList: true, characterData: true })
      `)

      async function expectShown(visit: string, update: string) {
        const shown = await page.evaluate<string[][]>('window.shown')
        assert.deepEqual(shown.at(-1), [visit, visit, update, update])
      }

      // The browser follows updates, so after the refreshed page commits, the project waits for the new update and
      // keeps showing the fields it had. Its child keeps them too.
      const refreshed = hold('refresh', 'update')
      await button(page, 'Refresh project').click()
      await refreshed.started.promise
      await text(page, '#overview-own-visit', 'Own visit 2')

      assert.equal(await page.locator('#overview-update').textContent(), 'Update for refresh')
      assert.equal(await page.locator('#overview-visit').textContent(), 'Visit 1')

      refreshed.result.resolve({ status: 200, text: 'Refreshed update' })
      await text(page, '#overview-update', 'Refreshed update')
      await expectShown('Visit 2', 'Refreshed update')

      // A successful action refreshes the page the same way.
      const saved = hold('refresh', 'update')
      await button(page, 'Save project').click()
      await saved.started.promise
      await text(page, '#overview-own-visit', 'Own visit 3')

      assert.equal(await page.locator('#overview-update').textContent(), 'Refreshed update')

      saved.result.resolve({ status: 200, text: 'Saved update' })
      await text(page, '#overview-update', 'Saved update')
      await expectShown('Visit 3', 'Saved update')

      const shown = await page.evaluate<string[][]>('window.shown')
      const mismatched = shown.filter(([projectVisit, childVisit, projectUpdate, childUpdate]) => {
        return projectVisit !== childVisit || projectUpdate !== childUpdate
      })

      assert.deepEqual(mismatched, [])
      assert.equal(logs.includes('Child suspended'), false)
      assert.deepEqual(errors, [])
    })

    await t.test('a managed component’s view reads the enclosing project, also when a refresh renders it', async () => {
      serve(hold, 'stamp')

      const { page, errors } = await openProject(browser, origin + '/projects/stamp/overview', 'overview')
      const componentRequests: string[] = []
      const refreshedComponents: string[] = []

      page.on('request', (request) => {
        const headers = request.headers()
        if (headers['x-waypoint-component']) componentRequests.push(decodeURIComponent(headers['x-waypoint-component']))

        const named = headers['x-waypoint-refresh-components']
        if (named) refreshedComponents.push(decodeURIComponent(named))
      })

      const stamp = (label: string) => page.locator('.stamp').filter({ hasText: label })

      await stamp('Server stamp for stamp: Project stamp, visit 1').waitFor()

      // The page didn't render this stamp, so the browser loads it with a request of its own.
      await button(page, 'Toggle stamp').click()
      await stamp('Browser stamp for stamp: Project stamp, visit 1').waitFor()

      assert.equal(componentRequests.length, 1)

      await button(page, 'Edit project').click()
      await stamp('Server stamp for stamp: Project stamp (edit 1), visit 1').waitFor()
      await stamp('Browser stamp for stamp: Project stamp (edit 1), visit 1').waitFor()

      // A refresh names both stamps, so the server renders them beside the refreshed page.
      await button(page, 'Refresh project').click()
      await stamp('Server stamp for stamp: Project stamp (edit 1), visit 2').waitFor()
      await stamp('Browser stamp for stamp: Project stamp (edit 1), visit 2').waitFor()

      assert.equal(refreshedComponents.length, 1)
      assert.match(refreshedComponents[0]!, /Browser stamp/)
      assert.equal(componentRequests.length, 1)
      assert.equal(await page.getByRole('alert').count(), 0)
      assert.deepEqual(errors, [])
    })

    await t.test('a child’s ErrorBoundary retries the project that supplied its failed field', async () => {
      hold('failure', 'update').succeed()
      const detail = hold('failure', 'detail')

      const { page, errors } = await openProject(browser, origin + '/projects/failure/notes', 'notes')
      await detail.started.promise

      await button(page, 'Read detail').click()
      await page.locator('#notes-pending').waitFor()

      detail.fail()
      await page.locator('#notes-error').waitFor()

      assert.equal(await page.locator('#project-name').textContent(), 'Project failure')

      // The project's loader produced the field, so retrying runs it again.
      const retried = hold('failure', 'detail')
      await button(page, 'Retry notes').click()
      await retried.started.promise

      retried.succeed()
      await text(page, '#notes-detail', 'Server detail for failure')

      assert.equal(retried.requests, 1)
      assert.deepEqual(errors, [])
    })
  })
})

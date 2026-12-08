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

import { withProjectService } from '../../../../test/project-service.ts'
import { withWaypointServer } from '../../../../test/with-waypoint-server.ts'

const routes = defineRoutes([
  route('projects/:id', './project.tsx', [route('files', './files.tsx')]),
  route('activity/:id', './activity.tsx'),
])

/** Build the project app, and serve it with a project service whose reads the test can hold. */
async function withProjectApp(run: (origin: string, browser: Browser, hold: HoldRead) => Promise<void>) {
  const deployment = await mkdtemp(join(tmpdir(), 'waypoint-refresh-readiness-'))

  try {
    const builder = await createBuilder({
      root: fileURLToPath(new URL('../fixtures/refresh-readiness/', import.meta.url)),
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

/** Record the components the browser requests on its own, and those each refresh names. */
function recordComponents(page: Page) {
  const requested: string[] = []
  const refreshed: string[] = []

  page.on('request', (request) => {
    const headers = request.headers()
    if (headers['x-waypoint-component']) requested.push(decodeURIComponent(headers['x-waypoint-component']))

    const named = headers['x-waypoint-refresh-components']
    if (named) refreshed.push(decodeURIComponent(named))
  })

  return { requested, refreshed }
}

/** Open a project's activity page once it hydrates, and record each visit that the page commits. */
async function openActivity(browser: Browser, url: string) {
  const page = await browser.newPage()
  page.setDefaultTimeout(10_000)

  const commits: string[] = []
  const errors: string[] = []

  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(message.text())
    if (message.type() === 'info') commits.push(message.text())
  })

  await page.goto(url)
  await page.locator('button:enabled', { hasText: 'Refresh activity' }).waitFor()

  return { page, commits, errors }
}

test('a refresh commits while the child its layout leaves out still loads', { timeout: 120_000 }, async () => {
  await withProjectApp(async (origin, browser, hold) => {
    const files = hold('ready', 'detail')

    const page = await browser.newPage()
    page.setDefaultTimeout(10_000)

    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('console', (message) => {
      if (message.type() === 'error') errors.push(message.text())
    })

    const components = recordComponents(page)
    const badge = (text: string) => page.locator('.badge').filter({ hasText: text })
    const idle = page.locator('output[aria-label="Navigation"]').filter({ hasText: 'idle' })
    const refresh = page.getByRole('button', { name: 'Refresh project', exact: true })

    await page.goto(origin + '/projects/ready/files')
    await files.next()

    // The button enables once the page hydrates.
    await page.locator('button:enabled', { hasText: 'Refresh project' }).waitFor()
    await badge('Project badge for ready: project visit 1, badge visit 1').waitFor()

    // The refresh reads the files again, and the layout still leaves them out. The page commits while that read waits.
    await refresh.click()
    await files.next()
    await page.locator('#project-visit').filter({ hasText: 'Visit 2' }).waitFor()
    await badge('Project badge for ready: project visit 2, badge visit 2').waitFor()
    await idle.waitFor()

    // The refresh rendered the badge beside the page, so the browser never asked for it on its own.
    assert.equal(components.refreshed.length, 1)
    assert.match(components.refreshed[0]!, /Project badge/)
    assert.deepEqual(components.requested, [])
    assert.equal(await page.locator('#files').count(), 0)

    // Once the files arrive, the next refresh commits the same way.
    files.succeed()
    await refresh.click()
    await files.next()
    await badge('Project badge for ready: project visit 3, badge visit 3').waitFor()
    await idle.waitFor()

    assert.equal(await page.locator('#files').count(), 0)
    assert.deepEqual(errors, [])
  })
})

test(
  'a second refresh cancels one whose loader still waits, and only the second commits',
  { timeout: 120_000 },
  async () => {
    await withProjectApp(async (origin, browser, hold) => {
      hold('current', 'activity').succeed()

      const { page, commits, errors } = await openActivity(browser, origin + '/activity/current')
      const activity = page.locator('#activity')
      const navigation = page.locator('output[aria-label="Navigation"]')
      const refresh = page.getByRole('button', { name: 'Refresh activity' })

      const first = hold('current', 'activity')
      await refresh.click()
      await first.started.promise

      const second = hold('current', 'activity')
      await refresh.click()
      await second.started.promise
      await first.closed.promise
      assert.equal(await activity.textContent(), 'Recent activity for current, visit 1')

      // Each refresh counted a visit when its loader started.
      second.succeed()
      await activity.filter({ hasText: 'Recent activity for current, visit 3' }).waitFor()
      await navigation.filter({ hasText: 'idle' }).waitFor()

      assert.deepEqual(commits, ['Committed current visit 1', 'Committed current visit 3'])
      assert.deepEqual(errors, [])
    })
  },
)

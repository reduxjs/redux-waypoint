import type { Browser, Page, Route } from 'playwright-core'

import type { ExpectedServerError } from '../../../../test/fixture-server-errors.ts'
import type { HoldRead } from '../../../../test/project-service.ts'

import { waypoint } from '@reduxjs/waypoint-vite'
import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { findPackageJSON } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { createBuilder } from 'vite'

import { withExpectedServerErrors } from '../../../../test/fixture-server-errors.ts'
import { withProjectService } from '../../../../test/project-service.ts'
import { withWaypointServer } from '../../../../test/with-waypoint-server.ts'
import { deferred } from '../../../waypoint/test/helpers/async.ts'
import { routes } from '../fixtures/workspace/routes.ts'

/** The workspace app's source. Its pages read the project service that the tests run and control. */
export const workspaceRoot = fileURLToPath(new URL('../fixtures/workspace/', import.meta.url))

/** The workspace app's Waypoint plugins, the same in a build and on the development server. */
export function workspacePlugins() {
  return waypoint({ routes })
}

/** A running workspace app, the project service it reads and a browser to open its pages in. */
export type Workspace = {
  origin: string
  service: string
  hold: HoldRead
  browser: Browser
}

/** Build the workspace app once, and serve it with a project service whose reads each test can hold. */
export async function withBuiltWorkspace(
  run: (workspace: Workspace) => Promise<void>,
  expectedErrors: readonly ExpectedServerError[] = [],
) {
  const deployment = await mkdtemp(join(tmpdir(), 'waypoint-workspace-'))

  try {
    const builder = await createBuilder({
      root: workspaceRoot,
      configFile: false,
      logLevel: 'error',
      plugins: [workspacePlugins()],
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
            await run({ origin, service, hold, browser })
          } finally {
            await browser.close()
          }
        },
        withExpectedServerErrors({ PROJECT_SERVICE_ORIGIN: service }, expectedErrors),
      )
    })
  } finally {
    await rm(deployment, { recursive: true, force: true, maxRetries: 3 })
  }
}

type PageOptions = {
  /** Sign in as this user. Ada is a member of alpha and beta. */
  user?: 'ada'
  javaScriptEnabled?: boolean
  /** Console errors that the test causes on purpose, such as Chrome's log of a failed response. */
  expectedErrors?: RegExp[]
}

/** What a page sent and reported, recorded from the moment it opened. */
export type PageRecord = {
  page: Page
  /** Page errors and unexpected console errors, including hydration mismatches. */
  errors: string[]
  /** Each document load, as its method and URL. */
  documents: string[]
  /** Action calls from Waypoint's fetch. */
  actions: number
  /** Native form submissions, which load a document. */
  submissions: number
  /** Page refreshes. */
  refreshes: number
  /** The props of each component that the browser asked the server for on its own. */
  componentRequests: string[]
  /** The components that each refresh named for the server to render with the page. */
  refreshedComponents: string[]
  /** The paths that the browser itself requested from the project service. */
  serviceRequests: string[]
}

/** Open a page in its own browser context, so pages share no cookies, cache or connections, and record its requests. */
export async function openPage(
  { browser, origin, service }: Workspace,
  { user, javaScriptEnabled = true, expectedErrors = [] }: PageOptions = {},
): Promise<PageRecord> {
  const context = await browser.newContext({ baseURL: origin, javaScriptEnabled })
  if (user) await context.addCookies([{ name: 'user', value: user, url: origin }])

  const page = await context.newPage()
  page.setDefaultTimeout(10_000)

  const record: PageRecord = {
    page,
    errors: [],
    documents: [],
    actions: 0,
    submissions: 0,
    refreshes: 0,
    componentRequests: [],
    refreshedComponents: [],
    serviceRequests: [],
  }

  page.on('pageerror', (error) => record.errors.push(error.message))
  page.on('console', (message) => {
    const text = message.text()
    if (message.type() === 'error' && !expectedErrors.some((expected) => expected.test(text))) record.errors.push(text)
  })

  page.on('request', (request) => {
    const headers = request.headers()
    const isDocument = request.isNavigationRequest() && request.frame() === page.mainFrame()

    if (isDocument) record.documents.push(`${request.method()} ${request.url()}`)
    if (isDocument && request.method() === 'POST') record.submissions++
    if (headers['x-waypoint-action']) record.actions++
    if (headers['x-waypoint-revalidate']) {
      record.refreshes++
      record.refreshedComponents.push(decodeURIComponent(headers['x-waypoint-refresh-components'] ?? ''))
    }

    const props = headers['x-waypoint-component-props']
    if (props) record.componentRequests.push(decodeURIComponent(props))

    if (request.url().startsWith(service)) record.serviceRequests.push(new URL(request.url()).pathname)
  })

  return record
}

/** Hold requests for one project action until the test releases them, optionally replacing the server's answer. */
export async function holdAction(page: Page, name: string, answer = (route: Route) => route.continue()) {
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
export async function holdPage(page: Page, kind: 'navigation' | 'refresh') {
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

/** The root layout marks the page once React has hydrated it. */
export function hydrated(page: Page) {
  return page.locator('main[data-hydrated="true"]').waitFor()
}

/**
 * The visible element that `selector` names, once its text is exactly `text`. Streaming SSR keeps a hidden copy of
 * content until React reveals it.
 */
export function showing(page: Page, selector: string, text: string) {
  return page
    .locator(selector)
    .and(page.getByText(text, { exact: true }))
    .filter({ visible: true })
}

/**
 * Wait until the browser has sent every project service request that the page's work so far could have started. The
 * test reloads the root layout's pinned summary, whose request the browser sends after those, and Playwright reports
 * requests in the order the browser sends them. A request that never starts has no event to wait for otherwise.
 *
 * RTK Query joins a reload to a request that is still running, so the pinned summary must have loaded first.
 */
export async function afterEarlierRequests(page: Page) {
  await page
    .locator('#pinned-summary')
    .filter({ hasText: /open tasks$/ })
    .waitFor()

  const reload = page.waitForRequest((request) => request.url().endsWith('/projects/pinned/summary'))
  await page.getByRole('button', { name: 'Reload pinned' }).click()
  await reload
}

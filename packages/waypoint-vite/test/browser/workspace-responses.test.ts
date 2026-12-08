import type { Page, Response } from 'playwright-core'

import type { Workspace } from './workspace.ts'

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { reportSessionToken } from '../fixtures/workspace/reports.server.ts'
import { hydrated, openPage, showing, withBuiltWorkspace } from './workspace.ts'

/** Chrome logs each response with an error status, including a rendered 404 page and a loader's 410. */
const expectedErrors = [/status of 404/, /status of 410/]

/** Open a report and wait until the app hydrates, so its links navigate through Waypoint. */
async function openReport(workspace: Workspace, id: string) {
  const record = await openPage(workspace, { expectedErrors })
  const document = await record.page.goto(`/reports/${id}`)
  assert.ok(document)
  await hydrated(record.page)

  return { ...record, document }
}

/** The next Flight response the page receives, for a navigation or a refresh. */
function nextFlight(page: Page) {
  return page.waitForResponse((response) => response.request().headers().accept === 'text/x-component')
}

/** The page's report cookies, as the browser stored them. */
async function reportCookies(page: Page) {
  const cookies = await page.context().cookies()

  return Object.fromEntries(
    cookies
      .filter(({ name }) => name.startsWith('report-'))
      .map(({ name, value, httpOnly }) => [name, { value, httpOnly }]),
  )
}

/** What page scripts can read of the Flight answers to a navigation and a refresh of `path`. */
function flightBodies(page: Page, path: string) {
  return page.evaluate(async (path) => {
    const requests = [{ Accept: 'text/x-component' }, { Accept: 'text/x-component', 'X-Waypoint-Revalidate': '1' }]

    return Promise.all(
      requests.map(async (headers) => {
        const answer = await fetch(path, { headers })
        return { type: answer.headers.get('Content-Type'), body: await answer.text() }
      }),
    )
  }, path)
}

/** Each Set-Cookie field arrives on its own, through the standalone server's HTTP transport. */
async function setCookies(response: Response) {
  return (await response.headerValues('set-cookie')).map((cookie) => cookie.split(';')[0])
}

void test('the report pages choose their response through the standalone server', async (t) => {
  await withBuiltWorkspace(async (workspace) => {
    await t.test(
      'a client navigation commits a page that a loader rendered with a 404, inside its layout',
      async () => {
        const { page, documents, errors, document } = await openReport(workspace, 'q3')
        assert.equal(document.status(), 200)

        const flight = nextFlight(page)
        await page.getByRole('link', { name: 'Missing report' }).click()

        assert.equal((await flight).status(), 404)
        await showing(page, 'h1', 'No report named missing').waitFor()
        assert.equal(new URL(page.url()).pathname, '/reports/missing')
        assert.deepEqual(documents, [`GET ${workspace.origin}/reports/q3`])
        assert.deepEqual(errors, [])
      },
    )

    await t.test('cookies from a document, a navigation and a refresh reach the browser', async () => {
      const { page, document, errors } = await openReport(workspace, 'q3')

      assert.deepEqual(await setCookies(document), [`report-session=${reportSessionToken}`, 'report-visits=1'])
      assert.deepEqual(await reportCookies(page), {
        'report-session': { value: reportSessionToken, httpOnly: true },
        'report-visits': { value: '1', httpOnly: false },
      })

      const navigation = nextFlight(page)
      await page.getByRole('link', { name: 'Missing report' }).click()
      const navigated = await navigation
      await showing(page, '#report-visits', 'Report visits: 2').waitFor()

      assert.deepEqual(await setCookies(navigated), [`report-session=${reportSessionToken}`, 'report-visits=2'])

      const refresh = nextFlight(page)
      await page.getByRole('button', { name: 'Refresh page' }).click()
      const refreshed = await refresh
      await showing(page, '#report-visits', 'Report visits: 3').waitFor()

      assert.equal(refreshed.request().headers()['x-waypoint-revalidate'], '1')
      assert.deepEqual((await reportCookies(page))['report-visits'], { value: '3', httpOnly: false })

      // The token is only ever in Set-Cookie, which page scripts can't read: not in the page and its Redux state, and
      // not in the Flight data of a navigation or a refresh.
      assert.ok(!(await page.content()).includes(reportSessionToken))
      for (const flight of await flightBodies(page, '/reports/missing')) {
        assert.match(flight.type ?? '', /^text\/x-component/)
        assert.ok(!flight.body.includes(reportSessionToken))
      }
      assert.deepEqual(errors, [])
    })

    await t.test('a client navigation follows a loader’s redirect to its target', async () => {
      const { page, documents, errors } = await openReport(workspace, 'missing')

      await page.getByRole('link', { name: 'Moved report' }).click()

      await showing(page, 'h1', 'Third quarter').waitFor()
      assert.equal(new URL(page.url()).pathname, '/reports/q3')
      assert.deepEqual(documents, [`GET ${workspace.origin}/reports/missing`])
      assert.deepEqual(errors, [])
    })

    await t.test('a loader’s own Response loads as a document, since a navigation can’t render it', async () => {
      const { page, documents, errors } = await openReport(workspace, 'q3')

      const document = page.waitForResponse((response) => response.request().isNavigationRequest())
      await page.getByRole('link', { name: 'Deleted report' }).click()

      assert.equal((await document).status(), 410)
      await page.getByText('This report was deleted.').waitFor()
      assert.deepEqual(documents, [`GET ${workspace.origin}/reports/q3`, `GET ${workspace.origin}/reports/gone`])
      assert.deepEqual(errors, [])
    })

    await t.test('a navigation answers with the status and cookie that a loader chose after a held read', async () => {
      const { page, errors } = await openReport(workspace, 'q3')
      const detail = workspace.hold('archived', 'detail')

      const flight = nextFlight(page)
      await page.getByRole('link', { name: 'Archived report' }).click()
      await detail.started.promise
      assert.equal(await page.locator('h1').textContent(), 'Third quarter')

      detail.succeed()
      const navigated = await flight

      assert.equal(navigated.status(), 410)
      assert.deepEqual(await setCookies(navigated), [
        `report-session=${reportSessionToken}`,
        'report-visits=2',
        'report-archived=seen',
      ])
      await showing(page, 'h1', 'Archived report').waitFor()
      assert.deepEqual((await reportCookies(page))['report-archived'], { value: 'seen', httpOnly: false })
      assert.deepEqual(errors, [])
    })

    await t.test('a newer navigation cancels a loader that the response is waiting for', async () => {
      const { page, errors } = await openReport(workspace, 'q3')
      const detail = workspace.hold('slow', 'detail')

      await page.getByRole('link', { name: 'Slow report' }).click()
      await detail.started.promise

      await page.getByRole('link', { name: 'Missing report' }).click()
      await showing(page, 'h1', 'No report named missing').waitFor()

      // The browser abandoned the slow navigation, so the server stopped its loader's read.
      await detail.closed.promise
      assert.equal(new URL(page.url()).pathname, '/reports/missing')
      assert.deepEqual(errors, [])
    })

    await t.test('a refresh keeps the page while a loader is held, and a newer navigation cancels it', async () => {
      workspace.hold('slow', 'detail').succeed()
      const { page, documents, errors } = await openReport(workspace, 'slow')
      const detail = workspace.hold('slow', 'detail')

      await page.getByRole('button', { name: 'Refresh page' }).click()
      await detail.started.promise
      await page.getByRole('button', { name: 'Refreshing page…' }).waitFor()
      assert.equal(await page.locator('h1').textContent(), 'Slow report')

      await page.getByRole('link', { name: 'Missing report' }).click()
      await showing(page, 'h1', 'No report named missing').waitFor()
      await detail.closed.promise

      // The cancelled refresh never sent its headers, so the browser didn't store its visit count.
      await showing(page, '#report-visits', 'Report visits: 2').waitFor()
      assert.equal(new URL(page.url()).pathname, '/reports/missing')
      assert.deepEqual(documents, [`GET ${workspace.origin}/reports/slow`])
      assert.deepEqual(errors, [])
    })

    await t.test('a newer navigation cancels Back to a report whose loader is held', async () => {
      workspace.hold('slow', 'detail').succeed()
      const { page, documents, errors } = await openReport(workspace, 'slow')

      await page.getByRole('link', { name: 'Third quarter' }).click()
      await showing(page, 'h1', 'Third quarter').waitFor()

      const detail = workspace.hold('slow', 'detail')
      await page.evaluate('history.back()')
      await detail.started.promise
      assert.equal(await page.locator('h1').textContent(), 'Third quarter')

      await page.getByRole('link', { name: 'Missing report' }).click()
      await showing(page, 'h1', 'No report named missing').waitFor()
      await detail.closed.promise

      // The cancelled Back never sent its headers, so the browser didn't store its visit count.
      await showing(page, '#report-visits', 'Report visits: 3').waitFor()
      assert.equal(new URL(page.url()).pathname, '/reports/missing')
      assert.deepEqual(documents, [`GET ${workspace.origin}/reports/slow`])
      assert.deepEqual(errors, [])
    })
  })
})

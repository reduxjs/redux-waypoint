import assert from 'node:assert/strict'
import { test } from 'node:test'

import { deferred } from '../../../waypoint/test/helpers/async.ts'
import { hydrated, openPage, withBuiltWorkspace } from './workspace.ts'

test('a hydrated document retains its shell attributes until a new document loads', async () => {
  await withBuiltWorkspace(async (workspace) => {
    const { page, errors, documents } = await openPage(workspace)
    const first = '/projects/shell'
    const initial = await page.goto(first)
    assert.ok(initial)
    assert.match(await initial.text(), /<html[^>]+data-document="\/projects\/shell"/)
    await hydrated(page)

    const html = page.locator('html')
    assert.equal(await html.getAttribute('lang'), 'en')
    assert.equal(await html.getAttribute('dir'), 'ltr')
    assert.equal(await page.locator('head').getAttribute('id'), 'workspace-head')
    assert.equal(await page.locator('body').getAttribute('class'), 'workspace')
    assert.equal(await page.locator('body').getAttribute('aria-label'), 'Project workspace')

    await page.getByRole('link', { name: 'Activity' }).click()
    await page.getByRole('heading', { name: 'Activity' }).waitFor()
    const refresh = page.waitForResponse((response) => response.request().headers()['x-waypoint-revalidate'] === '1')
    await page.getByRole('button', { name: 'Refresh page' }).click()
    await refresh
    await page.getByRole('button', { name: 'Refresh page' }).waitFor()

    assert.equal(await html.getAttribute('data-document'), first)
    assert.deepEqual(documents, ['GET ' + workspace.origin + first])

    await page.reload()
    await hydrated(page)
    assert.equal(await html.getAttribute('data-document'), first + '/activity')
    assert.deepEqual(errors, [])
  })
})

test('a strict script policy permits streaming, hydration, navigation and forms', { timeout: 60_000 }, async () => {
  await withBuiltWorkspace(async (workspace) => {
    const { page, errors, documents } = await openPage(workspace)
    await page.context().addCookies([{ name: 'test-csp', value: '1', url: workspace.origin }])
    await page.addInitScript(
      "window.violations = []; document.addEventListener('securitypolicyviolation', e => window.violations.push(e.effectiveDirective))",
    )

    const summary = workspace.hold('secured', 'summary')
    const response = await page.goto('/projects/secured/summary', { waitUntil: 'commit' })
    assert.ok(response)

    try {
      await page.locator('#summary-pending').waitFor()
    } finally {
      summary.succeed()
    }
    await page.locator('#open-tasks').filter({ hasText: '3 open tasks' }).waitFor()
    await hydrated(page)

    const policy = await response.headerValue('content-security-policy')
    const nonce = /^script-src 'nonce-([^']+)' 'strict-dynamic'$/.exec(policy ?? '')?.[1]
    assert.ok(nonce)
    assert.equal(await response.headerValue('cache-control'), 'no-store')
    assert.equal(await response.headerValue('cdn-cache-control'), null)

    const html = await response.text()
    assert.match(html, /self\.__FLIGHT_DATA/)
    assert.match(html, /\$RC\(/)
    for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) assert.ok(tag.includes(`nonce="${nonce}"`), tag)

    const flight = page.waitForResponse((r) => r.request().headers().accept === 'text/x-component')
    await page.getByRole('link', { name: 'Activity' }).click()
    await page.getByRole('heading', { name: 'Activity' }).waitFor()
    assert.equal(await (await flight).headerValue('content-type'), 'text/x-component')
    assert.deepEqual(documents, ['GET ' + workspace.origin + '/projects/secured/summary'])

    await page.getByLabel('New name').fill('Renamed under CSP')
    await page.getByRole('button', { name: 'Rename' }).click()
    await page.locator('#project-name').filter({ hasText: 'Renamed under CSP' }).waitFor()
    assert.equal(documents.length, 1)
    assert.deepEqual(await page.evaluate('window.violations'), [])
    assert.deepEqual(errors, [])
  })
})

test('an invalid native submission hydrates the complete document with its matching CSP', async () => {
  await withBuiltWorkspace(async (workspace) => {
    const { page, errors } = await openPage(workspace, { expectedErrors: [/status of 422/] })
    await page.context().addCookies([{ name: 'test-csp', value: '1', url: workspace.origin }])
    const scripts = deferred<void>()
    await page.route('**/assets/*.js', async (route) => {
      await scripts.promise
      await route.continue()
    })

    // Submit before hydration. Allow the next document to execute its scripts once the native POST answers.
    const first = await page.goto('/projects/invalid?complete', { waitUntil: 'commit' })
    assert.ok(first)
    const posted = page.waitForResponse(
      (response) => response.request().isNavigationRequest() && response.request().method() === 'POST',
    )
    const name = page.getByLabel('New name')
    await name.fill('   ')
    await name.press('Enter')

    const invalid = await posted
    scripts.resolve()
    assert.equal(invalid.status(), 422)
    const policy = await invalid.headerValue('content-security-policy')
    assert.notEqual(policy, await first.headerValue('content-security-policy'))
    const nonce = /'nonce-([^']+)'/.exec(policy ?? '')?.[1]
    assert.ok(nonce)
    const html = await invalid.text()
    for (const [tag] of html.matchAll(/<script\b[^>]*>/gi)) assert.ok(tag.includes(`nonce="${nonce}"`), tag)

    await hydrated(page)
    await page.locator('#rename-result').filter({ hasText: 'Enter a name.' }).waitFor()
    assert.deepEqual(errors, [])
  })
})

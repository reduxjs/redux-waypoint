import assert from 'node:assert/strict'
import { test } from 'node:test'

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

import type { Page } from 'playwright-core'

import type { Workspace } from './workspace.ts'

import assert from 'node:assert/strict'
import { test } from 'node:test'

import { holdAction, holdPage, hydrated, openPage, withBuiltWorkspace } from './workspace.ts'

async function openProject(workspace: Workspace, id: string, expectedErrors: RegExp[] = []) {
  const record = await openPage(workspace, { expectedErrors })
  const { page } = record
  await page.addInitScript(`
    window.answers = []
    window.observeActionResult = answer => window.answers.push(answer)
  `)
  await page.goto(`/projects/${id}`)
  await hydrated(page)

  return record
}

function click(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true }).click()
}

/** Wait for the control to finish rendering, then check the entire displayed answer. */
async function checkResult(page: Page, expected: unknown, selector = '#action') {
  const output = page.locator(`${selector}[data-pending="false"]`)
  await output.waitFor()
  assert.deepEqual(JSON.parse(await output.innerText()), expected)
}

async function answers(page: Page, count: number) {
  await page.waitForFunction(`window.answers.length >= ${count}`)
  return page.evaluate('window.answers')
}

const renamed = { status: 'success', data: { name: 'Apollo' } }

test('useAction in a persistent project layout', { timeout: 120_000 }, async (t) => {
  await withBuiltWorkspace(async (workspace) => {
    await t.test('only one call starts, and a second hook submits independently through the same action', async () => {
      const record = await openProject(workspace, 'controls', [/status of 422/])
      const { page } = record
      await checkResult(page, null)

      const rename = await holdAction(page, 'rename')
      const refresh = await holdPage(page, 'refresh')
      await click(page, 'Save twice')
      await rename.arrived
      await page.locator('#action[data-pending="true"]').waitFor()
      assert.deepEqual(await answers(page, 1), [undefined])
      await checkResult(page, null, '#other')

      await click(page, 'Send empty name')
      await page.locator('#other[data-pending="true"]').waitFor()
      rename.release()
      await refresh.rendered

      // The invalid answer appears while the first hook waits for the new page.
      const invalid = { status: 'invalid', issues: [{ path: ['name'], message: 'Enter a name.' }] }
      await checkResult(page, invalid, '#other')
      await click(page, 'Save project')
      assert.deepEqual(await answers(page, 2), [undefined, undefined])
      assert.equal(await page.locator('#action[data-pending="true"]').innerText(), 'null')
      assert.equal(record.actions, 2)

      refresh.release()
      const saved = { status: 'success', data: { name: 'Orion' } }
      assert.deepEqual(await answers(page, 3), [undefined, undefined, saved])
      await checkResult(page, saved)
      await checkResult(page, invalid, '#other')
      assert.equal(await page.locator('#project-name').innerText(), 'Orion')
      assert.equal(record.refreshes, 1)
      assert.deepEqual(record.errors, [])
    })

    await t.test('reset clears the previous answer and leaves an outstanding call alone', async () => {
      const record = await openProject(workspace, 'reset')
      const { page } = record
      await click(page, 'Save project')
      assert.deepEqual(await answers(page, 1), [renamed])
      await checkResult(page, renamed)

      const rename = await holdAction(page, 'rename')
      await click(page, 'Save project')
      await rename.arrived
      const pending = page.locator('#action[data-pending="true"]')
      assert.deepEqual(JSON.parse(await pending.innerText()), renamed)
      await click(page, 'Clear result')
      assert.equal(await pending.innerText(), 'null')

      rename.release()
      assert.deepEqual(await answers(page, 2), [renamed, renamed])
      await checkResult(page, renamed)
      await click(page, 'Clear result')
      await checkResult(page, null)
      assert.equal(record.actions, 2)
      assert.equal(await page.locator('#project-name').innerText(), 'Apollo')
      assert.deepEqual(record.errors, [])
    })

    await t.test('an HTTP failure differs from an unanswered mutation that ran on the server', async () => {
      const record = await openProject(workspace, 'outcome', [/status of 403/, /net::ERR_CONNECTION_RESET/])
      const { page } = record
      const denied = await holdAction(page, 'rename', (route) => route.fulfill({ status: 403 }))
      denied.release()
      await click(page, 'Save project')
      const failed = { status: 'failed', code: 403 }
      await checkResult(page, failed)

      const lost = await holdAction(page, 'rename', async (route) => {
        await route.fetch()
        await route.abort('connectionreset')
      })
      lost.release()
      await click(page, 'Save project')
      const unanswered = { status: 'unanswered' }
      assert.deepEqual(await answers(page, 2), [failed, unanswered])
      await checkResult(page, unanswered)
      assert.equal(record.refreshes, 0)

      await click(page, 'Refresh page')
      await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()
      await checkResult(page, unanswered)
      assert.equal(record.actions, 2)
      assert.deepEqual(record.errors, [])
    })

    await t.test('abort stops waiting and preserves a success if the answer already arrived', async () => {
      const record = await openProject(workspace, 'abort')
      const { page } = record
      const rename = await holdAction(page, 'rename')
      await click(page, 'Save project')
      await rename.arrived
      await click(page, 'Stop waiting')
      const unanswered = { status: 'unanswered' }
      await checkResult(page, unanswered)
      rename.release()

      const refresh = await holdPage(page, 'refresh')
      await click(page, 'Save project')
      await refresh.rendered
      await click(page, 'Stop waiting')
      assert.deepEqual(await answers(page, 2), [unanswered, renamed])
      await checkResult(page, renamed)
      refresh.release()
      await page.locator('#project-name', { hasText: 'Apollo' }).waitFor()
      assert.equal(record.actions, 2)
      assert.equal(record.refreshes, 1)
      assert.deepEqual(record.errors, [])
    })

    await t.test('changing actions discards displayed and late answers even after switching back', async () => {
      const record = await openProject(workspace, 'switch')
      const { page } = record
      await click(page, 'Use progress')
      await click(page, 'Save project')
      const logged = { status: 'success', data: { entry: 'Apollo' } }
      await checkResult(page, logged)
      assert.equal(record.refreshes, 0)
      await click(page, 'Use rename')
      await checkResult(page, null)

      const rename = await holdAction(page, 'rename')
      await click(page, 'Save project')
      await rename.arrived
      await click(page, 'Use progress')
      assert.equal(await page.locator('#action').innerText(), 'null')
      await click(page, 'Use rename')
      rename.release()
      assert.deepEqual(await answers(page, 2), [logged, renamed])
      await checkResult(page, null)
      assert.deepEqual(record.errors, [])
    })

    await t.test('a navigation keeps the layout pending but leaves the answer with the original visit', async () => {
      const record = await openProject(workspace, 'visit', [/status of 422/])
      const { page } = record
      await click(page, 'Send empty name')
      await page.locator('#other', { hasText: 'Enter a name.' }).waitFor()

      const rename = await holdAction(page, 'rename')
      await click(page, 'Save project')
      await rename.arrived
      await page.getByRole('link', { name: 'Activity' }).click()
      await page.getByRole('heading', { name: 'Activity' }).waitFor()
      await page.locator('#action[data-pending="true"]').waitFor()
      await checkResult(page, null, '#other')

      rename.release()
      assert.deepEqual(await answers(page, 1), [renamed])
      await checkResult(page, null)
      assert.equal(await page.locator('#project-name').innerText(), 'Apollo')
      await page.goBack()
      await page.waitForURL('**/projects/visit')
      await checkResult(page, null, '#other')
      await checkResult(page, null)
      assert.deepEqual(record.errors, [])
    })

    await t.test('a redirect unmounts the controls while another submission still resolves and refreshes', async () => {
      const record = await openProject(workspace, 'unmount')
      const { page } = record
      const rename = await holdAction(page, 'rename')
      await click(page, 'Save project')
      await rename.arrived
      await click(page, 'Archive project')
      await page.getByRole('heading', { name: 'Archived projects' }).waitFor()
      assert.equal(await page.locator('#action').count(), 0)

      rename.release()
      assert.deepEqual(await answers(page, 2), [
        { status: 'redirect', location: workspace.origin + '/archived' },
        renamed,
      ])
      assert.equal(record.actions, 2)
      assert.equal(record.refreshes, 1)
      assert.deepEqual(record.errors, [])
    })
  })
})

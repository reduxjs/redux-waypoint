import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'

import { withBuiltExample } from '../../../../test/with-waypoint-server.ts'

test('the basic layout announces a committed todo and the list on Back', async () => {
  await withBuiltExample(new URL('../../../../examples/basic/', import.meta.url), async (origin) => {
    const browser = await chromium.launch({ channel: 'chrome' })
    try {
      const page = await browser.newPage()
      await page.goto(origin)
      await page.waitForFunction('history.state?.waypointEntry')

      const status = page.getByRole('status')
      assert.equal(await status.textContent(), '')

      const title = 'Add a todo of your own'
      await page.getByRole('link', { name: title }).click()
      await status.filter({ hasText: title }).waitFor()
      assert.equal(await status.textContent(), title)
      assert.equal(await page.locator('main:focus').count(), 1)

      await page.goBack()
      await status.filter({ hasText: 'Todo list' }).waitFor()
    } finally {
      await browser.close()
    }
  })
})

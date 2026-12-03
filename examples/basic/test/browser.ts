import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'

import { withBuiltExample } from '../../../test/with-waypoint-server.ts'

const basic = new URL('../', import.meta.url)

test('project links keep a hydrated layout and its browser-owned sort order', { timeout: 60_000 }, async () => {
  await withBuiltExample(basic, async (origin) => {
    const browser = await chromium.launch({ channel: 'chrome' })

    try {
      const page = await browser.newPage()
      page.setDefaultTimeout(10_000)

      const documents: string[] = []
      const flights: string[] = []
      const errors: string[] = []

      page.on('pageerror', (error) => errors.push(error.message))
      page.on('request', (request) => {
        if (request.isNavigationRequest()) documents.push(request.url())
        if (request.headers().accept === 'text/x-component') flights.push(request.url())
      })

      await page.goto(origin + '/projects/42?sort=name')
      const reversed = page.getByRole('button', { name: 'Reverse order', pressed: true })
      await page.getByRole('button', { name: 'Reverse order' }).click()
      await reversed.waitFor()

      await page.getByRole('link', { name: 'Coffee map' }).click()
      await page.getByRole('heading', { name: 'Coffee map' }).waitFor()

      assert.equal(await reversed.isVisible(), true)
      assert.equal(await page.getByRole('link', { name: 'Sort by name' }).getAttribute('href'), '/projects?sort=name')
      assert.equal(await page.locator('ul a').first().textContent(), 'Trail atlas')
      assert.equal(page.url(), origin + '/projects/caf%C3%A9')

      await page.getByRole('link', { name: 'Trail atlas' }).click()
      await page.getByRole('heading', { name: 'Trail atlas' }).waitFor()

      assert.equal(await reversed.isVisible(), true)
      assert.deepEqual(flights, [origin + '/projects/caf%C3%A9', origin + '/projects/42'])
      assert.deepEqual(documents, [origin + '/projects/42?sort=name'])

      await page.goBack()
      await page.getByRole('heading', { name: 'Coffee map' }).waitFor()

      assert.equal(page.url(), origin + '/projects/caf%C3%A9')
      assert.deepEqual(documents, [origin + '/projects/42?sort=name'])
      assert.equal(await reversed.isVisible(), true)

      await page.goForward()
      await page.getByRole('heading', { name: 'Trail atlas' }).waitFor()

      assert.equal(page.url(), origin + '/projects/42')
      await page.getByRole('link', { name: 'Show one project' }).click()
      await page.getByRole('link', { name: 'Show all projects' }).waitFor()
      assert.equal(page.url(), origin + '/projects/42?limit=1')
      assert.equal(await page.locator('ul a').count(), 1)
      assert.equal(await reversed.isVisible(), true)
      assert.equal(flights.at(-1), page.url())
      assert.deepEqual(documents, [origin + '/projects/42?sort=name'])

      await page.getByRole('link', { name: 'Show all projects' }).click()
      await page.getByRole('link', { name: 'Show one project' }).waitFor()
      assert.equal(await page.locator('ul a').count(), 2)
      assert.equal(await reversed.isVisible(), true)
      assert.deepEqual(errors, [])

      const plain = await browser.newPage({ javaScriptEnabled: false })
      await plain.goto(origin + '/')
      await plain.getByRole('link', { name: 'Browse projects' }).click()
      await plain.getByRole('link', { name: 'Coffee map' }).click()

      assert.equal(await plain.getByRole('heading', { name: 'Coffee map' }).isVisible(), true)
    } finally {
      await browser.close()
    }
  })
})

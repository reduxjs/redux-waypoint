import type { Page } from 'playwright-core'

import { defineRoutes, route } from '@reduxjs/waypoint'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { deferred } from '../../../waypoint/test/helpers/async.ts'
import { withBrowserFixture } from './fixture.ts'

const file = './get-form.tsx'
const routes = defineRoutes([route('shops/:shop', file, [route('start', file), route('products', file)])])
const start = '/shops/us/start?previous=1'
const products = '/shops/us/products'
const results = products + '?q=caf%C3%A9+%2B+%26%7E&tag=a&empty=&note=a%0D%0Ab&tag=c#results'

function button(page: Page, name: string) {
  return page.getByRole('button', { name, exact: true })
}

async function submitNamedFields(page: Page) {
  // Playwright's role and click checks call getAttribute on the form, which the input shadows.
  await page.locator('#submit-fields').press('Enter')
  await page.waitForURL(products + '?action=%2Fignored&method=post&target=_blank&getAttribute=value#results')
}

async function search(page: Page) {
  await page.getByRole('searchbox').fill('café + &~')
  await button(page, 'Search').click()
  await page.waitForURL(results)
  assert.deepEqual(JSON.parse(await page.locator('#results').innerText()), {
    q: 'café + &~',
    tag: ['a', 'c'],
    empty: '',
    note: 'a\r\nb',
  })
}

test(
  'GET forms navigate with the same successful controls before and after hydration',
  { timeout: 60_000 },
  async (t) => {
    await withBrowserFixture(routes, {}, async (origin, browser) => {
      await t.test('without JavaScript the browser submits relative and current-page forms', async () => {
        const page = await browser.newPage({ baseURL: origin, javaScriptEnabled: false })
        await page.goto(start)
        await search(page)
        await page.locator('[name=filter]').fill('blue')
        await button(page, 'Filter').click()
        await page.waitForURL(products + '?filter=blue#results')
        await button(page, 'Clear').click()
        await page.waitForURL(products + '?#clear')

        await page.goto('/shops/us/start?fields')
        await submitNamedFields(page)
        await page.close()
      })

      const page = await browser.newPage({ baseURL: origin })
      page.setDefaultTimeout(8_000)
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => {
        if (message.type() === 'error') errors.push(message.text())
      })
      await page.goto(start)
      await page.locator('main[data-hydrated=true]').waitFor()
      const requests: string[] = []
      page.on('request', (request) => {
        if (
          request.isNavigationRequest() ||
          request.method() === 'POST' ||
          request.headers().accept === 'text/x-component'
        ) {
          requests.push(request.method() + ' ' + request.resourceType())
        }
      })

      await t.test('validation and the application submit handler can stop navigation', async () => {
        await button(page, 'Search').click()
        assert.equal(await page.locator('#submits').innerText(), '0')
        await button(page, 'Prevent').click()
        assert.equal(await page.locator('#submits').innerText(), '1')
        assert.deepEqual(requests, [])
      })

      await t.test(
        'a search pushes history and a current-page filter replaces it, keeping React and Redux state',
        async () => {
          await button(page, 'Edit note').click()
          await search(page)
          assert.equal(await page.locator('#submits').innerText(), '2')
          await page.locator('[name=filter]').fill('blue')
          await button(page, 'Filter').click()
          const filtered = products + '?filter=blue#results'
          await page.waitForURL(filtered)
          assert.equal(await page.locator('#results').innerText(), '{"filter":"blue"}')

          await page.goBack()
          await page.waitForURL(start)
          await page.goForward()
          await page.waitForURL(filtered)
          assert.equal(await page.locator('#note').innerText(), 'my note')
          assert.equal(await page.locator('#submits').innerText(), '2')
          assert.deepEqual(requests, Array(4).fill('GET fetch'))
        },
      )

      await t.test('a submitter can override the action and supersede a pending visit', async () => {
        const release = deferred<void>()
        await page.route('**/products?filter=slow', async (request) => {
          await release.promise
          await request.continue()
        })
        try {
          await page.locator('[name=filter]').fill('slow')
          await button(page, 'Filter').click()
          await page.getByText('replace ' + products + '?filter=slow#results').waitFor()
          await page.getByRole('searchbox').fill('')
          await button(page, 'Override').click()
          await page.waitForURL(products + '?q=&tag=a&empty=&note=a%0D%0Ab#new')
          assert.equal(await page.locator('#note').innerText(), 'my note')
          assert.deepEqual(requests.slice(4), ['GET fetch', 'GET fetch'])
        } finally {
          release.resolve()
        }
      })

      await t.test('an empty form replaces the query even when there is no submitter', async () => {
        await page.evaluate(`document.querySelector('form[action$="#clear"]').requestSubmit()`)
        await page.waitForURL(products + '?#clear')
        assert.equal(await page.locator('#results').innerText(), '{}')
        assert.equal(requests.at(-1), 'GET fetch')
      })

      await t.test('controls shadowing form properties submit as fields without reloading the document', async () => {
        await page.goto('/shops/us/start?fields')
        await page.locator('main[data-hydrated=true]').waitFor()
        await page.locator('#edit-note').click()

        const before = requests.length
        await submitNamedFields(page)
        assert.deepEqual(requests.slice(before), ['GET fetch'])
        assert.equal(await page.locator('#note').innerText(), 'my note')
      })

      await t.test('an external destination submits through the browser', async () => {
        const external = await browser.newPage({ baseURL: origin })
        await external.route('https://external.example/**', (route) =>
          route.fulfill({ contentType: 'text/html', body: 'External search' }),
        )
        await external.goto(start)
        await external.locator('main[data-hydrated=true]').waitFor()
        const [request] = await Promise.all([
          external.waitForRequest('https://external.example/search?action=find'),
          button(external, 'External').click(),
        ])
        assert.equal(request.isNavigationRequest(), true)
        await external.close()
      })

      await t.test('target and method overrides can require native submission', async () => {
        const [tab] = await Promise.all([page.waitForEvent('popup'), button(page, 'New tab').click()])
        await tab.waitForURL(products + '?q=&tag=a&empty=&note=a%0D%0Ab#results')
        await tab.close()

        await page.route('**/post', (request) => request.fulfill({ contentType: 'text/html', body: 'Posted' }))
        await button(page, 'Post').click()
        await page.getByText('Posted').waitFor()
        assert.equal(requests.at(-1), 'POST document')
      })

      assert.deepEqual(errors, [])
    })
  },
)

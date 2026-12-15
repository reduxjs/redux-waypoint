import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

import { createCopy, overlaysThrough, storefront } from '../../../../examples/storefront/checkpoints/create.ts'
import { withBuiltExample } from '../../../../test/with-waypoint-server.ts'
import { deferred } from '../../../waypoint/test/helpers/async.ts'

test('two shoppers browse and place a private order in the completed storefront', async (t) => {
  const parent = join(storefront, '.artifacts')
  await mkdir(parent, { recursive: true })
  const scratch = await mkdtemp(join(parent, 'browser-'))
  t.after(() => rm(scratch, { recursive: true, force: true, maxRetries: 3 }))
  const copy = join(scratch, 'store')
  createCopy(copy, overlaysThrough('going-to-production'))
  execFileSync(process.execPath, ['--run', 'build'], {
    cwd: copy,
    env: { ...process.env, VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true' },
  })

  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  await withBuiltExample(pathToFileURL(copy + sep), async (origin) => {
    const context = await browser.newContext({ baseURL: origin })
    const page = await context.newPage()
    page.setDefaultTimeout(8000)
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    const click = (name: string) => page.getByRole('link', { name, exact: true }).click()
    const button = (name: string) => page.getByRole('button', { name, exact: true }).click()
    const see = (text: string) => page.getByText(text, { exact: true }).waitFor()

    await page.goto('/products', { waitUntil: 'networkidle' })
    const search = page.getByRole('searchbox')
    const category = page.getByLabel('Category')
    const documents: string[] = []
    page.on('request', (request) => {
      if (request.resourceType() === 'document') documents.push(request.url())
    })

    await search.fill('tent')
    await category.selectOption('Tents')
    await button('Apply')
    await page.waitForURL('/products?q=tent&category=Tents&sort=name')
    await click('Price')
    await page.waitForURL('/products?q=tent&category=Tents&sort=price')
    assert.deepEqual(await page.locator('.products h2').allTextContents(), [
      'Ridgeline Solo Tent',
      'Alder Two-Person Tent',
      'Meadow Four-Person Tent',
    ])
    await search.fill('Alder')
    await button('Apply')
    await page.waitForURL('/products?q=Alder&category=Tents&sort=price')
    await page.goBack()
    await see('Ridgeline Solo Tent')
    assert.equal(await search.inputValue(), 'tent')
    await page.goForward()
    await page.waitForURL('/products?q=Alder&category=Tents&sort=price')
    assert.equal(await search.inputValue(), 'Alder')
    assert.equal(await category.inputValue(), 'Tents')
    assert.deepEqual(documents, [])

    await click('Alder Two-Person Tent')
    await see('Firefly Camp Lantern')
    await button('Add to cart')
    await see('Cart (1)')
    await click('Catalog')
    const recent = page.locator('.recent').getByText('Alder Two-Person Tent')
    await recent.waitFor()
    await search.fill('tent')
    await button('Apply')
    await page.waitForURL('/products?q=tent&category=&sort=name')
    await recent.waitFor()
    assert.deepEqual(documents, [])
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal(await page.locator('.recent').isVisible(), false)

    await click('Clear filters')
    await click('Firefly Camp Lantern')
    await button('Add to cart')
    await click('Cart (2)')
    const tent = page.locator('.line').filter({ hasText: 'Alder Two-Person Tent' })
    const lantern = page.locator('.line').filter({ hasText: 'Firefly Camp Lantern' })
    const release = deferred<void>()
    await page.route('**/cart', async (route) => {
      if (route.request().method() === 'POST') await release.promise
      await route.continue()
    })
    await button('Increase Alder Two-Person Tent')
    try {
      await tent.locator('.quantity').filter({ hasText: 'Updating…' }).waitFor()
      assert.equal(await tent.locator('button:disabled').count(), 3)
      assert.equal(await lantern.locator('button:enabled').count(), 2)
    } finally {
      release.resolve()
    }
    await see('Cart (3)')
    await see('Subtotal $517.50')
    await lantern.getByRole('button', { name: 'Remove' }).click()
    await see('Subtotal $478.00')
    await button('Remove')
    await see('Your cart is empty.')

    await click('Continue shopping')
    await click('Eddy Trail Flask')
    await see('Eddy Trail Flask')
    await page.route('**/products/eddy-flask', (route) => route.fulfill({ status: 403 }), { times: 1 })
    await button('Add to cart')
    await see('Could not add this item.')
    await see('Cart (0)')

    // Let the server add the last flask, then lose its response. Reload to find out what happened.
    await page.route(
      '**/products/eddy-flask',
      async (route) => {
        await route.fetch()
        await route.abort('connectionreset')
      },
      { times: 1 },
    )
    await button('Add to cart')
    await see('Check your cart before adding this item again.')
    await page.reload({ waitUntil: 'networkidle' })
    await see('Cart (1)')
    await button('Add to cart')
    await page
      .getByRole('status')
      .getByText(/Only 1 available/)
      .waitFor()
    await click('Cart (1)')
    await click('Checkout')
    await see('Try a demo account')
    await page.waitForURL('**/sign-in?next=checkout')
    const sessionId = async () => (await context.cookies()).find((cookie) => cookie.name === 'outfitters')?.value
    const anonymous = await sessionId()
    assert.ok(anonymous)
    await button('Continue as Robin')
    await page.waitForURL('**/checkout')
    const signedIn = await sessionId()
    assert.ok(signedIn && signedIn !== anonymous)
    await see('Shipping details')
    await see('Cart (1)')

    await page.getByLabel('Name', { exact: true }).fill('Robin Trail')
    await button('Review order')
    await see('City is required.')
    assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), 'Robin Trail')
    for (const [key, value] of Object.entries({
      email: 'robin@example.com',
      street: '12 Pine Lane',
      city: 'Boulder',
      region: 'CO',
      postal: '80302',
    })) {
      await page.locator('#' + key).fill(value)
    }
    await button('Review order')
    await see('Total $28.00')
    await click('Edit shipping')
    const city = page.getByLabel('City', { exact: true })
    assert.equal(await city.inputValue(), 'Boulder')
    await city.clear()
    await button('Review order')
    await see('City is required.')
    assert.equal(await city.inputValue(), '')
    assert.equal(await city.getAttribute('aria-describedby'), 'city-error')
    await city.fill('Boulder')
    await button('Review order')
    await see('Total $28.00')

    const native = await browser.newPage({
      baseURL: origin,
      javaScriptEnabled: false,
      storageState: await context.storageState(),
    })
    await native.goto('/checkout')
    await native.locator('#city').clear()
    await native.getByRole('button', { name: 'Review order' }).click()
    await native.getByText('City is required.').waitFor()
    assert.equal(await native.locator('#city').inputValue(), '')
    assert.equal(await native.locator('#street').inputValue(), '12 Pine Lane')
    await native.locator('#city').fill('Boulder')
    await native.getByRole('button', { name: 'Review order' }).click()
    await native.waitForURL('**/review')
    await native.close()

    const secondTab = await page.context().newPage()
    await secondTab.goto(origin + '/review', { waitUntil: 'networkidle' })
    await button('Pay with WayPal')
    await see('Order confirmed')
    const receipt = page.url()
    assert.match(receipt, /\/orders\//)
    await see('Cart (0)')
    await secondTab.getByRole('button', { name: 'Pay with WayPal' }).click()
    await secondTab.waitForURL('**/account', { timeout: 8000 })
    await click('All orders')
    await see('Welcome, Robin')
    assert.equal(await page.locator('a[href*="/orders/"]').count(), 1)

    const other = await browser.newPage({ baseURL: origin, javaScriptEnabled: false })
    await other.goto('/products?sort=price')
    await other.getByRole('searchbox').fill('Alder')
    await other.getByLabel('Category').selectOption('Tents')
    await other.getByRole('button', { name: 'Apply' }).click()
    await other.waitForURL('/products?q=Alder&category=Tents&sort=price')
    assert.deepEqual(await other.locator('.products h2').allTextContents(), ['Alder Two-Person Tent'])
    await other.goto('/account')
    assert.equal(new URL(other.url()).pathname, '/sign-in')
    await other.getByRole('button', { name: 'Continue as Robin' }).click()
    await other.waitForURL('**/account', { timeout: 8000 })
    assert.equal((await other.goto(receipt))?.status(), 404)
    await button('Sign out')
    await page.waitForURL('**/')
    const signedOut = await sessionId()
    assert.ok(signedOut && signedOut !== signedIn)
    await page.goto(receipt)
    await see('Try a demo account')
    assert.deepEqual(errors, [])
  })
})

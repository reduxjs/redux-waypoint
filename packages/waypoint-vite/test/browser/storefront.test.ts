import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { join, sep } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

import { createCopy, overlaysThrough, storefront } from '../../../../examples/storefront/checkpoints/create.ts'
import { withBuiltExample } from '../../../../test/with-waypoint-server.ts'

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

    await page.goto('/products?category=Tents&sort=price', { waitUntil: 'networkidle' })
    assert.deepEqual(await page.locator('.products h2').allTextContents(), [
      'Ridgeline Solo Tent',
      'Alder Two-Person Tent',
      'Meadow Four-Person Tent',
    ])
    await click('Alder Two-Person Tent')
    await see('Firefly Camp Lantern')
    await button('Add to cart')
    await see('Cart (1)')
    await click('Catalog')
    await page.locator('.recent').getByText('Alder Two-Person Tent').waitFor()
    await page.reload({ waitUntil: 'networkidle' })
    assert.equal(await page.locator('.recent').isVisible(), false)
    await click('Cart (1)')
    await button('Increase Alder Two-Person Tent')
    await see('Subtotal $478.00')
    await button('Remove')
    await see('Your cart is empty.')

    await click('Continue shopping')
    await click('Eddy Trail Flask')
    await button('Add to cart')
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
    await button('Continue as Robin')
    await page.waitForURL('**/checkout')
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
    await other.goto('/account')
    assert.equal(new URL(other.url()).pathname, '/sign-in')
    await other.getByRole('button', { name: 'Continue as Robin' }).click()
    await other.waitForURL('**/account', { timeout: 8000 })
    assert.equal((await other.goto(receipt))?.status(), 404)
    await button('Sign out')
    await page.waitForURL('**/')
    await page.goto(receipt)
    await see('Try a demo account')
    assert.deepEqual(errors, [])
  })
})

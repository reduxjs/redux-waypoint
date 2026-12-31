import type { TestContext } from 'node:test'
import type { Page } from 'playwright-core'

import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const mouse = { x: 320, y: 180 }

async function selfId(page: Page) {
  const id = await page.locator('tr[data-self]').getAttribute('data-visitor')
  assert.ok(id)
  return id
}

/** Check both the Redux values and the emoji center after it has caught up with the latest batch. */
async function checkPosition(sender: Page, receiver: Page, id: string) {
  const { x, y } = await sender.evaluate<{ x: number; y: number }>(`({
    x: (scrollX + ${mouse.x}) / document.documentElement.scrollWidth,
    y: (scrollY + ${mouse.y}) / document.documentElement.scrollHeight
  })`)

  const row = receiver.locator(`tr[data-visitor="${id}"]`)
  await row
    .filter({ hasText: x.toFixed(3) })
    .filter({ hasText: y.toFixed(3) })
    .waitFor()
  assert.deepEqual((await row.locator('td').allTextContents()).slice(-2), [x.toFixed(3), y.toFixed(3)])

  await receiver.locator(`[data-cursor="${id}"]`).waitFor()
  await receiver.waitForFunction(`(() => {
    const emoji = document.querySelector('[data-cursor]').getBoundingClientRect()
    const { scrollWidth, scrollHeight } = document.documentElement
    return Math.abs(emoji.x + emoji.width / 2 + scrollX - ${x} * scrollWidth) < 2 &&
      Math.abs(emoji.y + emoji.height / 2 + scrollY - ${y} * scrollHeight) < 2
  })()`)
}

async function startBrowser(t: TestContext) {
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const server = await createServer({ configLoader: 'runner', server: { host: '127.0.0.1', port: 0 } })
  t.after(() => server.close())

  await server.listen()
  const baseURL = server.resolvedUrls?.local[0]
  assert.ok(baseURL)
  const context = await browser.newContext({ baseURL })
  return { context, baseURL }
}

test('two homepage visitors share cursors through the local Worker', async (t) => {
  const { context, baseURL } = await startBrowser(t)
  const errors: string[] = []
  const connections: string[] = []

  async function join(page: Page) {
    page.on('pageerror', (error) => errors.push(error.message))
    page.on('websocket', (socket) => {
      if (new URL(socket.url()).pathname === '/cursors/home') connections.push(socket.url())
    })
    await page.goto('/')
    await page.evaluate('document.fonts.ready')
    return selfId(page)
  }

  const sender = await context.newPage()
  await sender.setViewportSize({ width: 1280, height: 800 })
  const first = await join(sender)

  // Both windows share preferences, but each connection needs its own identity.
  const popup = sender.waitForEvent('popup')
  await sender.evaluate("void window.open('about:blank')")
  const receiver = await popup
  await receiver.setViewportSize({ width: 600, height: 700 })
  const second = await join(receiver)
  assert.notEqual(first, second)
  const endpoint = `ws://${new URL(baseURL).host}/cursors/home`
  assert.deepEqual(connections, [endpoint, endpoint])

  await sender.mouse.move(mouse.x, mouse.y)
  await checkPosition(sender, receiver, first)
  assert.equal(
    await receiver.evaluate("getComputedStyle(document.querySelector('[data-cursor]')).pointerEvents"),
    'none',
  )
  assert.equal(await sender.locator(`[data-cursor="${first}"]`).count(), 0)

  // Scroll under a stationary mouse, then change only the receiving window's layout and scroll offset.
  await sender.evaluate('scrollTo(0, 460)')
  await checkPosition(sender, receiver, first)
  await receiver.setViewportSize({ width: 960, height: 680 })
  await receiver.evaluate('scrollTo(0, 270)')
  await checkPosition(sender, receiver, first)

  const duck = sender.getByRole('button', { name: 'Duck' })
  await duck.click()
  assert.equal(await duck.getAttribute('aria-pressed'), 'true')
  const remote = receiver.locator(`[data-cursor="${first}"]`).filter({ hasText: '🦆' })
  await remote.waitFor()
  assert.equal(await remote.textContent(), '🦆')
  assert.equal(await remote.locator('svg').count(), 0)
  await receiver.locator(`tr[data-visitor="${first}"]`).filter({ hasText: '🦆' }).waitFor()

  await receiver.getByLabel('Color theme').selectOption('dark')
  await receiver.locator('html[data-theme="dark"]').waitFor()
  await sender.getByRole('link', { name: 'Blog', exact: true }).click()
  await sender.waitForURL('/blog')
  await receiver.locator(`tr[data-visitor="${first}"]`).waitFor({ state: 'detached' })
  await receiver.locator('[data-cursor]').waitFor({ state: 'detached' })

  await sender.goBack()
  await sender.waitForURL('/')
  const returning = await selfId(sender)
  assert.notEqual(returning, first)
  await receiver.locator(`tr[data-visitor="${returning}"]`).filter({ hasText: '🦆' }).waitFor()
  assert.equal(await receiver.locator('tr[data-visitor]').count(), 2)
  assert.deepEqual(connections, [endpoint, endpoint, endpoint])

  await sender.mouse.move(mouse.x, mouse.y)
  await receiver.locator(`[data-cursor="${returning}"]`).waitFor()
  // The pointer fades while the connection and the visitor's Redux row remain.
  await receiver.locator('[data-cursor][data-idle]').waitFor()
  await receiver.locator(`tr[data-visitor="${returning}"]`).waitFor()
  await sender.close()
  await receiver.locator(`tr[data-visitor="${returning}"]`).waitFor({ state: 'detached' })
  await receiver.locator('[data-cursor]').waitFor({ state: 'detached' })
  assert.equal(await selfId(receiver), second)

  // The opt-out applies immediately to other windows and prevents even a transient socket on reload.
  const other = await context.newPage()
  await join(other)
  await receiver.getByRole('button', { name: 'Stop sharing' }).click()
  for (const page of [receiver, other]) {
    await page.getByRole('button', { name: 'Share my cursor' }).waitFor()
    await page.locator('tr[data-self]').waitFor({ state: 'detached' })
  }
  await other.close()
  const before = connections.length
  await receiver.reload()
  const resume = receiver.getByRole('button', { name: 'Share my cursor' })
  await resume.waitFor()
  assert.equal(connections.length, before)
  await resume.press('Enter')
  assert.notEqual(await selfId(receiver), second)
  assert.equal(connections.length, before + 1)
  assert.deepEqual(errors, [])
})

test('an opt-out and emoji survive navigation when storage is readable but full', async (t) => {
  const { context } = await startBrowser(t)
  const page = await context.newPage()
  let connections = 0
  page.on('websocket', (socket) => {
    if (new URL(socket.url()).pathname === '/cursors/home') connections++
  })

  const stop = page.getByRole('button', { name: 'Stop sharing' })
  const resume = page.getByRole('button', { name: 'Share my cursor' })
  const self = page.locator('tr[data-self]')
  await page.goto('/')
  await page.getByRole('button', { name: 'Duck' }).click()
  await self.filter({ hasText: '🦆' }).waitFor()

  await page.evaluate(`
    const write = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.startsWith('waypoint:')) throw new DOMException('Storage full', 'QuotaExceededError')
      write.call(this, key, value)
    }
    window.restoreWrites = () => { Storage.prototype.setItem = write }
  `)
  await page.getByRole('button', { name: 'Rocket' }).click()
  await stop.click()
  await resume.waitFor()

  const blog = page.getByRole('link', { name: 'Blog', exact: true })
  await blog.click()
  await page.waitForURL('/blog')
  await page.goBack()
  await page.getByRole('group', { name: 'Multiplayer cursors' }).waitFor()
  assert.ok(await resume.isVisible())
  assert.equal(connections, 1)

  // A change from another window while the toolbar is unmounted still applies.
  const other = await context.newPage()
  await other.goto('/')
  await other.locator('tr[data-self]').filter({ hasText: '🦆' }).waitFor()
  await blog.click()
  await page.waitForURL('/blog')
  await other.getByRole('button', { name: 'Stop sharing' }).click()
  await other.getByRole('button', { name: 'Share my cursor' }).click()
  await page.goBack()
  await self.filter({ hasText: '🚀' }).waitFor()
  assert.equal(connections, 2)

  // Once writes succeed, the new choices also survive a full reload.
  await page.evaluate('window.restoreWrites()')
  await page.getByRole('button', { name: 'Cat' }).click()
  await stop.click()
  await other.getByRole('button', { name: 'Share my cursor' }).waitFor()
  await page.reload()
  await resume.waitFor()
  assert.equal(connections, 2)
  await resume.click()
  await self.filter({ hasText: '🐈' }).waitFor()
})

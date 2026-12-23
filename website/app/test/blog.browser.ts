import { createWaypointServer } from '@reduxjs/waypoint-server'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { createBuilder } from 'vite'

test('the built blog', async (t) => {
  const root = await mkdtemp(join(tmpdir(), 'waypoint-blog-'))
  t.after(() => rm(root, { recursive: true, force: true }))

  // Build against an isolated directory so this test never publishes a fixture or depends on existing posts.
  const blog = join(root, 'blog')
  await mkdir(blog)
  await writeFile(join(blog, 'README.md'), 'Authoring instructions without front matter')
  await writeFile(join(blog, 'older.md'), '---\ntitle: Older\npublishedAt: 2025-01-02T01:00:00+04:00\n---')
  await writeFile(join(blog, 'same-time.md'), '---\ntitle: Same time\npublishedAt: 2025-01-02T02:00:00Z\n---')
  await writeFile(
    join(blog, 'books.md'),
    `---
title: Books
description: A reading list
author: Sam Reader
publishedAt: 2025-01-01T21:00:00-05:00
---
## Chapter one

A **good** book.

The chapter covers \`"use client"\` and \`"use server"\`.
`,
  )

  const builder = await createBuilder({
    configLoader: 'runner',
    logLevel: 'error',
    resolve: { alias: { '@blog': blog } },
    build: { outDir: join(root, 'dist') },
    define: { 'import.meta.env.WAYPOINT_PREVIEW': true },
  })
  await builder.buildApp()
  await rm(blog, { recursive: true })

  const server = await createWaypointServer(root)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server[Symbol.asyncDispose]())

  const address = server.address()
  assert.ok(address && typeof address !== 'string')
  const baseURL = `http://127.0.0.1:${address.port}`

  await t.test('an article becomes available at its scheduled instant in the same server process', async (t) => {
    let now = Date.parse('2024-12-31T00:00:00Z')
    t.mock.method(Date, 'now', () => now)

    const empty = await fetch(baseURL + '/blog')
    assert.match(await empty.text(), /There are no posts yet/)

    const publication = Date.parse('2025-01-02T02:00:00Z')
    now = publication - 1
    const before = await fetch(baseURL + '/blog')
    const index = await before.text()
    assert.match(index, /Older/)
    assert.doesNotMatch(index, /Books|Same time|Chapter one/)

    const scheduled = await fetch(baseURL + '/blog/books')
    assert.equal(scheduled.status, 404)
    assert.doesNotMatch(await scheduled.text(), /Books|Chapter one/)

    now = publication
    const published = await fetch(baseURL + '/blog')
    const listing = await published.text()
    assert.match(listing, /Books.*Same time.*Older/s)
    assert.doesNotMatch(listing, /Chapter one|Sam Reader|A <strong>good/)

    const article = await fetch(baseURL + '/blog/books')
    assert.equal(article.status, 200)
    const html = (await article.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    assert.match(html, /<h1>Books<\/h1>/)
    assert.match(html, /January 1, 2025/)
    assert.match(html, /<h2>Chapter one<\/h2>/)
    assert.match(html, /A <strong>good<\/strong> book/)
    assert.ok(
      html.includes('The chapter covers <code>&quot;use client&quot;</code> and <code>&quot;use server&quot;</code>.'),
    )
    assert.match(html, /<link rel="canonical" href="https:\/\/waypoint\.reduxjs\.org\/blog\/books"/)
    assert.match(html, /<meta name="robots" content="noindex"/)
    assert.match(html, /<meta property="og:type" content="article"/)
    assert.match(html, /<meta property="article:author" content="Sam Reader"/)
    assert.match(html, /<meta property="article:published_time" content="2025-01-01T21:00:00-05:00"/)
    assert.match(html, /<meta name="twitter:description" content="A reading list"/)
  })

  await t.test('the homepage, newest-first index and post share a document and theme', async (t) => {
    const browser = await chromium.launch({ channel: 'chrome' })
    t.after(() => browser.close())
    const page = await browser.newPage({ baseURL, viewport: { width: 390, height: 844 } })

    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))

    const documents: string[] = []
    page.on('request', (request) => {
      if (request.isNavigationRequest()) documents.push(request.url())
    })

    const sockets = new Set<string>()
    page.on('websocket', (socket) => sockets.add(socket.url()))

    const home = await page.goto('/')
    assert.ok(home)
    const html = (await home.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    assert.match(html, /<meta name="robots" content="noindex"/)
    assert.match(html, /<table aria-label="Live cursor state"/)

    // The preview uses its own origin. This standalone Node server has no cursor room.
    await page.getByText('Connection lost. Trying again…').waitFor()
    await page.getByRole('button', { name: 'Stop sharing' }).click()
    assert.deepEqual([...sockets], [`ws://127.0.0.1:${address.port}/cursors/home`])

    await page.getByLabel('Color theme').selectOption('dark')
    await page.locator('html[data-theme="dark"]').waitFor()

    await page.getByRole('link', { name: 'Blog', exact: true }).click()
    await page.waitForURL('/blog')
    assert.deepEqual(await page.locator('main h2').allTextContents(), ['Books', 'Same time', 'Older'])

    await page.getByRole('link', { name: 'Books' }).click()
    await page.waitForURL('/blog/books')
    assert.equal(await page.title(), 'Books | Redux Waypoint')
    assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark')

    await page.getByRole('link', { name: 'Back to the blog' }).click()
    await page.waitForURL('/blog')

    await page.locator('header').getByRole('link', { name: 'Redux Waypoint' }).click()
    await page.waitForURL('/')
    await page.getByRole('button', { name: 'Share my cursor' }).waitFor()
    assert.deepEqual(documents, [baseURL + '/'])
    assert.deepEqual(errors, [])
  })
})

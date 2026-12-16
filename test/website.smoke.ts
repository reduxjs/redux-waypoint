import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import { withBuiltExample } from './with-waypoint-server.ts'

const app = new URL('../website/app/', import.meta.url)
const docs = new URL('../website/docs/dist/', import.meta.url)

test('the homepage serves its content and theme, and the docs link back to it', async () => {
  await withBuiltExample(app, async (origin) => {
    const response = await fetch(origin, { headers: { cookie: 'waypoint-theme=dark' } })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('vary') ?? '', /cookie/i)

    // Inline Flight data can contain the same text even when the HTML is missing.
    const html = (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    assert.match(html, /<html [^>]*data-theme="dark"/)
    assert.match(html, /Full-stack React, powered by Redux/)
    assert.equal(html.match(/<pre\b/g)?.length, 3)
    assert.match(html, /--shiki-light/)
    assert.match(html, /--shiki-dark/)
    assert.doesNotMatch(html, /localhost:4321|declare function/)

    const logo = await fetch(new URL('/redux-waypoint-compass.svg', origin))
    assert.equal(await logo.text(), await readFile(new URL('../shared/public/redux-waypoint-compass.svg', app), 'utf8'))

    const links = new Set<string>()
    for (const [, href] of html.matchAll(/href="(\/docs\/[^"]*)"/g)) {
      if (href) links.add(href)
    }
    assert.ok(links.has('/docs/tutorial/'))

    for (const href of links) {
      const { pathname, hash } = new URL(href, origin)
      const page = new URL(pathname.slice('/docs/'.length) + 'index.html', docs)
      const content = await readFile(page, 'utf8')
      const titleLink = content.match(/<a\b[^>]*class="site-title\b[^>]*>/)?.[0]
      assert.ok(titleLink?.includes('href="/"'), `Expected the site title on ${pathname} to link to the homepage`)

      if (hash) assert.ok(content.includes(`id="${hash.slice(1)}"`), href)
    }

    const invalid = await fetch(origin, { headers: { cookie: 'waypoint-theme=unknown' } })
    assert.match(await invalid.text(), /<html [^>]*data-theme="system"/)
  })
})

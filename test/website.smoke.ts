import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'

import { withBuiltExample } from './with-waypoint-server.ts'

const app = new URL('../website/app/', import.meta.url)
const docs = new URL('../website/docs/dist/', import.meta.url)
const site = 'https://waypoint.reduxjs.org'
const image = '/redux-waypoint.png'

/** Check what a crawler sees in the initial response, before any client code runs. */
function checkMetadata(html: string, url: string) {
  const head = html.match(/<head>([\s\S]*?)<\/head>/)?.[1]
  assert.ok(head, url)
  assert.ok(head.includes(`<link rel="canonical" href="${url}"`), url)

  const tags = new Map<string, string>()
  for (const [, key, content] of head.matchAll(/<meta (?:property|name)="([^"]+)" content="([^"]+)"/g)) {
    if (!key || !content || !/^(og:|twitter:|description$|robots$)/.test(key)) continue
    assert.ok(!tags.has(key), `Duplicate ${key} on ${url}`)
    tags.set(key, content)
  }

  const description = tags.get('description')
  assert.ok(description, url)
  assert.equal(tags.get('og:url'), url)
  assert.equal(tags.get('og:site_name'), 'Redux Waypoint')
  assert.ok(tags.get('og:title'), url)
  assert.equal(tags.get('og:description'), description)
  assert.equal(tags.get('og:image'), site + image)
  assert.ok(tags.get('og:image:alt'), url)
  assert.equal(tags.get('twitter:card'), 'summary_large_image')
  assert.equal(tags.get('twitter:title'), tags.get('og:title'))
  assert.equal(tags.get('twitter:description'), description)
  assert.equal(tags.get('twitter:image'), site + image)
  assert.equal(tags.get('twitter:image:alt'), tags.get('og:image:alt'))
  assert.equal(tags.get('robots'), process.env.WAYPOINT_PREVIEW === 'true' ? 'noindex' : 'max-image-preview:large')

  return description
}

test('the docs sitemap lists canonical pages with distinct descriptions', async () => {
  const index = await readFile(new URL('sitemap-index.xml', docs), 'utf8')
  assert.ok(index.includes(`<loc>${site}/docs/sitemap-0.xml</loc>`))

  const sitemap = await readFile(new URL('sitemap-0.xml', docs), 'utf8')
  const descriptions = new Set<string>()
  assert.ok(sitemap.includes(`<loc>${site}/docs/guides/</loc>`))

  for (const [, url] of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    assert.ok(url && url.startsWith(`${site}/docs/`))
    const file = new URL(url.slice(`${site}/docs/`.length) + 'index.html', docs)
    const description = checkMetadata(await readFile(file, 'utf8'), url)
    assert.ok(!descriptions.has(description), `Duplicate description on ${url}`)
    descriptions.add(description)
  }
})

test('the homepage serves its content and theme, and the docs link back to it', async () => {
  await withBuiltExample(app, async (origin) => {
    const response = await fetch(origin, { headers: { cookie: 'waypoint-theme=dark' } })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('vary') ?? '', /cookie/i)

    // Inline Flight data can contain the same text even when the HTML is missing.
    const html = (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    checkMetadata(html, `${site}/`)
    assert.match(html, /<html [^>]*data-theme="dark"/)
    assert.match(html, /Full-stack React, powered by Redux/)
    assert.equal(html.match(/<pre\b/g)?.length, 4)
    assert.match(html, /--shiki-light/)
    assert.match(html, /--shiki-dark/)
    assert.doesNotMatch(html, /localhost:4321|declare function/)

    // The whole example should be readable without running the animation or hydrating React.
    const demo = html.match(/<section id="loaders">([\s\S]*?)<\/section>/)?.[1]
    assert.ok(demo)
    const [source, result] = [...demo.matchAll(/<pre\b[^>]*>([\s\S]*?)<\/pre>/g)].map(([pre]) =>
      pre.replace(/<[^>]+>/g, ''),
    )
    assert.ok(source && result)
    assert.match(source, /return \{ books: await getBooks\(\) \}/)
    assert.match(source, /data\.books\.map/)
    assert.match(source, /\{book\.title\}/)
    assert.doesNotMatch(source, /RouteProps/)

    const books = [
      { id: 1, title: 'Eversion' },
      { id: 2, title: 'Chasm City' },
      { id: 3, title: 'Revelation Space' },
    ]
    assert.deepEqual(JSON.parse(result), { books })
    const titles = [...demo.matchAll(/<li>(.*?)<\/li>/gs)].map(([row]) => row.replace(/<[^>]+>/g, ''))
    assert.deepEqual(
      titles,
      books.map((book) => book.title),
    )

    const logo = await fetch(new URL('/redux-waypoint-compass.svg', origin))
    assert.equal(await logo.text(), await readFile(new URL('../shared/public/redux-waypoint-compass.svg', app), 'utf8'))

    const robots = await fetch(new URL('/robots.txt', origin))
    assert.ok((await robots.text()).includes(`Sitemap: ${site}/docs/sitemap-index.xml`))

    const card = await fetch(new URL(image, origin))
    assert.equal(card.status, 200)
    assert.equal(card.headers.get('content-type'), 'image/png')

    // The PNG header stores width and height as consecutive big-endian integers.
    const png = Buffer.from(await card.arrayBuffer())
    assert.equal(png.readUInt32BE(16), 1200)
    assert.equal(png.readUInt32BE(20), 630)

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

import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { access, readFile } from 'node:fs/promises'
import { test } from 'node:test'

import { withExpectedServerErrors } from './fixture-server-errors.ts'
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
  const noIndex = process.env.WAYPOINT_PREVIEW === 'true' || url.startsWith(`${site}/docs/next/`)
  assert.equal(tags.get('robots'), noIndex ? 'noindex' : 'max-image-preview:large', url)

  return description
}

/** Check the examples before React hydrates them or independently loads any reviews. */
function checkExamples(html: string) {
  const books = [
    { id: 1, title: 'Eversion' },
    { id: 2, title: 'Chasm City' },
    { id: 3, title: 'Revelation Space' },
  ]

  function walkthrough(id: string) {
    const section = html.split(`<section id="${id}">`)[1]?.split('</section>')[0]
    assert.ok(section, id)
    const [source, result] = [...section.matchAll(/<pre\b[^>]*>[\s\S]*?<\/pre>/g)].map(([pre]) =>
      pre.replace(/<[^>]+>/g, ''),
    )
    assert.ok(source && result, id)
    assert.match(source, /data\.books\.map/)
    assert.match(source, /: Route\.Props/)
    assert.deepEqual(JSON.parse(result), { books })

    const titles = [...section.matchAll(/<span class="book">([\s\S]*?)<\/span>/g)].map(([row]) =>
      row.replace(/<[^>]+>/g, ''),
    )
    assert.deepEqual(
      titles,
      books.map((book) => book.title),
    )
    const marker = section.match(/<marker id="([^"]+)"/)?.[1]
    assert.ok(marker && section.includes(`url(#${marker})`), id)
    return { source, section, marker }
  }

  const loader = walkthrough('loaders')
  assert.match(loader.source, /return \{ books: await getBooks\(\) \}/)
  assert.match(loader.source, /\{book\.title\}/)

  const actions = walkthrough('actions')
  assert.notEqual(actions.marker, loader.marker)
  assert.match(actions.source, /return \{ books: await getUnreadBooks\(\) \}/)
  assert.match(actions.source, /return markBookAsRead\(input\.id\)/)
  assert.match(actions.source, /action=\{actions\.markRead\}/)
  assert.match(actions.source, /type="hidden" name="id" value=\{id\}/)
  assert.doesNotMatch(actions.section, /<form\b/)
  for (const { id, title } of books) {
    assert.ok(actions.section.includes(`data-book="${id}"`))
    assert.ok(actions.section.includes(`aria-label="Mark ${title} as read"`))
  }

  const rendering = html.split('<section id="rendering">')[1]?.split('</section>')[0]
  assert.ok(rendering)
  const text = rendering.replace(/<[^>]+>/g, '')
  assert.match(text, /Reviews bookId=\{book\.id\} delay=\{delay\}/)
  assert.match(text, /async function getReviews\(bookId, delay\)/)
  assert.match(text, /await sleep\(delay\)/)
  assert.match(text, /return reviews\.get\(bookId\)/)
  assert.match(text, /return \{ reviews: getReviews\(bookId, delay\) \}/)
  assert.match(text, /export function Pending\(\)/)
  assert.match(text, /reviews=\{data.reviews\}/)
  assert.match(text, /export type Inputs = \{ bookId: number/)
  assert.match(text, /Component\.LoaderArgs/)
  assert.match(text, /Component\.Props/)
  assert.doesNotMatch(text, /ReviewsSlot/)
  assert.match(rendering, /<h3>Chasm City<\/h3>/)
  assert.match(rendering, /Alastair Reynolds/)
  assert.match(rendering, /Save to list/)
  assert.match(rendering, /<figcaption>.*Live demo on a Waypoint server.*<\/figcaption>/s)
  assert.match(rendering, /role="status">Ready to load reviews/)
  assert.match(rendering, /Server delay/)
  assert.match(rendering, /Reload reviews/)
  const choices = rendering.match(/<input [^>]*type="radio"[^>]*>/g) ?? []
  assert.deepEqual(
    choices.map((input) => input.match(/value="(\d+)"/)?.[1]),
    ['0', '1000', '3000', '5000'],
  )
  assert.deepEqual(
    choices.filter((input) => input.includes('checked=')),
    [choices[2]],
  )
  assert.doesNotMatch(rendering, /class="review-list"|class="playback"/)

  const redux = html.split('<section id="redux">')[1]?.split('</section>')[0]
  assert.ok(redux)
  const registration = redux.match(/<pre\b[^>]*>([\s\S]*?)<\/pre>/)?.[1]?.replace(/<[^>]+>/g, '')
  assert.ok(registration)
  assert.match(registration, /defineStore\(\{/)
  assert.match(registration, /cursors: cursors\.reducer/)
  assert.match(redux, /<table aria-label="Live cursor state">/)
  assert.doesNotMatch(redux, /data-visitor/)
}

test('the reviews loader accepts only the offered delays, even on direct requests', async () => {
  const file = 'components/rendering/Reviews.tsx'
  const environment = withExpectedServerErrors({}, [[`Component "${file}" failed.`, 'Unsupported review delay']])

  await withBuiltExample(
    app,
    async (origin) => {
      async function requestReviews(delay: number | string) {
        const response = await fetch(origin, {
          headers: {
            Accept: 'text/x-component',
            'X-Waypoint-Component': encodeURIComponent(file),
            'X-Waypoint-Component-Props': encodeURIComponent(JSON.stringify({ bookId: 2, delay, run: 0 })),
          },
        })
        assert.equal(response.status, 200)
        assert.match(response.headers.get('content-type') ?? '', /text\/x-component/)
        return response.text()
      }

      const content = await requestReviews(0)
      assert.match(content, /Mira Chen/)
      assert.match(content, /Sam Ortiz/)
      assert.doesNotMatch(content, /Full-stack React|<html/)

      // A rejected promise is handled by the local error boundary in the component stream.
      for (const delay of [37, '1000']) {
        const failure = await requestReviews(delay)
        assert.doesNotMatch(failure, /Mira Chen|Sam Ortiz/)
      }
    },
    environment,
  )
})

test('the homepage can refresh while the demo shows reviews', async () => {
  await withBuiltExample(app, async (origin) => {
    const props = JSON.stringify({ bookId: 2, delay: 0, run: 0 })
    const shown = [['components/rendering/Reviews.tsx', props]]
    const response = await fetch(origin, {
      headers: {
        Accept: 'text/x-component',
        'X-Waypoint-Revalidate': '1',
        'X-Waypoint-Refresh-Components': encodeURIComponent(JSON.stringify(shown)),
      },
    })
    const flight = await response.text()

    // The loader can succeed even when rendering fails. Only a successful refresh sends a state checkpoint.
    assert.match(flight, /Mira Chen/)
    const checkpoint = flight.match(/^\w+:(\{"state":.*\})$/m)?.[1]
    assert.ok(checkpoint, 'Expected a refresh checkpoint')
    const { state } = JSON.parse(checkpoint)
    assert.ok(state.waypoint)
    assert.deepEqual(state.cursors, { status: 'off', id: null, byId: {} })
  })
})

test('the docs sitemap lists only Latest pages with distinct descriptions', async () => {
  const index = await readFile(new URL('sitemap-index.xml', docs), 'utf8')
  assert.ok(index.includes(`<loc>${site}/docs/sitemap-0.xml</loc>`))

  const sitemap = await readFile(new URL('sitemap-0.xml', docs), 'utf8')
  const descriptions = new Set<string>()
  assert.ok(sitemap.includes(`<loc>${site}/docs/guides/</loc>`))
  assert.doesNotMatch(sitemap, /\/docs\/next\//)

  for (const [, url] of sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)) {
    assert.ok(url && url.startsWith(`${site}/docs/`))
    const file = new URL(url.slice(`${site}/docs/`.length) + 'index.html', docs)
    const description = checkMetadata(await readFile(file, 'utf8'), url)
    assert.ok(!descriptions.has(description), `Duplicate description on ${url}`)
    descriptions.add(description)
  }
})

for (const base of ['/docs/', '/docs/next/']) {
  const root = new URL(base.slice('/docs/'.length), docs)
  const next = base === '/docs/next/'

  test(`${base} keeps redirects, navigation and downloads within the selected version`, async () => {
    for (const redirect of ['index.html', 'getting-started/index.html']) {
      const html = await readFile(new URL(redirect, root), 'utf8')
      assert.ok(html.includes(`content="0;url=${base}getting-started/introduction/"`))
    }

    const page = await readFile(new URL('tutorial/getting-started/index.html', root), 'utf8')
    checkMetadata(page, `${site}${base}tutorial/getting-started/`)
    assert.ok(page.includes('rel="sitemap" href="/docs/sitemap-index.xml"'))
    assert.ok(page.includes(`href="${base}downloads/waypoint-outfitters.zip"`))
    assert.ok(page.includes(`href="${base}tutorial/" rel="prev"`))
    assert.ok(page.includes(`href="${base}tutorial/routes-and-navigation/" rel="next"`))

    const sidebar = page.match(/<nav class="sidebar\b[^>]*>(.*?)<\/nav>/s)?.[1]
    assert.ok(sidebar)
    assert.ok(sidebar.includes(`href="${base}guides/routing/"`))
    for (const [, href] of sidebar.matchAll(/href="(\/docs\/[^"]+)"/g)) {
      assert.ok(href)
      assert.equal(href.startsWith('/docs/next/'), next, href)
      await access(new URL(href.slice(base.length) + 'index.html', root))
    }
  })

  test(`${base} offers both versions, release notes and matching example sources`, async () => {
    const page = await readFile(new URL('examples/index.html', root), 'utf8')
    const header = page.match(/<header\b[^>]*>(.*?)<\/header>/s)?.[1]
    assert.ok(header)

    const tag = header.match(/(v\d+\.\d+\.\d+) \(Latest\)/)?.[1]
    assert.ok(tag)
    const repository = 'https://github.com/reduxjs/redux-waypoint'
    assert.ok(header.includes(`href="${repository}/releases/tag/${tag}"`))
    const ref = next ? execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim() : tag
    assert.ok(page.includes(`href="${repository}/blob/${ref}/examples/`))

    const options = [...header.matchAll(/<a [^>]*href="(\/docs\/[^"]+)"[^>]*>/g)]
    assert.deepEqual(
      options.map(([, href]) => href),
      ['/docs/examples/', '/docs/next/examples/'],
    )
    for (const [link, href] of options) assert.equal(link.includes('aria-current="page"'), href === base + 'examples/')

    const banner = page.match(/<div class="sl-banner"[^>]*>(.*?)<\/div>/s)?.[1]
    assert.equal(Boolean(banner), next)
    if (next) assert.match(banner ?? '', /href="\/docs\/(?!next\/)/)
  })
}

test('the homepage serves its content and theme, and the docs link back to it', async () => {
  await withBuiltExample(app, async (origin) => {
    const response = await fetch(origin, { headers: { cookie: 'waypoint-theme=dark' } })
    assert.equal(response.status, 200)
    assert.match(response.headers.get('vary') ?? '', /cookie/i)

    // Inline Flight data can contain the same text even when the HTML is missing.
    const document = await response.text()
    assert.doesNotMatch(document, /Mira Chen|Sam Ortiz/)
    const html = document.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    checkMetadata(html, `${site}/`)
    assert.match(html, /<a href="\/blog">Blog<\/a>/)
    assert.match(html, /<html [^>]*data-theme="dark"/)
    assert.match(html, /Full-stack React, powered by Redux/)
    assert.equal(html.match(/<pre\b/g)?.length, 9)
    assert.match(html, /--shiki-light/)
    assert.match(html, /--shiki-dark/)
    assert.doesNotMatch(html, /localhost:4321|declare function/)

    checkExamples(html)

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
      assert.ok(!href.startsWith('/docs/next/'), href)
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

test('the blog serves its metadata, shared navigation and a 404 for missing posts', async () => {
  await withBuiltExample(app, async (origin) => {
    const response = await fetch(origin + '/blog', { headers: { cookie: 'waypoint-theme=light' } })
    assert.equal(response.status, 200)

    const html = (await response.text()).replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
    checkMetadata(html, `${site}/blog`)
    assert.match(html, /<html [^>]*data-theme="light"/)
    assert.match(html, /<h1[^>]*>Blog<\/h1>/)
    assert.match(html, /<a class="wordmark" href="\/"/)
    assert.match(html, /<a href="\/docs\/getting-started\/introduction\/">Docs<\/a>/)

    // README.md is an authoring guide and can never be a post.
    const missing = await fetch(origin + '/blog/README')
    assert.equal(missing.status, 404)
    assert.match(await missing.text(), /<h1>Post not found<\/h1>/)
  })
})

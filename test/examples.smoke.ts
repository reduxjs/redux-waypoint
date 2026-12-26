import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

import { starter } from '../examples/storefront/checkpoints/create.ts'
import { withBuiltExample } from './with-waypoint-server.ts'

const examples = new URL('../examples/', import.meta.url)

type Destination = {
  /** What the page shows working, for the test's name. */
  shows: string
  path: string
  headers?: (origin: string) => Promise<Record<string, string>>
  /** Visible content that identifies the page in the rendered document. */
  content: string
  /** A static client view's text lives in its JS bundle. Flight sends the route reference instead. */
  flightContent?: string
  /** Sample data that only the server has. No script that the browser loads contains it. */
  serverOnly?: string
}

/** One page for each example where its concept is at work, and content that appears only when it worked. */
const destinations: Record<string, Destination> = {
  storefront: { shows: 'the Waypoint Outfitters homepage', ...starter, flightContent: './routes/home.tsx' },
  basic: { shows: 'loaded and selected todos', path: '/', content: 'Add a todo of your own' },
  'file-routing': {
    shows: 'a book from a dynamic file route',
    path: '/books/the-guns-of-august',
    content: 'The first month of the First World War',
  },
  rsc: {
    shows: 'an article rendered by a Server Component',
    path: '/articles/server-components',
    // The stored body breaks this sentence across lines. Only the server-only component joins it.
    content: 'the modules it imports and the data it reads stay behind.',
  },
  streaming: {
    shows: 'a project with its deferred activity',
    path: '/projects/atlas',
    content: 'Priya merged the search redesign.',
  },
  'ancestor-data': {
    shows: 'an index route reading its project’s data',
    path: '/projects/community-garden',
    content: 'Turn the empty lot on Elm Street into raised beds that anyone on the block can tend.',
  },
  'managed-components': {
    shows: 'product cards loaded by their own loaders',
    path: '/?products=coffee-maker,blender',
    content: '12 cups',
    serverOnly: '2 slices',
  },
  middleware: {
    shows: 'a note its signed-in owner can read',
    path: '/notes/1',
    headers: signInToNotebook,
    serverOnly: 'demo-session',
    content: 'The engine could weave algebraic patterns.',
  },
  forms: { shows: 'a contact’s edit form', path: '/contacts/3', content: 'katherine@example.com' },
  'rtk-query': { shows: 'a forecast loaded through RTK Query', path: '/cities/oslo', content: 'Clear and cold' },
  'activity-feed': {
    shows: 'the first page of an infinite query',
    path: '/projects/atlas',
    content: 'Shipped the faster query.',
  },
}

const names = readdirSync(examples, { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && existsSync(new URL(`${entry.name}/package.json`, examples)))
  .map((entry) => entry.name)

test('every example has a destination', () => {
  assert.deepEqual(Object.keys(destinations).sort(), names.sort())
})

for (const [name, destination] of Object.entries(destinations)) {
  const { shows, path, content, flightContent = content, serverOnly } = destination

  test(`the built ${name} example serves ${shows} through waypoint-server`, async () => {
    const application = new URL(`${name}/`, examples)
    assert.ok(existsSync(new URL('dist/server.mjs', application)), `Build ${name} first with pnpm build`)

    await withBuiltExample(application, async (origin) => {
      const url = new URL(path, origin)
      const headers = (await destination.headers?.(origin)) ?? {}

      // The destination answers itself. A redirect, such as to sign in, isn't the page under test.
      const document = await fetch(url, { headers, redirect: 'manual', signal: AbortSignal.timeout(10_000) })

      assert.equal(document.status, 200)
      assert.match(document.headers.get('content-type') ?? '', /^text\/html\b/i)

      const html = await document.text()
      assert.match(html, /^<!doctype html>/i)
      assert.match(html, /<title>[^<]+<\/title>/)
      assert.match(html, /<\/html>\s*$/i)

      // The document also inlines the Flight payload in scripts. Only the rendered markup shows the content.
      const markup = html.replace(/<script\b[^]*?<\/script>/gi, '')
      assert.ok(markup.includes(content), `The document should show "${content}"`)

      // A client navigation to the same page asks for Flight instead of HTML.
      const navigation = await fetch(url, {
        headers: { ...headers, Accept: 'text/x-component' },
        redirect: 'manual',
        signal: AbortSignal.timeout(10_000),
      })

      assert.equal(navigation.status, 200)
      assert.match(navigation.headers.get('content-type') ?? '', /^text\/x-component\b/i)
      assert.ok((await navigation.text()).includes(flightContent), `The Flight response should send "${flightContent}"`)
    })

    if (!serverOnly) return

    const client = new URL('dist/client/', application)
    for (const file of readdirSync(client, { recursive: true, encoding: 'utf8' })) {
      if (!file.endsWith('.js')) continue

      assert.ok(!readFileSync(new URL(file, client), 'utf8').includes(serverOnly), `${file} has "${serverOnly}"`)
    }
  })
}

for (const [name, path, message] of [
  ['basic', '/todos/missing', 'no todo here'],
  ['forms', '/contacts/missing', 'no contact here'],
  ['rsc', '/articles/missing', 'no article here'],
  ['rtk-query', '/cities/missing', 'no forecast for this city'],
  ['ancestor-data', '/projects/missing/tasks', 'no project named'],
  ['file-routing', '/books/missing', 'no book with that ID'],
] as const) {
  test(`the ${name} example renders a missing record in its layout with status 404`, async () => {
    await withBuiltExample(new URL(`${name}/`, examples), async (origin) => {
      const url = new URL(path, origin)
      const document = await fetch(url)
      assert.equal(document.status, 404)
      const markup = (await document.text()).replace(/<script\b[^]*?<\/script>/gi, '')
      assert.match(markup, /<title>[^<]+<\/title>/)
      assert.ok(markup.includes(message), markup)

      const head = await fetch(url, { method: 'HEAD' })
      assert.equal(head.status, 404)
      assert.equal(await head.text(), '')
    })
  })
}

test('the activity API serves JSON and preserves the status and headers for HEAD', async () => {
  await withBuiltExample(new URL('activity-feed/', examples), async (origin) => {
    // As with URLSearchParams.get(), the first value wins when a query field repeats.
    for (const [path, status, body] of [
      ['/api/projects/atlas/activity?page=3&page=0', 200, { items: [], hasMore: false }],
      ['/api/projects/missing/activity', 404, { message: 'Unknown project' }],
      ['/api/authors?ids=ada&ids=alan', 200, [{ id: 'ada', name: 'Ada Lovelace' }]],
      ['/api/missing', 404, { message: 'Not found' }],
    ] as const) {
      const url = new URL(path, origin)
      const get = await fetch(url)
      assert.equal(get.status, status)
      assert.equal(get.headers.get('Content-Type'), 'application/json')
      assert.deepEqual(await get.json(), body)

      const head = await fetch(url, { method: 'HEAD' })
      assert.equal(head.status, get.status)
      assert.equal(head.headers.get('Content-Type'), get.headers.get('Content-Type'))
      assert.equal(await head.text(), '')
    }
  })
})

test('the book catalog applies its own defaults and rejects unsupported filters and IDs', async () => {
  await withBuiltExample(new URL('file-routing/', examples), async (origin) => {
    const page = await fetch(new URL('/books', origin))
    const html = (await page.text()).replace(/<script\b[^]*?<\/script>|<!--[^]*?-->/gi, '')

    assert.equal(page.status, 200)
    assert.match(html, /Showing every genre, sorted by title/)

    for (const path of ['/books?sort=price', '/books?genre=history&genre=fiction', '/books/Bad_ID']) {
      const response = await fetch(new URL(path, origin))
      assert.equal(response.status, 400, path)
      await response.body?.cancel()
    }
  })
})

async function signInToNotebook(origin: string) {
  const url = new URL('/sign-in', origin)
  const html = await (await fetch(url)).text()
  const field = /name="(\$waypoint-action:[^"]+:signIn)"/.exec(html)?.[1]
  assert.ok(field)

  const answer = await fetch(url, {
    method: 'POST',
    headers: { Origin: origin },
    body: new URLSearchParams({ [field]: '', user: 'ada' }),
    redirect: 'manual',
  })
  assert.equal(answer.status, 303)

  const [cookie] = answer.headers.getSetCookie()
  assert.ok(cookie)
  assert.match(cookie, /^demo-session=[\da-f-]{36}; Max-Age=604800; Path=\/; HttpOnly; SameSite=Lax$/)
  return { Cookie: cookie.split(';')[0]! }
}

test('only the notebook’s live lookup key opens a private note', async () => {
  await withBuiltExample(new URL('middleware/', examples), async (origin) => {
    const note = new URL('/notes/1', origin)
    const headers = await signInToNotebook(origin)
    const page = await fetch(note, { headers })
    const html = await page.text()
    assert.equal(page.status, 200)
    assert.ok(!html.includes(headers.Cookie.slice('demo-session='.length)))
    assert.ok(page.headers.getSetCookie()[0]?.startsWith(headers.Cookie + ';'))

    const field = /name="(\$waypoint-action:[^"]+:signOut)"/.exec(html)?.[1]
    assert.ok(field)
    const answer = await fetch(note, {
      method: 'POST',
      headers: { ...headers, Origin: origin },
      body: new URLSearchParams({ [field]: '' }),
      redirect: 'manual',
    })
    assert.equal(answer.status, 303)
    assert.deepEqual(answer.headers.getSetCookie(), [
      'demo-session=; Max-Age=0; Path=/; Expires=Thu, 01 Jan 1970 00:00:00 GMT; HttpOnly; SameSite=Lax',
    ])

    for (const Cookie of [headers.Cookie, 'demo-session=ada']) {
      const denied = await fetch(note, { headers: { Cookie }, redirect: 'manual' })
      assert.equal(denied.status, 303)
      assert.match(denied.headers.get('Location') ?? '', /^\/sign-in\?/)
    }
  })
})

test('sign-in accepts a single return address on the same site', async () => {
  await withBuiltExample(new URL('middleware/', examples), async (origin) => {
    const options = { headers: await signInToNotebook(origin), redirect: 'manual' } as const

    for (const [next, expected] of [
      ['/notes/1?view=full', '/notes/1?view=full'],
      ['//elsewhere.example/path', '/notes'],
      ['https://elsewhere.example/path', '/notes'],
    ] as const) {
      const url = new URL('/sign-in', origin)
      url.searchParams.set('next', next)
      const response = await fetch(url, options)

      assert.equal(response.status, 303)
      assert.equal(response.headers.get('Location'), new URL(expected, origin).href)
    }

    const repeated = await fetch(new URL('/sign-in?next=/notes/1&next=/notes/2', origin), options)
    assert.equal(repeated.status, 400)
    assert.equal(repeated.headers.has('Location'), false)
    await repeated.body?.cancel()
  })
})

test('the contact action checks submitted fields before changing a contact', async () => {
  await withBuiltExample(new URL('forms/', examples), async (origin) => {
    const url = new URL('/contacts/3', origin)
    const html = await (await fetch(url)).text()
    const identity = /name="\$waypoint-action:([^"]+:save)"/.exec(html)?.[1]
    assert.ok(identity)

    function save(email: string | string[]) {
      return fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Waypoint-Action': identity, 'Sec-Fetch-Site': 'same-origin' },
        body: JSON.stringify({ name: '  Updated name  ', email, phone: '' }),
      })
    }

    const invalid = await save(['first@example.com', 'second@example.com'])
    assert.equal(invalid.status, 422)
    assert.equal(invalid.headers.get('X-Waypoint-Action-Result'), 'invalid')
    assert.deepEqual(await invalid.json(), { issues: [{ path: ['email'], message: 'Enter a valid email address.' }] })
    assert.doesNotMatch(await (await fetch(url)).text(), /Updated name/)

    const saved = await save('updated@example.com')
    assert.equal(saved.status, 200)
    assert.equal(saved.headers.get('X-Waypoint-Action-Result'), 'success')
    await saved.body?.cancel()
    assert.match(await (await fetch(url)).text(), /value="Updated name"/)
  })
})

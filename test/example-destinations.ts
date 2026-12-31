import assert from 'node:assert/strict'

import { starter } from '../examples/storefront/checkpoints/create.ts'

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
export const destinations: Record<string, Destination> = {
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
    serverOnly: 'Ada Lovelace',
  },
}

export async function checkDestination(origin: string, destination: Destination) {
  const { path, content, flightContent = content } = destination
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
}

export async function signInToNotebook(origin: string) {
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

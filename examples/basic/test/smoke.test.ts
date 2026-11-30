import assert from 'node:assert/strict'
import { findPackageJSON } from 'node:module'
import { test } from 'node:test'

import { withWaypointServer } from '../../../test/with-waypoint-server.ts'

test('waypoint-server serves the built application handler over HTTP', async () => {
  const manifestPath = findPackageJSON('@reduxjs/waypoint-server', import.meta.url)
  assert.ok(manifestPath, 'The example needs @reduxjs/waypoint-server installed')

  await withWaypointServer(manifestPath, new URL('../', import.meta.url), async (origin) => {
    async function getDocument(path: string, status: number): Promise<string> {
      const response = await fetch(new URL(path, origin), { signal: AbortSignal.timeout(5_000) })
      assert.equal(response.status, status, path)
      assert.match(response.headers.get('content-type') ?? '', /^text\/html\b/i)
      const html = await response.text()
      assert.match(html, /^<!doctype html>/i)
      return html
    }

    const home = await getDocument('/', 200)
    assert.match(home, /<h1>Redux Waypoint 🧭<\/h1>/)
    assert.match(home, /href="\/projects"/)

    const alphabetical = await getDocument('/projects?sort=name', 200)
    assert.match(alphabetical, /Coffee map<\/a>.*Trail atlas<\/a>/s)

    const project = await getDocument('/projects/42', 200)
    assert.match(project, /Trail atlas<\/a>.*Coffee map<\/a>/s)
    assert.match(project, /<h1>Projects<\/h1>/)
    assert.match(project, /<a href="\/projects\/caf%C3%A9">Coffee map<\/a>/)
    assert.match(project, /<h2>Trail atlas<\/h2>/)
    assert.match(project, /A field guide to the local trail network\./)

    const unicodeProject = await getDocument('/projects/caf%C3%A9', 200)
    assert.match(unicodeProject, /<h2>Coffee map<\/h2>/)
    assert.match(unicodeProject, /A neighborhood directory of coffee shops\./)

    const missing = await getDocument('/missing', 404)
    assert.match(missing, /<h1>Not Found<\/h1>/)

    const head = await fetch(new URL('/projects/42', origin), { method: 'HEAD', signal: AbortSignal.timeout(5_000) })
    assert.equal(head.status, 200)
    assert.match(head.headers.get('content-type') ?? '', /^text\/html\b/i)
    assert.equal(await head.text(), '')

    const post = await fetch(new URL('/', origin), { method: 'POST', signal: AbortSignal.timeout(5_000) })
    assert.equal(post.status, 405)
    assert.equal(post.headers.get('allow'), 'GET, HEAD')
  })
})

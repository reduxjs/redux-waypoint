import assert from 'node:assert/strict'
import { test } from 'node:test'

import { withBuiltExample } from '../../../test/with-waypoint-server.ts'

test('waypoint-server serves the built application handler over HTTP', async () => {
  await withBuiltExample(new URL('../', import.meta.url), async (origin) => {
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
    assert.match(project, /<a href="\/projects\/caf%C3%A9"[^>]*>Coffee map<\/a>/)
    assert.match(project, /<h2>Trail atlas<\/h2>/)
    assert.match(project, /A field guide to the local trail network\./)

    const unicodeProject = await getDocument('/projects/caf%C3%A9', 200)

    assert.match(unicodeProject, /<h2>Coffee map<\/h2>/)
    assert.match(unicodeProject, /A neighborhood directory of coffee shops\./)

    const normalized = await getDocument('/projects/cafe%CC%81', 200)
    assert.match(normalized, /<h2>Coffee map<\/h2>/)

    const limited = await getDocument('/projects/42?limit=1', 200)
    assert.match(limited, /Trail atlas<\/a>/)
    assert.doesNotMatch(limited, /Coffee map<\/a>/)
    assert.match(limited, />Show all projects<\/a>/)

    for (const path of ['/projects/42?limit=0', '/projects/42?sort=name&sort=listed', '/projects/' + 'x'.repeat(81)]) {
      const invalid = await getDocument(path, 400)
      assert.match(invalid, /<h1>Bad Request<\/h1>/)
      const navigation = await fetch(new URL(path, origin), { headers: { Accept: 'text/x-component' } })
      assert.equal(navigation.status, 400)
      assert.equal(await navigation.text(), invalid)
    }

    const slow = await fetch(new URL('/projects/42?demo=slow&sort=name', origin), {
      signal: AbortSignal.timeout(5_000),
    })

    assert.equal(slow.status, 200)
    assert.ok(slow.body)

    const reader = slow.body.pipeThrough(new TextDecoderStream()).getReader()
    let shell = ''

    while (!shell.includes('Loading project details…')) {
      const { done, value } = await reader.read()
      assert.ok(!done, 'Expected the project pending presentation in the shell')
      shell += value
    }

    assert.match(shell, /<h1>Projects<\/h1>/)
    assert.match(shell, /Coffee map<\/a>.*Trail atlas<\/a>/s)
    assert.match(shell, /aria-label="Loading project 42"/)
    assert.doesNotMatch(shell, /<h2>Trail atlas<\/h2>/)

    let completion = ''
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) completion += chunk.value

    assert.match(completion, /<h2>Trail atlas<\/h2>.*Loading latest update….*The north loop is now on the map\./s)

    const failed = await getDocument('/projects/42?demo=error&sort=name', 200)

    assert.match(failed, /Coffee map<\/a>.*Trail atlas<\/a>.*<h2>Project unavailable<\/h2>/s)
    assert.match(failed, /aria-label="Project 42"/)
    assert.doesNotMatch(failed, /Simulated project lookup failure/)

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

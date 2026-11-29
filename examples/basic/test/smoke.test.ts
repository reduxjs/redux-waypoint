import type { Readable } from 'node:stream'

import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { readFile } from 'node:fs/promises'
import { findPackageJSON } from 'node:module'
import { dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'

async function listeningUrl(stdout: Readable): Promise<string> {
  for await (const line of createInterface({ input: stdout })) {
    const url = /^Listening at (http:\/\/127\.0\.0\.1:\d+)$/.exec(line)?.[1]
    if (url) return url
  }
  throw new Error('The example server exited before reporting its listening address.')
}

test('waypoint-server serves the built application handler over HTTP', async () => {
  // Launch the installed binary with Node directly so teardown owns the server process on every platform.
  const manifestPath = findPackageJSON('@reduxjs/waypoint-server', import.meta.url)
  assert.ok(manifestPath, 'The example needs @reduxjs/waypoint-server installed')
  const { bin } = JSON.parse(await readFile(manifestPath, 'utf8'))
  const cliPath = resolve(dirname(manifestPath), bin['waypoint-server'])

  const server = spawn(process.execPath, [cliPath], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, HOST: '127.0.0.1', PORT: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
    timeout: 30_000,
  })
  await once(server, 'spawn')
  const closed = once(server, 'close')

  try {
    const origin = await listeningUrl(server.stdout)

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

    const project = await getDocument('/projects/42', 200)
    assert.match(project, /<h1>Projects<\/h1>/)
    assert.match(project, /<h2>Project 42<\/h2>/)

    const unicodeProject = await getDocument('/projects/caf%C3%A9', 200)
    assert.match(unicodeProject, /<h2>Project café<\/h2>/)

    const missing = await getDocument('/missing', 404)
    assert.match(missing, /<h1>Not Found<\/h1>/)

    const head = await fetch(new URL('/projects/42', origin), { method: 'HEAD', signal: AbortSignal.timeout(5_000) })
    assert.equal(head.status, 200)
    assert.match(head.headers.get('content-type') ?? '', /^text\/html\b/i)
    assert.equal(await head.text(), '')

    const post = await fetch(new URL('/', origin), { method: 'POST', signal: AbortSignal.timeout(5_000) })
    assert.equal(post.status, 405)
    assert.equal(post.headers.get('allow'), 'GET, HEAD')
  } finally {
    server.kill()
    await closed
  }
})

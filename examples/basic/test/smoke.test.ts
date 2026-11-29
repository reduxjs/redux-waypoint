import assert from 'node:assert/strict'

import { spawn } from 'node:child_process'

import { once } from 'node:events'

import { createInterface } from 'node:readline'

import type { Readable } from 'node:stream'

import { test } from 'node:test'

async function listeningUrl(stdout: Readable): Promise<string> {
  for await (const line of createInterface({ input: stdout })) {
    const url = /^Listening at (http:\/\/127\.0\.0\.1:\d+)$/.exec(line)?.[1]
    if (url) return url
  }
  throw new Error('The example server exited before reporting its listening address.')
}

test('the built example serves full document requests', async () => {
  const server = spawn(process.execPath, ['dist/server.mjs'], {
    cwd: new URL('../', import.meta.url),
    env: { ...process.env, PORT: '0' },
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
  } finally {
    server.kill()
    await closed
  }
})

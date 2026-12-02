import { once } from 'node:events'
import { mkdir, mkdtemp, rm } from 'node:fs/promises'
import { createServer } from 'node:http'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder } from 'vite'
import { afterAll, beforeAll, expect, test } from 'vitest'

import { defineRoutes, index, route } from '../../waypoint/src/index'
import { deferred, readDocument } from '../../waypoint/test/helpers/async'
import { waypoint } from '../src'

let handle: (request: Request) => Promise<Response>
let directory: string

beforeAll(async () => {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  directory = await mkdtemp(join(artifacts, 'presentation-'))
  const routes = defineRoutes([
    route(':mode', './delayed-layout.tsx', [index('./delayed-index.tsx')]),
    route('quiet/:id', './quiet-layout.tsx', [index('./hidden.server.tsx')]),
  ])
  const builder = await createBuilder({
    root: fileURLToPath(new URL('./fixtures/', import.meta.url)),
    configFile: false,
    logLevel: 'silent',
    resolve: {
      alias: [
        {
          find: '@reduxjs/waypoint/internal/selection',
          replacement: fileURLToPath(new URL('../../waypoint/src/internal/selection.ts', import.meta.url)),
        },
        {
          find: '@reduxjs/waypoint/internal/navigation',
          replacement: fileURLToPath(new URL('../../waypoint/src/internal/navigation.ts', import.meta.url)),
        },
        {
          find: '@reduxjs/waypoint/internal/hydration',
          replacement: fileURLToPath(new URL('../../waypoint/src/internal/hydration.ts', import.meta.url)),
        },
        {
          find: '@reduxjs/waypoint/internal/server',
          replacement: fileURLToPath(new URL('../../waypoint/src/server/index.ts', import.meta.url)),
        },
        {
          find: '@reduxjs/waypoint',
          replacement: fileURLToPath(new URL('../../waypoint/src/index.ts', import.meta.url)),
        },
      ],
    },
    plugins: [waypoint({ routes, store: './presentation-store.ts' })],
    build: { outDir: directory },
  })
  await builder.buildApp()
  const entry = await import(pathToFileURL(join(directory, 'server.mjs')).href)
  handle = entry.default
}, 30_000)

afterAll(async () => {
  if (directory) await rm(directory, { recursive: true, force: true, maxRetries: 3 })
})

test('a ready Flight layout renders its children without showing its Pending view', async () => {
  const html = await (await handle(new Request('http://localhost/ready'))).text()
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
  expect(markup).toContain('<p>Selected 0, hook 0</p>')
  expect(markup).not.toContain('Waiting for layout data')
})

test.each([
  ['updated', '<p>Selected 1, hook 1</p>'],
  ['failed', '<p>Child unavailable</p>'],
])('checks an initially ready child again when its streamed layout reveals it (%s)', async (mode, expected) => {
  const release = deferred<void>()
  const upstream = createServer(async (_request, response) => {
    await release.promise
    response.end('continue')
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')

  try {
    const address = upstream.address()
    if (typeof address !== 'object' || !address) throw new Error('Expected a TCP listener')
    const read = readDocument(await handle(new Request(`http://127.0.0.1:${address.port}/${mode}`)))
    const shell = await read('<p>Waiting for the child</p>')
    expect(shell).toContain('<h1>Ready layout</h1>')
    release.resolve()
    const tail = await read()
    expect(tail).toContain(expected)
    expect(tail).not.toContain('private selection details')
  } finally {
    release.resolve()
    const closed = once(upstream, 'close')
    upstream.close()
    upstream.closeAllConnections()
    await closed
  }
})

test('an ignored rejected field and an unreachable pending RSC child let the document finish', async () => {
  const html = await (await handle(new Request('http://localhost/quiet/seed'))).text()
  expect(html).toContain('<p>Selected 1, hook 1, store 1</p>')
  expect(html).not.toContain('private unused field')
  expect(html).not.toContain('An unreachable Server Component')
})

test('Flight preserves top-level raw record keys and null-prototype dictionaries', async () => {
  const html = await (await handle(new Request('http://localhost/quiet/record'))).text()
  expect(html).toContain('<p>Null prototype true, own captured, empty true</p>')
})

test('HEAD only matches the route and a pre-shell loader failure returns a safe 500 document', async () => {
  const url = 'http://localhost/quiet/failure'
  const head = await handle(new Request(url, { method: 'HEAD' }))
  expect(head.status).toBe(200)
  expect(head.body).toBeNull()

  const response = await handle(new Request(url))
  expect(response.status).toBe(500)
  const html = await response.text()
  expect(html).toContain('<h1>Internal Server Error</h1>')
  expect(html).not.toContain('private root loader failure')
})

test('a navigation returns a complete Flight representation without an HTML renderer or a client acknowledgment', async () => {
  const response = await handle(new Request('http://localhost/ready', { headers: { Accept: 'text/x-component' } }))
  expect(response.status).toBe(200)
  expect(response.headers.get('Content-Type')).toBe('text/x-component')
  expect(response.headers.get('Vary')).toContain('Accept')
  const body = await response.text()
  expect(body.length).toBeGreaterThan(0)
  expect(body).not.toContain('<!DOCTYPE html>')

  const html = await handle(new Request('http://localhost/ready'))
  expect(html.headers.get('Vary')).toContain('Accept')
  expect(html.headers.get('Content-Type')).toContain('text/html')
  await html.text()
})

test('an unowned loader failure before the first presentation still chooses the HTTP status', async () => {
  const started = deferred<void>()
  const release = deferred<void>()
  const upstream = createServer(async (_request, response) => {
    started.resolve()
    await release.promise
    response.end()
  })
  upstream.listen(0, '127.0.0.1')
  await once(upstream, 'listening')
  try {
    const address = upstream.address()
    if (!address || typeof address === 'string') throw new Error('Expected a TCP listener')
    const pending = handle(new Request(`http://127.0.0.1:${address.port}/quiet/failure?wait`))
    await started.promise
    release.resolve()
    const response = await pending
    expect(response.status).toBe(500)
    expect(await response.text()).toContain('<h1>Internal Server Error</h1>')
  } finally {
    release.resolve()
    const closed = once(upstream, 'close')
    upstream.close()
    upstream.closeAllConnections()
    await closed
  }
})

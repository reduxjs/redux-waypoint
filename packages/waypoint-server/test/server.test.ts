import { once } from 'node:events'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, onTestFinished, test } from 'vitest'

import { createWaypointServer } from '../src/index'

async function applicationRoot(source?: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'waypoint-app-'))
  onTestFinished(() => rm(root, { force: true, recursive: true }))

  if (source !== undefined) {
    await mkdir(join(root, 'dist'))
    await writeFile(join(root, 'dist/server.mjs'), source)
  }

  return root
}

test('loads the application bundle and leaves the caller in control of the server', async () => {
  const root = await applicationRoot('export default request => new Response(new URL(request.url).pathname)')
  const server = await createWaypointServer(root)

  expect(server.listening).toBe(false)

  server.listen(0, '127.0.0.1')
  await once(server, 'listening')

  try {
    const address = server.address()
    if (!address || typeof address === 'string') throw new Error('Expected a TCP address')

    const response = await fetch(`http://127.0.0.1:${address.port}/projects/42`)

    expect(response.status).toBe(200)
    expect(await response.text()).toBe('/projects/42')
  } finally {
    const closed = once(server, 'close')
    server.close()
    await closed
  }

  expect(server.listening).toBe(false)
})

test('identifies the expected bundle when the application has not been built', async () => {
  const root = await applicationRoot()
  await expect(createWaypointServer(root)).rejects.toThrow(join(root, 'dist/server.mjs'))
})

test.each(['export const handler = () => new Response()', 'export default 42'])(
  'requires a request handler as the default export',
  async (source) => {
    const root = await applicationRoot(source)
    await expect(createWaypointServer(root)).rejects.toThrow(/default.export.*request handler/i)
  },
)

test('preserves the underlying error from an unresolved bundle dependency', async () => {
  const root = await applicationRoot("import './missing-module.mjs'\nexport default () => new Response()")
  await expect(createWaypointServer(root)).rejects.toThrow(/missing-module\.mjs/)
})

test('serves built client files before document routes and keeps server bundles private', async () => {
  const root = await applicationRoot("export default () => new Response('application route', { status: 404 })")
  const client = join(root, 'dist/client')

  await mkdir(join(client, 'assets'), { recursive: true })
  await mkdir(join(client, '.vite'))
  const script = 'export const title = "Waypoint"'
  await writeFile(join(client, 'assets/café.js'), script)
  await writeFile(join(client, 'app.css'), 'html { color: navy }')
  await writeFile(join(client, '.vite/manifest.json'), '{}')

  const server = await createWaypointServer(root)
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')

  try {
    const address = server.address()
    if (typeof address !== 'object' || !address) throw new Error('Expected a listening TCP server')

    const origin = `http://127.0.0.1:${address.port}`
    const asset = origin + '/assets/caf%C3%A9.js?version=1'
    const response = await fetch(asset)

    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toContain('javascript')
    expect(await response.text()).toBe(script)

    const css = await fetch(origin + '/app.css', { method: 'HEAD' })
    expect(css.headers.get('content-type')).toContain('text/css')
    expect(await css.text()).toBe('')
    expect(Number(css.headers.get('content-length'))).toBeGreaterThan(0)

    const cached = await fetch(asset, { headers: { 'If-None-Match': response.headers.get('etag')! } })

    expect(cached.status).toBe(304)
    expect(await cached.text()).toBe('')
    expect((await fetch(asset, { method: 'POST' })).status).toBe(405)

    for (const path of ['/server.mjs', '/.vite/manifest.json', '/assets%2Fcaf%C3%A9.js', '/projects/missing']) {
      const page = await fetch(origin + path)

      expect(page.status).toBe(404)
      expect(await page.text()).toBe('application route')
    }
  } finally {
    const closed = once(server, 'close')
    server.close()
    await closed
  }
})

test('starts each server before listening and waits for cleanup once, even without traffic', async () => {
  const root = await applicationRoot(`
    import { appendFileSync } from 'node:fs'
    import { setTimeout } from 'node:timers/promises'

    const record = event => appendFileSync(new URL('./events', import.meta.url), event + '\\n')
    export async function startup({ server, signal }) {
      if (server.listening) throw new Error('already listening')
      signal.addEventListener('abort', () => record('abort'))
      await setTimeout(10)
      record('ready')
      return async () => {
        await setTimeout(10)
        record('cleanup')
      }
    }

    export default () => new Response()
  `)
  const events = () => readFile(join(root, 'dist/events'), 'utf8')
  const first = await createWaypointServer(root)
  expect(await events()).toBe('ready\n')
  const second = await createWaypointServer(root)

  await Promise.all([first[Symbol.asyncDispose](), first[Symbol.asyncDispose]()])
  expect(await events()).toBe('ready\nready\nabort\ncleanup\n')
  await second[Symbol.asyncDispose]()
  expect(await events()).toBe('ready\nready\nabort\ncleanup\nabort\ncleanup\n')
})

test('aborts partially initialized work and rejects startup before listening', async () => {
  const root = await applicationRoot(`
    import { writeFileSync } from 'node:fs'

    export async function startup({ server, signal }) {
      signal.addEventListener('abort', () => writeFileSync(new URL('./aborted', import.meta.url), String(server.listening)))
      throw new Error('cannot connect')
    }

    export default () => new Response()
  `)

  await expect(createWaypointServer(root)).rejects.toThrow('cannot connect')
  expect(await readFile(join(root, 'dist/aborted'), 'utf8')).toBe('false')
})

test.each([
  ['42', /startup as a function/],
  ['() => true', /cleanup function/],
] as const)('identifies an invalid startup hook or result for %s', async (startup, error) => {
  const root = await applicationRoot(`export const startup = ${startup}; export default () => new Response()`)
  await expect(createWaypointServer(root)).rejects.toThrow(error)
})

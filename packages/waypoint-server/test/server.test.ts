import { once } from 'node:events'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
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

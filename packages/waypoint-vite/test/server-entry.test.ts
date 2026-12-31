import type { InlineConfig } from 'vite'

import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createBuilder, createServer } from 'vite'
import { beforeEach, expect, onTestFinished, test } from 'vitest'

import { waypoint } from '../src'
import { sourceAliases } from './source-aliases'

let root: string
let config: InlineConfig

beforeEach(async () => {
  const artifacts = fileURLToPath(new URL('../.artifacts/', import.meta.url))
  await mkdir(artifacts, { recursive: true })
  root = await mkdtemp(join(artifacts, 'server-entry-'))
  onTestFinished(() => rm(root, { recursive: true, force: true, maxRetries: 3 }))

  await mkdir(join(root, 'routes'))
  await writeFile(join(root, 'routes/index.tsx'), 'export default () => null')
  config = {
    root,
    cacheDir: 'node_modules/.vite',
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: waypoint(),
    server: { host: '127.0.0.1', port: 0 },
  }
})

async function build() {
  const builder = await createBuilder(config)
  await builder.buildApp()
  return import(pathToFileURL(join(root, 'dist/server.mjs')).href)
}

test('builds server.js without running startup or including the server graph in client code or maps', async () => {
  await writeFile(join(root, 'server.js'), "export * from './monitor.server.js'")
  await writeFile(
    join(root, 'monitor.server.js'),
    `
    export function startup() { throw new Error('waypoint-startup-only') }
    export const privateState = {}
  `,
  )
  config.environments = { client: { build: { sourcemap: true } } }

  const bundle = await build()
  expect(Object.keys(bundle).sort()).toEqual(['default', 'startup'])
  expect(bundle.startup).toThrow('waypoint-startup-only')
  const response = await bundle.default(new Request('https://example.test/'))
  expect(response.status).toBe(200)
  await response.text()

  const client = join(root, 'dist/client')
  for (const file of await readdir(client, { recursive: true })) {
    if (/\.js(\.map)?$/.test(file)) {
      expect(await readFile(join(client, file), 'utf8')).not.toMatch(/waypoint-startup-only|monitor\.server\.js/)
    }
  }
}, 30_000)

test('rejects browser, SSR and asset imports of a configured server entry', async () => {
  await writeFile(join(root, 'custom.ts'), 'export function startup() {}')
  config.plugins = waypoint({ server: './custom.ts' })
  const server = await createServer(config)
  onTestFinished(() => server.close())

  for (const environment of [server.environments.client, server.environments.ssr!]) {
    await expect(environment.transformRequest('/custom.ts')).rejects.toThrow(/server entry.*custom.ts/)
    await expect(environment.transformRequest('/custom.ts?raw')).rejects.toThrow(/server entry.*custom.ts/)
  }
  await expect(server.environments.rsc!.transformRequest('/custom.ts?url')).rejects.toThrow(/server entry.*custom.ts/)
})

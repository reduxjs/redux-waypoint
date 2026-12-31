import type { CloudflareOptions } from '../src'

import { readBuildOutput } from '@cloudflare/build-output-utils'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createBuilder } from 'vite'
import { assert, expect, onTestFinished, test } from 'vitest'

import { cloudflare } from '../src'

async function fixture(options: Partial<CloudflareOptions> = {}) {
  const root = await mkdtemp(join(tmpdir(), 'waypoint-cloudflare-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const dist = join(root, 'build')
  const worker = join(dist, '.cloudflare/output/v1/workers/default')

  await writeFile(join(root, 'index.html'), '<title>Client</title>')
  // Build a real client and simulate the two server environments with static and dynamic imports.
  const builder = await createBuilder({
    root,
    configFile: false,
    logLevel: 'silent',
    build: { outDir: 'build', emptyOutDir: false },
    environments: {
      client: { build: { outDir: 'build/client' } },
      ...(options.entrypoint && { cloudflare: { build: { sourcemap: true } } }),
    },
    builder: {
      async buildApp(builder) {
        assert.isDefined(builder.environments.client)
        await builder.build(builder.environments.client)
        for (const directory of ['rsc', 'ssr/assets', 'manual']) {
          await mkdir(join(dist, directory), { recursive: true })
        }
        await writeFile(join(dist, 'server.mjs'), "export { default } from './rsc/index.js'")
        await writeFile(
          join(dist, 'rsc/index.js'),
          `
          export default async function handle(request) {
            const { render } = await import('../ssr/assets/render.mjs')
            return new Response(render(request.url))
          }
        `,
        )
        await writeFile(join(dist, 'ssr/assets/render.mjs'), 'export const render = url => new URL(url).pathname')
        await writeFile(join(dist, 'manual/index.html'), 'Guide')
      },
    },
    plugins: [
      cloudflare({
        name: 'reader',
        domains: ['reader.example.com'],
        previewUrls: true,
        staticAssets: { docs: 'build/manual' },
        ...options,
      }),
    ],
  })
  return { builder, root, dist, worker }
}

test('packages the finished server graphs and exposes only the client and mounted assets', async () => {
  const { builder, worker } = await fixture()
  await builder.buildApp()

  const output = JSON.parse(await readFile(join(worker, '../../config.json'), 'utf8'))
  expect(output.buildContext.isPreview).toBe(false)
  const config = JSON.parse(await readFile(join(worker, 'worker.config.json'), 'utf8'))
  expect(config).not.toHaveProperty('observability')
  expect(config).toMatchObject({
    name: 'reader',
    domains: ['reader.example.com'],
    workersDev: false,
    previewUrls: true,
  })
  const entry = pathToFileURL(join(worker, 'bundle', config.manifest.mainModule))
  const { default: handler } = await import(entry.href)
  const response = await handler.fetch(new Request('https://reader.example.com/books'))
  expect(await response.text()).toBe('/books')
  expect((await readdir(join(worker, 'assets'))).sort()).toEqual(['docs', 'index.html'])
  expect(await readFile(join(worker, 'assets/docs/index.html'), 'utf8')).toBe('Guide')
})

test('keeps server source maps beside their modules and out of public assets', async () => {
  const { builder, dist, worker } = await fixture()
  const maps = ['rsc/index.js.map', 'ssr/assets/render.mjs.map']
  const sourceMap = JSON.stringify({ version: 3, sources: ['view.tsx'], names: [], mappings: 'AAAA' })
  for (const path of maps) {
    await mkdir(dirname(join(dist, path)), { recursive: true })
    await writeFile(join(dist, path), sourceMap)
  }
  await writeFile(join(dist, 'ssr/assets/style.css.map'), '{}')

  await builder.buildApp()

  for (const path of maps) {
    expect(await readFile(join(worker, 'bundle', path), 'utf8')).toBe(sourceMap)
  }
  expect(await readdir(join(worker, 'bundle/ssr/assets'))).not.toContain('style.css.map')

  const assets = await readdir(join(worker, 'assets'), { recursive: true })
  expect(assets.filter((path) => path.endsWith('.map'))).toEqual([])
})

test('passes Workers Logs and Issues settings to the prebuilt deployment', async () => {
  const observability = { enabled: true, redactQueryString: true, issues: { enabled: true } }
  const { builder, worker } = await fixture({ observability })
  await builder.buildApp()

  const config = JSON.parse(await readFile(join(worker, 'worker.config.json'), 'utf8'))
  expect(config.observability).toEqual(observability)
})

test('marks a preview build for the CLI and leaves out production domains', async () => {
  const { builder, worker } = await fixture({ preview: true })
  await builder.buildApp()

  const output = JSON.parse(await readFile(join(worker, '../../config.json'), 'utf8'))
  expect(output.buildContext.isPreview).toBe(true)
  const config = JSON.parse(await readFile(join(worker, 'worker.config.json'), 'utf8'))
  expect(config.name).toBe('reader')
  expect(config).not.toHaveProperty('domains')
  expect(await readFile(join(worker, 'assets/docs/index.html'), 'utf8')).toBe('Guide')
})

test('rejects a mount that would overwrite client files', async () => {
  const { builder, dist } = await fixture()
  await mkdir(join(dist, 'client/docs'), { recursive: true })
  await expect(builder.buildApp()).rejects.toThrow(/EEXIST/)
})

test('a TypeScript entry can handle requests directly or delegate to the finished Waypoint app', async () => {
  const { builder, root, dist } = await fixture({ entrypoint: 'worker.ts' })
  await writeFile(
    join(root, 'worker.ts'),
    `
    import handleRequest from '@reduxjs/waypoint-cloudflare/handler'

    export const version: number = 1

    export default {
      async fetch(request: Request) {
        if (new URL(request.url).pathname === '/health') {
          const { health } = await import('./health')
          return health()
        }

        return handleRequest(request)
      },
    }
  `,
  )
  await writeFile(join(root, 'health.ts'), "export function health(): Response { return new Response('ok') }")
  await builder.buildApp()

  const { workers } = await readBuildOutput(dist)
  const { config, assetsDir, bundleDir } = workers.default
  assert.ok(bundleDir && assetsDir && config.manifest)
  const entry = join(bundleDir, config.manifest.mainModule)
  const { default: handler, version } = await import(pathToFileURL(entry).href)
  expect(version).toBe(1)
  const health = await handler.fetch(new Request('https://reader.example.com/health'))
  expect(await health.text()).toBe('ok')
  const books = await handler.fetch(new Request('https://reader.example.com/books'))
  expect(await books.text()).toBe('/books')

  const modules = Object.keys(config.manifest.modules)
  expect(modules).toContain('server.mjs')
  expect(modules).toContain('ssr/assets/render.mjs')
  expect(modules.some((name) => /^health-.*\.mjs$/.test(name))).toBe(true)
  expect(JSON.parse(await readFile(entry + '.map', 'utf8')).sources).toEqual([expect.stringMatching(/worker\.ts$/)])
  expect((await readdir(assetsDir)).sort()).toEqual(['docs', 'index.html'])
})

test.each([false, true])('keeps Worker runtime imports and Durable Object exports (preview: %s)', async (preview) => {
  const { builder, root, dist } = await fixture({
    entrypoint: 'worker.ts',
    preview,
    exports: { Counter: { type: 'durable-object', storage: 'sqlite' } },
    compatibilityFlags: ['nodejs_compat', 'enable_ctx_exports'],
    limits: { cpuMs: 50 },
  })
  await writeFile(
    join(root, 'worker.ts'),
    `
    import handleRequest from '@reduxjs/waypoint-cloudflare/handler'
    export { Counter } from './counter'
    export default { fetch(request: Request) { return handleRequest(request) } }
  `,
  )
  await writeFile(
    join(root, 'counter.ts'),
    `
    import { DurableObject } from 'cloudflare:workers'
    export class Counter extends DurableObject {}
  `,
  )
  await builder.buildApp()

  const { rootConfig, workers } = await readBuildOutput(dist)
  expect(rootConfig.buildContext.isPreview).toBe(preview)
  const { config, bundleDir } = workers.default
  assert.ok(bundleDir && config.manifest)
  expect(config.domains).toEqual(preview ? undefined : ['reader.example.com'])
  expect(config.exports).toEqual({ Counter: { type: 'durable-object', storage: 'sqlite' } })
  expect(config.compatibilityFlags).toEqual(['nodejs_compat', 'enable_ctx_exports'])
  expect(config.limits).toEqual({ cpuMs: 50 })
  const source = await readFile(join(bundleDir, config.manifest.mainModule), 'utf8')
  expect(source).toContain('cloudflare:workers')
  expect(source).toMatch(/export \{[^}]*\bCounter\b/)
})

test('checks Durable Object exports on the custom Worker entry itself', async () => {
  const { builder, root } = await fixture({
    entrypoint: 'worker.ts',
    exports: { Missing: { type: 'durable-object', storage: 'sqlite' } },
  })
  await writeFile(join(root, 'worker.ts'), 'export default { fetch() { return new Response() } }')
  await expect(builder.buildApp()).rejects.toThrow(/Missing Durable Object "Missing".*worker.ts/)
})

import type { Plugin } from 'vite'

import { rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createBuilder, createServer, isRunnableDevEnvironment, resolveConfig } from 'vite'
import { expect, onTestFinished, test } from 'vitest'

import { waypoint } from '../src'
import { entries } from '../src/application-entries'
import { clientReferences } from '../src/client-references'
import { copyDevelopmentFixture } from './development-fixture'
import { sourceAliases } from './source-aliases'

const fixture = fileURLToPath(new URL('../../../examples/basic', import.meta.url))
const link = fileURLToPath(new URL('../../waypoint/src/navigation/link.ts', import.meta.url))

async function copyFixture() {
  const root = await copyDevelopmentFixture(fixture)
  onTestFinished(() => rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }))
  return root
}

/** Start an app that discovers `rsc` dependencies, as Cloudflare's Vite plugin configures it to. */
async function startDiscoveringServer(plugin: Plugin) {
  const server = await createServer({
    root: await copyFixture(),
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    server: { middlewareMode: true, ws: false, watch: null },
    plugins: [plugin, waypoint()],
    environments: { rsc: { optimizeDeps: { noDiscovery: false, entries: 'routes/todos.tsx' } } },
  })
  onTestFinished(() => server.close())

  const { rsc } = server.environments
  if (!rsc || !isRunnableDevEnvironment(rsc)) throw new Error('Expected a runnable rsc environment.')
  return rsc
}

test('the request handler runs after the dependency scan starts the plugins', async () => {
  const scanned: string[] = []
  const rsc = await startDiscoveringServer({
    name: 'observe-scan',
    enforce: 'pre',
    resolveId(source, _importer, options) {
      if (this.environment.name === 'rsc' && 'scan' in options && options.scan) scanned.push(source)
    },
  })

  // Wait for the scan before asking for a module, so nothing else can start the plugins first.
  await rsc.depsOptimizer?.scanProcessing
  expect(scanned).toContain('../store')

  const { default: handle } = await rsc.runner.import(entries.rsc)
  expect(handle).toBeTypeOf('function')
})

test('a client boundary keeps working when Vite changes its version, and other queries stay separate', async () => {
  let version = 'first'
  const rsc = await startDiscoveringServer({
    name: 'version-navigation',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!source.startsWith('./navigation/')) return
      const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
      return resolved && { ...resolved, id: `${resolved.id}?v=${version}` }
    },
  })

  expect((await rsc.transformRequest(`${link}?v=first`))?.code).toContain('registerClientReference')
  version = 'second'
  expect((await rsc.transformRequest(`${link}?v=second`))?.code).toContain('registerClientReference')
  expect((await rsc.transformRequest(`${link}?another-plugin`))?.code).not.toContain('registerClientReference')
})

test('a client boundary that fails to resolve is tried again', async () => {
  let failures = 0
  const rsc = await startDiscoveringServer({
    name: 'fail-once',
    enforce: 'pre',
    resolveId(source) {
      if (this.environment.name !== 'rsc' || source !== '../shared/selection-boundary' || failures > 0) return
      failures++
      throw new Error('Temporarily unavailable.')
    },
  })

  await expect(rsc.transformRequest(link)).rejects.toThrow('Temporarily unavailable.')
  expect((await rsc.transformRequest(link))?.code).toContain('registerClientReference')
})

test('each build resolves the client boundaries again', async () => {
  const root = await copyFixture()
  const targets = [join(root, 'one.js'), join(root, 'two.js')]
  for (const target of targets) await writeFile(target, 'export const value = 42')
  await writeFile(join(root, 'entry.js'), "export * from 'current-link'")

  let target = targets[0]!
  const marked: string[] = []
  const builder = await createBuilder({
    root,
    configFile: false,
    logLevel: 'silent',
    resolve: { alias: sourceAliases },
    plugins: [
      {
        name: 'move-link',
        enforce: 'pre',
        resolveId: (source) => (source === './navigation/link' || source === 'current-link' ? target : undefined),
      },
      clientReferences(() => ({
        splitModules: new Set(),
        components: new Map(),
        componentsDir: { path: root, physical: root },
      })),
      {
        name: 'observe-boundaries',
        transform(code, id) {
          if (code.startsWith("'use client'")) marked.push(id)
        },
      },
    ],
    environments: { rsc: { build: { write: false, rolldownOptions: { input: join(root, 'entry.js') } } } },
  })

  await builder.build(builder.environments.rsc!)
  target = targets[1]!
  await builder.build(builder.environments.rsc!)

  expect(marked).toEqual(targets)
})

test('the core stays out of both server dependency bundles', async () => {
  const config = await resolveConfig(
    { root: fixture, configFile: false, logLevel: 'silent', plugins: [waypoint()] },
    'serve',
  )

  for (const name of ['rsc', 'ssr']) {
    expect(config.environments[name]!.optimizeDeps.exclude, name).toContain('@reduxjs/waypoint')
  }
})

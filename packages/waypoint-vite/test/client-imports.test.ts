import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, createServer, normalizePath } from 'vite'
import { expect, test } from 'vitest'

import { routeModules } from '../src/route-modules'

const fixtures = fileURLToPath(new URL('./fixtures/', import.meta.url))

function clientPlugins(root: string, apiIds = new Set<string>()) {
  const path = join(root, 'components')
  const modules = {
    splitModules: new Set<string>(),
    apiIds,
    serverFiles: new Set<string>(),
    middlewareIds: new Set<string>(),
    components: new Map(),
    componentsDir: { path, physical: path },
  }
  return routeModules(() => modules)
}

test.each(['development', 'production'])(
  '%s resolves browser implementations and rejects server imports',
  async (mode) => {
    const root = await mkdtemp(join(fixtures, '.client-imports-'))
    const config = {
      root,
      cacheDir: join(root, '.vite'),
      configFile: false as const,
      logLevel: 'silent' as const,
      resolve: {
        alias: {
          path: join(root, 'browser-path.js'),
          'node:path': join(root, 'browser-path.js'),
          crypto: join(root, 'shared.js'),
        },
      },
      plugins: clientPlugins(root),
    }
    const pkg = join(root, 'node_modules/events')
    const sources = {
      'client.js': "export { browserEvents } from 'events'; export { browserPath } from 'path'",
      'browser-path.js': 'export const browserPath = "Browser path implementation"',
      'bare.js': "export * from 'fs'",
      'explicit.js': "export * from 'node:events'",
      'explicit-alias.js': "export * from 'node:path'",
      'indirect.js': "export * from 'crypto'",
      'shared.js': "export * from './private.server.js'",
      'private.server.js': 'export const privateValue = 1',
    }

    try {
      await mkdir(pkg, { recursive: true })
      await writeFile(
        join(pkg, 'package.json'),
        JSON.stringify({
          name: 'events',
          exports: { browser: './browser.js', default: './server.js' },
        }),
      )
      await writeFile(
        join(pkg, 'browser.js'),
        "import { browserPath } from 'path'\nexport const browserEvents = 'Browser events implementation' + browserPath",
      )
      for (const [file, code] of Object.entries(sources)) await writeFile(join(root, file), code)

      if (mode === 'development') {
        const server = await createServer({
          ...config,
          optimizeDeps: { noDiscovery: true, include: ['events'], exclude: ['path'] },
          server: { middlewareMode: true, watch: null },
        })
        const client = server.environments.client
        try {
          const entry = await client.transformRequest('/client.js')
          expect(entry?.code).toContain('/browser-path.js')
          const facade = await client.moduleGraph.getModuleByUrl('/client.js')
          const imports = await Promise.all(
            [...facade!.importedModules].map((module) => client.transformRequest(module.url)),
          )
          expect(imports.map((module) => module?.code).join('\n')).toContain('Browser events implementation')
          await expect(client.transformRequest('/bare.js')).rejects.toThrow('Node built-in "fs"')
          await expect(client.transformRequest('/explicit.js')).rejects.toThrow('Node built-in "node:events"')
          await expect(client.transformRequest('/explicit-alias.js')).rejects.toThrow('Node built-in "node:path"')
          await client.transformRequest('/indirect.js')
          await client.transformRequest('/shared.js')
          await expect(client.transformRequest('/private.server.js')).rejects.toThrow(
            /Server-only module.*private.server.js/,
          )
        } finally {
          await server.close()
        }
      } else {
        const bundle = (file: string) =>
          build({
            ...config,
            build: { write: false, rolldownOptions: { input: join(root, file), preserveEntrySignatures: 'strict' } },
          })
        const result = await bundle('client.js')
        if (Array.isArray(result) || !('output' in result)) throw new Error('Expected a client build')
        expect(result.output[0].code).toContain('Browser events implementation')
        expect(result.output[0].code).toContain('Browser path implementation')
        await expect(bundle('bare.js')).rejects.toThrow('Node built-in "fs"')
        await expect(bundle('explicit.js')).rejects.toThrow('Node built-in "node:events"')
        await expect(bundle('explicit-alias.js')).rejects.toThrow('Node built-in "node:path"')
        await expect(bundle('indirect.js')).rejects.toThrow(/Server-only module.*private.server.js/)
      }
    } finally {
      await rm(root, { recursive: true, force: true, maxRetries: 3 })
    }
  },
)

test.each([
  ['./transport.server.js', /Server-only module.*transport\.server\.js/],
  ['../../feed.js', /Server-only module.*feed\.js/],
  ['node:fs', /Node built-in "node:fs"/],
  ['fs', /Node built-in "fs"/],
])('prebundling an installed browser package still checks its import of %s', async (dependency, reason) => {
  const root = await mkdtemp(join(fixtures, '.optimized-imports-'))
  const pkg = join(root, 'node_modules/events')
  try {
    await mkdir(pkg, { recursive: true })
    await writeFile(join(pkg, 'package.json'), JSON.stringify({ name: 'events', main: './index.js' }))
    await writeFile(join(pkg, 'index.js'), `module.exports = require('${dependency}')`)
    await writeFile(join(pkg, 'transport.server.js'), 'module.exports = {}')
    const api = normalizePath(join(root, 'feed.js'))
    await writeFile(api, 'export const loader = () => []')
    const server = await createServer({
      root,
      cacheDir: join(root, '.vite'),
      configFile: false,
      logLevel: 'silent',
      optimizeDeps: { noDiscovery: true, include: ['events'] },
      plugins: clientPlugins(root, new Set([api])),
      server: { port: 0, watch: null, hmr: false },
    })
    try {
      await expect(server.listen()).rejects.toThrow(reason)
    } finally {
      await server.close()
    }
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 3 })
  }
})

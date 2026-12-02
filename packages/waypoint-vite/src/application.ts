import type { RouteManifest } from '@reduxjs/waypoint'
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite'

import type { WaypointOptions } from './index'

import { mkdir, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { normalizePath } from 'vite'

import { discoverRoutes, isRouteFile } from './discovery'
import { clientRouteFiles, clientViewSpecifier, routeModuleId } from './route-modules'

export const entries = {
  rsc: 'virtual:waypoint/entry-rsc',
  ssr: 'virtual:waypoint/entry-ssr',
  client: 'virtual:waypoint/entry-browser',
} as const

/** The runtime sources ship with the build package so Vite can apply the right React
 * conditions, client-reference transforms, and source maps to each environment.
 */
function runtime(name: 'rsc' | 'ssr' | 'browser') {
  const file = fileURLToPath(new URL(`../src/runtime/${name}.tsx`, import.meta.url))
  return JSON.stringify(normalizePath(file))
}

function storeImport(root: string, file: string | undefined) {
  if (file === undefined) return "import { defineStore } from '@reduxjs/waypoint'; const createStore = defineStore()"
  if (typeof file !== 'string' || !file.trim())
    throw new Error('Expected a store module filename in the Waypoint configuration.')

  const message = `Waypoint store module "${file}" must default-export a store factory created with defineStore().`
  return [
    `import createStore from ${JSON.stringify(normalizePath(resolve(root, file)))}`,
    `if (typeof createStore !== 'function') throw new TypeError(${JSON.stringify(message)})`,
  ].join('\n')
}

/** Preserve the manifest's route-node identities and bind each distinct module filename once. */
function rscEntry(routes: RouteManifest, config: ResolvedConfig, store: string, clientRoutes: ReadonlySet<string>) {
  const files = [...new Set(routes.map(({ file }) => file))]
  const imports: string[] = []
  const bindings: string[] = []
  const views: string[] = []

  for (const [i, file] of files.entries()) {
    const path = routeModuleId(resolve(config.root, file), config.resolve.preserveSymlinks)
    imports.push(`import * as route${i} from ${JSON.stringify(path)}`)
    bindings.push(`[${JSON.stringify(file)}, route${i}]`)

    if (clientRoutes.has(path)) {
      // These are Flight client references. The ordinary route import above owns the
      // callable server selector and loader, even when the route forwards its exports.
      imports.push(`import * as view${i} from ${JSON.stringify(clientViewSpecifier(path))}`)
      views.push(`[${JSON.stringify(file)}, view${i}]`)
    }
  }

  return [
    `import { createFlightHandler } from ${runtime('rsc')}`,
    store,
    ...imports,
    `const routes = ${JSON.stringify(routes)}`,
    `const modules = Object.fromEntries([${bindings.join(', ')}])`,
    `const views = new Map([${views.join(', ')}])`,
    `const render = async (...args) => (await import.meta.viteRsc.loadModule('ssr', 'index')).renderDocument(...args)`,
    'export default createFlightHandler(routes, modules, views, createStore, render)',
  ].join('\n')
}

function inside(parent: string, path: string) {
  const part = relative(parent, path)
  return part !== '..' && !part.startsWith('..' + sep) && !isAbsolute(part)
}

function routesDirectory(config: ResolvedConfig, name = 'routes') {
  const directory = resolve(config.root, name)
  if (!name.trim() || isAbsolute(name) || !inside(config.root, directory) || !relative(config.root, directory)) {
    throw new Error(`Expected routesDir to name a directory beneath the Vite root, received "${name}".`)
  }
  if (config.publicDir && (inside(config.publicDir, directory) || inside(directory, config.publicDir))) {
    throw new Error(`Waypoint routesDir "${name}" overlaps Vite's public directory, which copies files verbatim.`)
  }
  return directory
}

/** Rebuild the three environment graphs together when the set of route modules changes.
 * Ordinary edits (including edits to companions) stay with Vite's module HMR.
 */
function watchRoutes(server: ViteDevServer, directory: string, routes: RouteManifest) {
  const { root, logger } = server.config
  let invalid = false

  function refresh() {
    try {
      const next = discoverRoutes(root, directory)
      if (!invalid && next.length === routes.length && next.every((node, i) => node.file === routes[i]?.file)) return
    } catch (error) {
      invalid = true
      const message = error instanceof Error ? error.message : String(error)
      logger.error(message)
      server.environments.client.hot.send({ type: 'error', err: { message, stack: '' } })
      return
    }
    void server.restart().catch((error: Error) => logger.error(error.message))
  }

  server.watcher.on('all', (event, path) => {
    if (event !== 'add' && event !== 'unlink' && event !== 'unlinkDir') return
    if (!inside(directory, path)) return
    if (
      relative(directory, path)
        .split(sep)
        .some((part) => part.startsWith('.') || part === 'node_modules')
    )
      return
    if (event === 'unlinkDir' || isRouteFile(basename(path))) refresh()
  })
  // Include files created between config resolution and the watcher's initial scan.
  server.watcher.once('ready', refresh)
  refresh()
}

export function applicationEntries(options: WaypointOptions, clientRoutes: Set<string>): Plugin {
  let config: ResolvedConfig
  let output: string
  let routes: RouteManifest
  let directory: string | undefined
  return {
    name: 'waypoint:application',
    config(config, { command }) {
      const dir = config.build?.outDir ?? 'dist'
      // plugin-rsc loads the other server entry by its .js filename. Vite would
      // otherwise choose .mjs when the application has no type: module manifest.
      const server = (name: 'rsc' | 'ssr') => ({
        build: { outDir: join(dir, name), rolldownOptions: { output: { entryFileNames: '[name].js' } } },
        resolve: { noExternal: true as const },
      })
      return {
        // A deployed document must use React's production encoder and JSX runtime even
        // when started without NODE_ENV. Other server environment variables stay live.
        ...(command === 'build' && {
          define: { 'process.env.NODE_ENV': JSON.stringify('production') },
          oxc: { jsx: { development: false } },
        }),
        environments: {
          rsc: server('rsc'),
          ssr: server('ssr'),
          client: {
            build: { outDir: join(dir, 'client') },
            // A virtual hydration entry can be discovered after the first HTML has streamed.
            // Prebundle its fixed dependencies before Vite can reload that in-flight document.
            optimizeDeps: {
              include: [
                'react',
                'react/jsx-runtime',
                'react/jsx-dev-runtime',
                'react-redux',
                '@reduxjs/waypoint > @reduxjs/toolkit',
              ],
              exclude: ['@reduxjs/waypoint', 'rsc-html-stream'],
            },
          },
        },
      }
    },
    configResolved(resolved) {
      let dir: string | undefined
      let manifest = options.routes
      if (manifest === undefined) {
        dir = routesDirectory(resolved, options.routesDir)
        manifest = discoverRoutes(resolved.root, dir)
      } else if (options.routesDir !== undefined) {
        throw new Error('Choose either routes or routesDir in the Waypoint configuration.')
      }
      const files = clientRouteFiles(resolved, manifest)

      routes = manifest
      directory = dir
      clientRoutes.clear()
      for (const file of files) clientRoutes.add(file)
      config = resolved
      output = resolve(config.root, config.build.outDir)
    },
    configureServer(server) {
      if (directory && server.config.server.watch !== null) watchRoutes(server, directory, routes)
    },
    resolveId(source) {
      // plugin-rsc's development bootstrap imports the already resolved browser entry.
      for (const entry of Object.values(entries)) {
        if (source === entry || source === '\0' + entry) return '\0' + entry
      }
    },
    load(id) {
      if (id === '\0' + entries.rsc)
        return rscEntry(routes, config, storeImport(config.root, options.store), clientRoutes)
      if (id === '\0' + entries.ssr) {
        return [
          `import { createDocumentRenderer } from ${runtime('ssr')}`,
          storeImport(config.root, options.store),
          'export const renderDocument = createDocumentRenderer(createStore)',
        ].join('\n')
      }
      if (id === '\0' + entries.client) {
        return [
          `import { hydrateDocument } from ${runtime('browser')}`,
          storeImport(config.root, options.store),
          'await hydrateDocument(createStore)',
        ].join('\n')
      }
    },
    async writeBundle(result, bundle) {
      if (this.environment.name !== 'rsc') return
      const entry = Object.values(bundle).find((item) => item.type === 'chunk' && item.isEntry && item.name === 'index')
      if (!entry || !result.dir) this.error('Could not locate the built Waypoint request handler.')

      // The standalone server opens this portable Fetch entry. plugin-rsc owns the
      // layout and relative imports of the actual environment bundles underneath it.
      const target = normalizePath(relative(output, join(result.dir, entry.fileName)))
      await mkdir(output, { recursive: true })
      await Promise.all([
        writeFile(join(output, 'server.mjs'), `export { default } from ${JSON.stringify('./' + target)}\n`),
        writeFile(join(output, 'package.json'), '{"type":"module"}\n'),
      ])
    },
  }
}

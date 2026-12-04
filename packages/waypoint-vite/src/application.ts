import type { RouteManifest } from '@reduxjs/waypoint'
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite'

import type { ComponentFile } from './component-files'
import type { WaypointOptions } from './index'

import { mkdir, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { normalizePath } from 'vite'

import { generateEntries } from './application-entries'
import { discoverComponents } from './component-files'
import { discoverRoutes, isRouteFile } from './discovery'
import { resolveRouteFiles } from './route-modules'
import { containsPath } from './route-paths'

function routesDirectory(config: ResolvedConfig, name = 'routes') {
  const directory = resolve(config.root, name)

  if (!name.trim() || isAbsolute(name) || !containsPath(config.root, directory) || !relative(config.root, directory)) {
    throw new Error(`Expected routesDir to name a directory beneath the Vite root, received "${name}".`)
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
      const next = discoverRoutes(root, directory, server.config.publicDir)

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
    if (event === 'addDir' || event === 'unlinkDir') {
      if (containsPath(path, directory)) return refresh()
    }

    if (event !== 'add' && event !== 'unlink' && event !== 'unlinkDir') return
    if (!containsPath(directory, path)) return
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

export function applicationEntries(
  options: WaypointOptions,
  clientRoutes: Set<string>,
  components: Map<string, ComponentFile>,
): Plugin {
  let sources: ReadonlyMap<string, string>
  let routeIds: Set<string>
  let output: string
  let discovery: { directory: string; routes: RouteManifest } | undefined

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
                'react-dom',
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
      let routes = options.routes
      if (routes === undefined) {
        const directory = routesDirectory(resolved, options.routesDir)
        routes = discoverRoutes(resolved.root, directory, resolved.publicDir)
        discovery = { directory, routes }
      } else if (options.routesDir !== undefined) {
        throw new Error('Choose either routes or routesDir in the Waypoint configuration.')
      } else {
        discovery = undefined
      }

      const files = resolveRouteFiles(resolved, routes, clientRoutes)
      routeIds = new Set(files.byFilename.values())

      components.clear()
      for (const [id, component] of discoverComponents(resolved, routeIds)) {
        components.set(id, component)
        clientRoutes.add(id)
      }

      sources = generateEntries(resolved.root, options.store, routes, files, components)
      output = resolve(resolved.root, resolved.build.outDir)
    },

    configureServer(server) {
      if (server.config.server.watch === null) return

      const directory = join(server.config.root, 'components')
      let invalid = false

      function refreshComponents() {
        try {
          const next = discoverComponents(server.config, routeIds)

          if (
            !invalid &&
            next.size === components.size &&
            [...next].every(([id, module]) => components.get(id)?.loader === module.loader)
          )
            return
        } catch (error) {
          invalid = true
          server.config.logger.error(String(error))
          server.environments.client.hot.send({ type: 'error', err: { message: String(error), stack: '' } })

          return
        }

        void server.restart().catch((error) => server.config.logger.error(String(error)))
      }

      server.watcher.on('all', (event, path) => {
        if (!containsPath(directory, path)) return
        if (event === 'addDir' || event === 'unlinkDir' || /\.[jt]sx$/.test(path)) refreshComponents()
      })

      server.watcher.once('ready', refreshComponents)
      refreshComponents()

      if (discovery) watchRoutes(server, discovery.directory, discovery.routes)
    },

    resolveId(source) {
      // The development bootstrap may already have the resolved virtual ID.
      const id = source.startsWith('\0') ? source : '\0' + source
      if (sources.has(id)) return id
    },

    load(id) {
      return sources.get(id)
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

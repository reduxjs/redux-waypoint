import type { RouteManifest } from '@reduxjs/waypoint'
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite'

import type { ComponentFile } from './component-files'
import type { WaypointOptions } from './index'

import { mkdir, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { normalizePath } from 'vite'

import { generateEntries } from './application-entries'
import { discoverComponents } from './component-files'
import { discoverRoutes, routeModuleName } from './discovery'
import { resolveRouteFiles } from './route-modules'
import { containsPath, isBeneath, isIgnoredEntry } from './route-paths'

/** The dev server rescans this directory to see whether its route manifest has changed. */
type RouteDiscovery = { directory: string; routes: RouteManifest }

/** Resolve `routesDir` relative to the Vite root. It must be a directory below that root. */
function routesDirectory(config: ResolvedConfig, name = 'routes') {
  const directory = resolve(config.root, name)

  if (!name.trim() || isAbsolute(name) || !isBeneath(config.root, directory)) {
    throw new Error(`Expected routesDir to name a directory beneath the Vite root, received "${name}".`)
  }

  return directory
}

/** Use the app's explicit routes if supplied. Otherwise scan its routes directory. */
function resolveRouteManifest(options: WaypointOptions, config: ResolvedConfig) {
  if (options.routes === undefined) {
    const directory = routesDirectory(config, options.routesDir)
    const routes = discoverRoutes(config.root, directory, config.publicDir)

    return { routes, discovery: { directory, routes } }
  }

  if (options.routesDir !== undefined) {
    throw new Error('Choose either routes or routesDir in the Waypoint configuration.')
  }

  return { routes: options.routes, discovery: undefined }
}

/** Discovery always visits files in the same order, so we can compare filenames by position. */
function sameRouteFiles(next: RouteManifest, current: RouteManifest) {
  if (next.length !== current.length) return false

  return next.every((node, position) => node.file === current[position]?.file)
}

/** A component needs a different binding if it gains or loses a loader or a `props` schema. */
function sameComponents(next: ReadonlyMap<string, ComponentFile>, current: ReadonlyMap<string, ComponentFile>) {
  if (next.size !== current.size) return false

  return [...next].every(([id, component]) => {
    const previous = current.get(id)
    return previous?.loader === component.loader && previous.props === component.props
  })
}

/**
 * Rebuild the three environment graphs together when the set of route modules changes.
 * Ordinary edits (including edits to companions) stay with Vite's module HMR.
 */
function watchRoutes(server: ViteDevServer, directory: string, routes: RouteManifest) {
  const { root, logger } = server.config
  let invalid = false

  /**
   * Restart Vite when the route files change. Also restart after a successful scan clears a previous discovery
   * error.
   */
  function refresh() {
    try {
      const next = discoverRoutes(root, directory, server.config.publicDir)

      if (!invalid && sameRouteFiles(next, routes)) return
    } catch (error) {
      invalid = true
      const message = error instanceof Error ? error.message : String(error)

      logger.error(message)
      server.environments.client.hot.send({ type: 'error', err: { message, stack: '' } })

      return
    }

    void server.restart().catch((error: Error) => logger.error(error.message))
  }

  function affectsRoutes(event: string, path: string) {
    // If the routes directory or one of its parents appears or disappears, rescan the whole tree.
    const replacesDirectory = event === 'addDir' || event === 'unlinkDir'
    if (replacesDirectory && containsPath(path, directory)) return true

    // Removing a directory can remove routes. Adding an empty directory doesn't add one.
    if (event !== 'add' && event !== 'unlink' && event !== 'unlinkDir') return false
    if (!containsPath(directory, path)) return false

    const segments = relative(directory, path).split(sep)
    if (segments.some((segment) => isIgnoredEntry(segment))) return false

    return event === 'unlinkDir' || routeModuleName(basename(path)) !== undefined
  }

  server.watcher.on('all', (event, path) => {
    if (affectsRoutes(event, path)) refresh()
  })

  // Include files created between config resolution and the watcher's initial scan.
  server.watcher.once('ready', refresh)
  refresh()
}

/**
 * Vite reads each scan entry as a glob pattern relative to the root, as Waypoint reads the store's filename. Escape
 * the characters that a glob reads specially, such as the parentheses of a `(group)` directory, so the pattern matches
 * the file it names.
 */
function scanPattern(file: string) {
  return normalizePath(file).replace(/[()[\]{}*?!+@|]/g, '\\$&')
}

/** Generate the RSC, SSR, and browser entries from the same routes and managed components. */
export function applicationEntries(
  options: WaypointOptions,
  splitModules: Set<string>,
  components: Map<string, ComponentFile>,
): Plugin {
  let entrySources: ReadonlyMap<string, string>
  let routeIds: Set<string>
  let outputDirectory: string
  let discovery: RouteDiscovery | undefined

  /** Regenerate component bindings when a file starts or stops exporting a managed component or its loader. */
  function watchComponents(server: ViteDevServer) {
    const directory = join(server.config.root, 'components')
    let invalid = false

    /** Restart after the component list or a loader changes, including the first successful scan after an error. */
    function refresh() {
      try {
        const next = discoverComponents(server.config, routeIds)

        if (!invalid && sameComponents(next, components)) return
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
      if (event === 'addDir' || event === 'unlinkDir' || /\.[jt]sx$/.test(path)) refresh()
    })

    server.watcher.once('ready', refresh)
    refresh()
  }

  return {
    name: 'waypoint:application',

    /** Give each environment its own build output and use production React for deployed apps. */
    config(config, { command }) {
      const outDir = config.build?.outDir ?? 'dist'

      /**
       * plugin-rsc looks for a `.js` entry in each server build. Set the extension explicitly because Vite may
       * choose `.mjs` when the app has no `"type": "module"` declaration.
       */
      const serverEnvironment = (name: 'rsc' | 'ssr') => ({
        build: { outDir: join(outDir, name), rolldownOptions: { output: { entryFileNames: '[name].js' } } },
        resolve: { noExternal: true as const },
      })

      return {
        // Let the app handle preflights in development. Vite still applies its default origin policy.
        // An explicit Vite CORS configuration retains control of preflight handling.
        ...(command === 'serve' &&
          options.middleware &&
          config.server?.cors === undefined && {
            server: { cors: { preflightContinue: true } },
          }),
        // A deployed document must use React's production encoder and JSX runtime even
        // when started without NODE_ENV. Other server environment variables stay live.
        ...(command === 'build' && {
          define: { 'process.env.NODE_ENV': JSON.stringify('production') },
          oxc: { jsx: { development: false } },
        }),
        environments: {
          rsc: serverEnvironment('rsc'),
          ssr: serverEnvironment('ssr'),
          client: {
            build: { outDir: join(outDir, 'client') },
            // Vite scans files for the browser's dependencies, so it can't read the virtual hydration entry. It would
            // find the entry's imports only as the first page loads them, then reload that page. Scan the app's store
            // module, which the entry imports, and prebundle the entry's fixed dependencies.
            optimizeDeps: {
              ...(typeof options.store === 'string' && { entries: [scanPattern(options.store)] }),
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

    /** Once Vite knows the app root, discover its modules and generate all three entries. */
    configResolved(resolved) {
      const manifest = resolveRouteManifest(options, resolved)
      discovery = manifest.discovery

      // Start with the client-capable routes, then add the managed components to the same set.
      const files = resolveRouteFiles(resolved, manifest.routes, splitModules)
      routeIds = new Set(files.byFilename.values())

      components.clear()
      for (const [id, component] of discoverComponents(resolved, routeIds)) {
        components.set(id, component)
        splitModules.add(id)
      }

      entrySources = generateEntries(resolved.root, options, manifest.routes, files, components)
      outputDirectory = resolve(resolved.root, resolved.build.outDir)
    },

    configureServer(server) {
      if (server.config.server.watch === null) return

      watchComponents(server)
      if (discovery) watchRoutes(server, discovery.directory, discovery.routes)
    },

    /** Vite may request a virtual entry by its original name or its resolved name with the `\0` prefix. */
    resolveId(source) {
      // The development bootstrap may already have the resolved virtual ID.
      const id = source.startsWith('\0') ? source : '\0' + source
      if (entrySources.has(id)) return id
    },

    load(id) {
      return entrySources.get(id)
    },

    /** Write the `server.mjs` entry that the standalone server loads and mark the build output as ESM. */
    async writeBundle(result, bundle) {
      if (this.environment.name !== 'rsc') return

      const entry = Object.values(bundle).find((item) => item.type === 'chunk' && item.isEntry && item.name === 'index')
      if (!entry || !result.dir) this.error('Could not locate the built Waypoint request handler.')

      // The standalone server opens this portable Fetch entry. plugin-rsc owns the
      // layout and relative imports of the actual environment bundles underneath it.
      const entryPath = normalizePath(relative(outputDirectory, join(result.dir, entry.fileName)))

      await mkdir(outputDirectory, { recursive: true })
      await Promise.all([
        writeFile(join(outputDirectory, 'server.mjs'), `export { default } from ${JSON.stringify('./' + entryPath)}\n`),
        writeFile(join(outputDirectory, 'package.json'), '{"type":"module"}\n'),
      ])
    },
  }
}

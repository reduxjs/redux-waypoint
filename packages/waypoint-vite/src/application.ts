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
import { containsPath, isBeneath, isIgnoredEntry } from './route-paths'

/** A manifest discovered from routesDir, which development watches for added and removed modules. */
type RouteDiscovery = { directory: string; routes: RouteManifest }

/** Resolve the configured routesDir, which must name a directory beneath the Vite root. */
function routesDirectory(config: ResolvedConfig, name = 'routes') {
  const directory = resolve(config.root, name)

  if (!name.trim() || isAbsolute(name) || !isBeneath(config.root, directory)) {
    throw new Error(`Expected routesDir to name a directory beneath the Vite root, received "${name}".`)
  }

  return directory
}

/** Use the configured manifest, or discover one from routesDir. */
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

/** Discovery orders nodes deterministically, so a positional comparison detects any added, removed, or moved module. */
function sameRouteFiles(next: RouteManifest, current: RouteManifest) {
  if (next.length !== current.length) return false

  return next.every((node, position) => node.file === current[position]?.file)
}

/** Whether two discoveries found the same managed components with the same loader flags. */
function sameComponents(next: ReadonlyMap<string, ComponentFile>, current: ReadonlyMap<string, ComponentFile>) {
  if (next.size !== current.size) return false

  return [...next].every(([id, component]) => current.get(id)?.loader === component.loader)
}

/**
 * Rebuild the three environment graphs together when the set of route modules changes.
 * Ordinary edits (including edits to companions) stay with Vite's module HMR.
 */
function watchRoutes(server: ViteDevServer, directory: string, routes: RouteManifest) {
  const { root, logger } = server.config
  let invalid = false

  /** Restart when rediscovery finds a changed route module set or recovers from an error it reported. */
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

  /** Whether a watcher event can change the discovered route manifest. */
  function affectsRoutes(event: string, path: string) {
    // Creating or removing the routes directory, or any directory above it, replaces the whole tree.
    const replacesDirectory = event === 'addDir' || event === 'unlinkDir'
    if (replacesDirectory && containsPath(path, directory)) return true

    // Inside the tree, only adding or removing route modules changes the manifest.
    // A removed directory may take modules with it, while a new empty one adds none.
    if (event !== 'add' && event !== 'unlink' && event !== 'unlinkDir') return false
    if (!containsPath(directory, path)) return false

    const segments = relative(directory, path).split(sep)
    if (segments.some((segment) => isIgnoredEntry(segment))) return false

    return event === 'unlinkDir' || isRouteFile(basename(path))
  }

  server.watcher.on('all', (event, path) => {
    if (affectsRoutes(event, path)) refresh()
  })

  // Include files created between config resolution and the watcher's initial scan.
  server.watcher.once('ready', refresh)
  refresh()
}

/** Resolve the route manifest and managed components, then serve and emit the generated application entries. */
export function applicationEntries(
  options: WaypointOptions,
  splitModules: Set<string>,
  components: Map<string, ComponentFile>,
): Plugin {
  let entrySources: ReadonlyMap<string, string>
  let routeIds: Set<string>
  let outputDirectory: string
  let discovery: RouteDiscovery | undefined

  /** Restart when a component becomes managed or ordinary, or gains or loses a loader, to regenerate its facades. */
  function watchComponents(server: ViteDevServer) {
    const directory = join(server.config.root, 'components')
    let invalid = false

    /** Restart when rediscovery finds changed managed components or recovers from an error it reported. */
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

    /** Configure the rsc, ssr, and client environments, and force production React in builds. */
    config(config, { command }) {
      const outDir = config.build?.outDir ?? 'dist'

      /**
       * Options that bundle a server environment and its dependencies into its own outDir subdirectory.
       * plugin-rsc loads the other server entry by its .js filename. Vite would
       * otherwise choose .mjs when the application has no type: module manifest.
       */
      const serverEnvironment = (name: 'rsc' | 'ssr') => ({
        build: { outDir: join(outDir, name), rolldownOptions: { output: { entryFileNames: '[name].js' } } },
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
          rsc: serverEnvironment('rsc'),
          ssr: serverEnvironment('ssr'),
          client: {
            build: { outDir: join(outDir, 'client') },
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

    /** Resolve routes and managed components, refill the split-module set, and generate the entry sources. */
    configResolved(resolved) {
      const manifest = resolveRouteManifest(options, resolved)
      discovery = manifest.discovery

      // Refills splitModules with the client-capable routes. Managed components join them below.
      const files = resolveRouteFiles(resolved, manifest.routes, splitModules)
      routeIds = new Set(files.byFilename.values())

      components.clear()
      for (const [id, component] of discoverComponents(resolved, routeIds)) {
        components.set(id, component)
        splitModules.add(id)
      }

      entrySources = generateEntries(resolved.root, options.store, manifest.routes, files, components)
      outputDirectory = resolve(resolved.root, resolved.build.outDir)
    },

    /** Watch discovered routes and managed components for changes that require a restart. */
    configureServer(server) {
      if (server.config.server.watch === null) return

      watchComponents(server)
      if (discovery) watchRoutes(server, discovery.directory, discovery.routes)
    },

    /** Resolve the virtual entry modules, with or without their \0 prefix. */
    resolveId(source) {
      // The development bootstrap may already have the resolved virtual ID.
      const id = source.startsWith('\0') ? source : '\0' + source
      if (entrySources.has(id)) return id
    },

    /** Serve the generated source of each virtual entry. */
    load(id) {
      return entrySources.get(id)
    },

    /** After the rsc build, write a server.mjs that re-exports the request handler, plus an ESM package.json. */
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

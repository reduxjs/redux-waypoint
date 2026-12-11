import type { RouteManifest } from '@reduxjs/waypoint'
import type { Plugin, ResolvedConfig, ViteDevServer } from 'vite'

import type { ComponentFile, ComponentRegistry } from './component-files'
import type { WaypointOptions } from './index'

import { mkdir, writeFile } from 'node:fs/promises'
import { basename, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { normalizePath } from 'vite'

import { generateEntries } from './application-entries'
import { resolveApplicationFiles } from './application-files'
import { discoverComponents, isComponentSource } from './component-files'
import { discoverRoutes, routeModuleName } from './discovery'
import { resolveRouteFiles } from './route-modules'
import { containsPath, isBeneath, isIgnoredEntry, physicalPath } from './route-paths'

/** The dev server rescans this directory to see whether its route manifest has changed. */
type RouteDiscovery = { directory: string; routes: RouteManifest }

/** Route and component directory options are relative to the Vite root and must stay beneath it. */
function moduleDirectory(
  root: string,
  option: 'routesDir' | 'componentsDir',
  name = option === 'routesDir' ? 'routes' : 'components',
) {
  if (typeof name !== 'string' || !name.trim() || isAbsolute(name) || !isBeneath(root, resolve(root, name))) {
    throw new Error(`Expected ${option} to name a directory beneath the Vite root, received "${name}".`)
  }
  return resolve(root, name)
}

/** Use the app's explicit routes if supplied. Otherwise scan its routes directory. */
function resolveRouteManifest(options: WaypointOptions, config: ResolvedConfig) {
  if (options.routes === undefined) {
    const directory = moduleDirectory(config.root, 'routesDir', options.routesDir)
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
  const { root } = server.config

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

  watchDiscovery(
    server,
    affectsRoutes,
    () => !sameRouteFiles(discoverRoutes(root, directory, server.config.publicDir), routes),
  )
}

/** Keep Vite's graphs together when a scan changes. Keep watching on an invalid edit so correcting it recovers. */
function watchDiscovery(
  server: ViteDevServer,
  affected: (event: string, path: string) => boolean,
  changed: () => boolean,
) {
  let problem: Error | undefined

  function refresh() {
    try {
      if (!changed() && !problem) return
    } catch (error) {
      problem = error instanceof Error ? error : new Error(String(error))
      const { message } = problem
      server.config.logger.error(message)
      server.environments.client.hot.send({ type: 'error', err: { message, stack: '' } })
      return
    }
    void server.restart().catch((error: Error) => server.config.logger.error(error.message))
  }

  server.watcher.on('all', (event, path) => {
    if (affected(event, path)) refresh()
  })
  // Include files created between config resolution and the watcher's initial scan.
  server.watcher.once('ready', refresh)
  refresh()
  return () => problem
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
  components: ComponentRegistry,
): Plugin {
  let entrySources: ReadonlyMap<string, string>
  let routeIds: Set<string>
  let outputDirectory: string
  let discovery: RouteDiscovery | undefined
  let modules: ReturnType<typeof resolveApplicationFiles>
  let componentsDir: string
  let useDefaultCors: boolean

  return {
    name: 'waypoint:application',

    /** Give each environment its own build output and use production React for deployed apps. */
    config(config, { command }) {
      useDefaultCors = config.server?.cors === undefined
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
      modules = resolveApplicationFiles(resolved, options)

      if (modules.store) {
        const deps = resolved.environments.client!.optimizeDeps
        const configured = deps.entries ?? []
        const storeEntry = scanPattern(relative(resolved.root, modules.store))
        deps.entries = Array.isArray(configured) ? [...configured, storeEntry] : [configured, storeEntry]
      }

      // Forward preflights only when application middleware can answer them, preserving explicit CORS policies.
      if (
        resolved.command === 'serve' &&
        modules.middleware &&
        useDefaultCors &&
        typeof resolved.server.cors === 'object'
      ) {
        resolved.server.cors.preflightContinue = true
      }

      const manifest = resolveRouteManifest(options, resolved)
      const files = resolveRouteFiles(resolved, manifest.routes)
      const directory = moduleDirectory(resolved.root, 'componentsDir', options.componentsDir)
      const routeFiles = new Set(files.byFilename.values())
      const discovered = discoverComponents(resolved, routeFiles, directory)

      // Publish a complete set of bindings only after both scans succeed.
      discovery = manifest.discovery
      routeIds = routeFiles
      componentsDir = directory
      components.directory = resolved.resolve.preserveSymlinks ? directory : physicalPath(directory)
      components.files.clear()
      splitModules.clear()
      for (const id of files.clientIds) splitModules.add(id)
      for (const [id, component] of discovered) {
        components.files.set(id, component)
        splitModules.add(id)
      }

      entrySources = generateEntries(modules, manifest.routes, files, components.files)
      outputDirectory = resolve(resolved.root, resolved.build.outDir)
    },

    configureServer(server) {
      if (server.config.server.watch === null) return

      const selected = modules
      for (const file of selected.candidates) {
        if (!containsPath(server.config.root, file)) server.watcher.add(file)
      }
      const configurationError = watchDiscovery(
        server,
        (_event, path) => selected.candidates.has(normalizePath(path)),
        () => {
          const next = resolveApplicationFiles(server.config, options)
          return next.store !== selected.store || next.middleware !== selected.middleware
        },
      )
      // During an invalid edit, do not serve an application with an obsolete store or middleware chain.
      server.middlewares.use((_req, _res, next) => next(configurationError()))

      watchDiscovery(
        server,
        (event, path) => {
          const inside = containsPath(componentsDir, path) || containsPath(components.directory, path)
          if (event === 'addDir' || event === 'unlinkDir') return inside || containsPath(path, componentsDir)
          return inside && isComponentSource(basename(path))
        },
        () => !sameComponents(discoverComponents(server.config, routeIds, componentsDir), components.files),
      )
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

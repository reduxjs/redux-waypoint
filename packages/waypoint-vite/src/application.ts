import type { InlineConfig, Plugin, ResolvedConfig, ViteDevServer } from 'vite'

import type { ModuleDirectory } from './application-discovery'
import type { BuildState } from './build-state'
import type { WaypointOptions } from './index'
import type { TypegenConfig } from './typegen'

import { mkdir, writeFile } from 'node:fs/promises'
import { basename, join, relative, resolve, sep } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { normalizePath } from 'vite'

import { ssrInput } from './application-entries'
import { discoverBuildState, sameBuildBindings } from './build-state'
import { isComponentSource, routeModuleName } from './module-filenames'
import { containsPath, isIgnoredEntry } from './route-paths'
import { generateApplicationTypes, typegenRequest } from './typegen'

function affectsDirectory(
  event: string,
  path: string,
  directory: ModuleDirectory,
  isCandidate: (name: string) => boolean,
) {
  const directoryEvent = event === 'addDir' || event === 'unlinkDir'

  for (const root of [directory.path, directory.physical]) {
    if (containsPath(path, root)) return true
    if (!containsPath(root, path)) continue
    if (relative(root, path).split(sep).some(isIgnoredEntry)) continue

    return directoryEvent || isCandidate(basename(path))
  }

  return false
}

interface DevelopmentSession {
  writing: Promise<void>
  refreshAfterRestart(outputChanged: boolean): void
}

// Vite reuses the inline config when restarting, including for edits to vite.config.ts. The new
// watcher can start before the old one closes. Hand off pending writes and edits per application.
const developmentServers = new WeakMap<InlineConfig, DevelopmentSession>()

/** Rebuild all three graphs together. Leave ordinary source edits to Vite's module HMR. */
function serveApplication(
  server: ViteDevServer,
  options: WaypointOptions,
  current: BuildState,
  update: (next: BuildState) => void,
) {
  const { config } = server
  let generationFailed = false

  // A declaration error should leave the running application usable with its fallback types.
  async function generate(previous?: Promise<void>) {
    if (previous) await previous

    try {
      await generateApplicationTypes(config, current.modules, 'write')
      generationFailed = false
    } catch (error) {
      generationFailed = true
      config.logger.error(`Could not generate waypoint.d.ts: ${error instanceof Error ? error.message : error}`)
    }
  }

  // configureServer runs once for all environments. Even servers without a watcher get the initial file.
  const previous = developmentServers.get(config.inlineConfig)
  const session = { writing: generate(previous?.writing), refreshAfterRestart }
  developmentServers.set(config.inlineConfig, session)
  if (config.server.watch === null) return session.writing

  for (const file of current.application.candidates) {
    if (!containsPath(config.root, file)) server.watcher.add(file)
  }

  const output = normalizePath(join(config.root, 'waypoint.d.ts'))
  let problem: Error | undefined
  let routeConfig = current.routeConfig
  let revision = 0
  let restart: { edited: boolean; outputChanged: boolean } | undefined

  function refreshAfterRestart(outputChanged: boolean) {
    if (config.server.watch === null) return

    // The old watcher can coalesce saves to routes.ts or its imports while Vite is evaluating
    // them. The startup scans can reuse that stale manifest, so recheck it after the handoff.
    routeConfig = undefined
    void refresh(generationFailed || outputChanged)
  }

  async function refresh(retryGeneration = false) {
    if (restart) return

    // A later edit can finish evaluating its imports before an earlier one does.
    const scan = ++revision
    const stale = () =>
      scan !== revision || server.config !== config || developmentServers.get(config.inlineConfig) !== session

    try {
      const next = await discoverBuildState(config, options, routeConfig)

      // Finish publishing the previous snapshot before committing another one or handing off to a restart.
      await session.writing
      if (stale()) return

      if (!problem && sameBuildBindings(next, current)) {
        // An Inputs edit updates discovery without replacing the running module graphs.
        if (retryGeneration || !isDeepStrictEqual(next.modules, current.modules)) {
          current = next
          update(next)
          session.writing = generate()
        }

        routeConfig = next.routeConfig
        return
      }
    } catch (error) {
      if (stale()) return

      problem = error instanceof Error ? error : new Error(String(error))
      const { message } = problem
      server.config.logger.error(message)
      server.environments.client.hot.send({ type: 'error', err: { message, stack: '' } })
      return
    }

    // The replacement server owns the new bindings and their declarations. Vite keeps this watcher
    // alive until the replacement is ready, or continues using it if the restart fails.
    restart = { edited: false, outputChanged: false }
    try {
      await server.restart()
    } catch (error) {
      config.logger.error(error instanceof Error ? error.message : String(error))
    }

    const { edited, outputChanged } = restart
    restart = undefined

    // Vite swaps the server in place on success.
    const active = developmentServers.get(server.config.inlineConfig)
    if (server.config !== config) {
      active?.refreshAfterRestart(outputChanged)
      return
    }

    // If a later plugin failed after our configureServer hook, restore the original session
    // and wait for the replacement's last write before publishing its declarations again.
    if (active !== session) {
      developmentServers.set(config.inlineConfig, session)
      session.writing = generate(active?.writing)
    }

    // Retrying a failed restart without a corrective edit could start a restart loop.
    if (edited) refreshAfterRestart(outputChanged)
  }

  server.watcher.on('all', (event, path) => {
    const file = normalizePath(path)

    // Never feed our own writes back into discovery, even while recovering from a failed scan.
    // Retry if the developer moves aside a conflicting file or deletes the generated declarations.
    if (file === output && !generationFailed && event !== 'unlink') return
    if (/^\.waypoint-.*\.tmp$/.test(basename(file))) return

    if (restart) {
      restart.edited = true
      if (file === output) restart.outputChanged = true
      return
    }

    // Rescanning components or the store should not execute the route configuration again.
    if (routeConfig?.inputs.has(file)) routeConfig = undefined

    // The file that repairs a failed scan need not be in the last successful snapshot.
    if (
      file === output ||
      problem ||
      current.application.candidates.has(file) ||
      affectsDirectory(event, path, current.componentsDir, isComponentSource) ||
      (current.routesDir &&
        affectsDirectory(
          event,
          path,
          current.routesDir,
          (name) => event !== 'change' && routeModuleName(name) !== undefined,
        ))
    ) {
      void refresh(generationFailed || file === output)
    }
  })

  // Include files created between config resolution and the watcher's initial scan.
  server.watcher.once('ready', refresh)
  void refresh()

  // A failed rescan can invalidate both module boundaries and the application's middleware chain.
  server.middlewares.use((_request, _response, next) => next(problem))
  return session.writing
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
export function applicationEntries(options: WaypointOptions) {
  const builds = new WeakMap<ResolvedConfig, BuildState>()
  const defaultCors = Symbol('waypoint:default-cors')

  // A pending transform in the old graph can outlive config resolution for its replacement.
  function stateFor(config: ResolvedConfig) {
    const state = builds.get(config)
    if (!state) throw new Error('Waypoint build state is unavailable before configuration has resolved.')

    return state
  }

  const plugin: Plugin = {
    name: 'waypoint:application',

    /** Give each environment its own build output and use production React for deployed apps. */
    config(config, { command }) {
      // Vite fills in CORS defaults before configResolved. Keep the user's choice with this config through that merge.
      Object.assign(config, { [defaultCors]: config.server?.cors === undefined })
      const outDir = config.build?.outDir ?? 'dist'

      /**
       * plugin-rsc looks for a `.js` entry in each server build. Set the extension explicitly because Vite may
       * choose `.mjs` when the app has no `"type": "module"` declaration.
       */
      const serverEnvironment = (name: 'rsc' | 'ssr') => ({
        build: {
          outDir: join(outDir, name),
          rolldownOptions: {
            ...(name === 'ssr' && { input: ssrInput }),
            output: { entryFileNames: '[name].js' },
          },
        },
        resolve: { noExternal: true as const },
        // Keep the core's client boundaries visible to `rsc`, and share one copy of its modules in `ssr`: forms look up
        // actions that the runtime registers there. plugin-rsc excludes React packages it finds, but can miss the core.
        optimizeDeps: { exclude: ['@reduxjs/waypoint'] },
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
    async configResolved(resolved) {
      const next = await discoverBuildState(resolved, options)
      builds.set(resolved, next)

      // Vite's environment plugins still need the build state during config resolution. Return the
      // same scan to the CLI before any development-only work, particularly declaration writes.
      const inline: TypegenConfig = resolved.inlineConfig
      const request = inline[typegenRequest]
      if (request) {
        request.modules = next.modules
        return
      }

      const modules = next.application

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
        defaultCors in resolved &&
        resolved[defaultCors] === true &&
        typeof resolved.server.cors === 'object'
      ) {
        resolved.server.cors.preflightContinue = true
      }
    },

    configureServer(server) {
      const { config } = server
      return serveApplication(server, options, stateFor(config), (next) => builds.set(config, next))
    },

    /** Vite may request a virtual entry by its original name or its resolved name with the `\0` prefix. */
    resolveId(source) {
      // The development bootstrap may already have the resolved virtual ID.
      const id = source.startsWith('\0') ? source : '\0' + source
      if (stateFor(this.environment.getTopLevelConfig()).entrySources.has(id)) return id
    },

    load(id) {
      return stateFor(this.environment.getTopLevelConfig()).entrySources.get(id)
    },

    /** Write the `server.mjs` entry that the standalone server loads and mark the build output as ESM. */
    async writeBundle(result, bundle) {
      if (this.environment.name !== 'rsc') return

      const entry = Object.values(bundle).find((item) => item.type === 'chunk' && item.isEntry && item.name === 'index')
      if (!entry || !result.dir) this.error('Could not locate the built Waypoint request handler.')

      // The standalone server opens this portable Fetch entry. plugin-rsc owns the
      // layout and relative imports of the actual environment bundles underneath it.
      const config = this.environment.getTopLevelConfig()
      const outputDirectory = resolve(config.root, config.build.outDir)
      const entryPath = normalizePath(relative(outputDirectory, join(result.dir, entry.fileName)))

      await mkdir(outputDirectory, { recursive: true })
      await Promise.all([
        writeFile(join(outputDirectory, 'server.mjs'), `export { default } from ${JSON.stringify('./' + entryPath)}\n`),
        writeFile(join(outputDirectory, 'package.json'), '{"type":"module"}\n'),
      ])
    },
  }

  return { plugin, stateFor }
}

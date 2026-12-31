import type { Server } from '@reduxjs/waypoint-server'
import type { DevEnvironment, Plugin, ResolvedConfig, ViteDevServer } from 'vite'
import type { ModuleRunner } from 'vite/module-runner'

import type { BuildState } from './build-state'

import { Server as HttpServer } from 'node:http'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { isRunnableDevEnvironment } from 'vite'

/** Follow evaluated imports, including dynamic imports made by startup. Ordinary page edits keep the instance. */
function affectsServer(runner: ModuleRunner, entry: string, file: string) {
  const seen = new Set([entry])
  for (const id of seen) {
    const module = runner.evaluatedModules.getModuleById(id)
    if (module?.file === file) return true

    for (const dependency of module?.imports ?? []) seen.add(dependency)
  }

  return false
}

/** Use the same module runner as plugin-rsc's request handler so both see the same application resources. */
function manageApplication(server: ViteDevServer, environment: DevEnvironment, file: string) {
  if (!isRunnableDevEnvironment(environment)) {
    throw new Error('The Waypoint server entry requires a runnable Vite rsc environment.')
  }

  const { httpServer } = server
  const { runner } = environment
  const requests = new Set<Promise<void>>()
  let controller: AbortController | undefined
  let cleanup: Awaited<ReturnType<Server.Startup>>
  let ready = Promise.resolve()
  let closed = false

  async function start() {
    if (closed) return

    const entry = await runner.import<{ startup?: Server.Startup; fetch?: Server.Fetch }>(file)
    if ('fetch' in entry && typeof entry.fetch !== 'function') {
      throw new TypeError(`Export fetch as a function from "${file}".`)
    }
    if (closed || !('startup' in entry)) return
    if (typeof entry.startup !== 'function') throw new TypeError(`Export startup as a function from "${file}".`)
    if (!(httpServer instanceof HttpServer)) {
      throw new Error(
        'Waypoint startup requires a Node HTTP server. Disable Vite HTTPS and middlewareMode or move initialization to your host.',
      )
    }

    controller = new AbortController()
    try {
      const result = await entry.startup({ signal: controller.signal, server: httpServer })
      if (result !== undefined && typeof result !== 'function') {
        throw new TypeError('Return a cleanup function or nothing from startup.')
      }

      cleanup = result
    } catch (error) {
      controller.abort()
      throw error
    }
  }

  async function dispose() {
    controller?.abort()
    await Promise.all(requests)
    const release = cleanup
    cleanup = undefined
    await release?.()
  }

  // During a restart Vite configures the replacement first, then closes each old environment
  // before calling listen on the new ones. listen also finishes before the HTTP port opens.
  const listen = environment.listen.bind(environment)
  environment.listen = async (devServer) => {
    await listen(devServer)
    ready = start()
    await ready
  }

  function stop() {
    closed = true
    controller?.abort()
  }

  // Vite destroys HTTP sockets as soon as close starts. Let active responses finish first.
  const closeServer = server.close.bind(server)
  server.close = async () => {
    stop()
    await Promise.all(requests)
    await closeServer()
  }

  const close = environment.close.bind(environment)
  environment.close = async () => {
    stop()
    try {
      await ready.then(dispose, dispose)
    } finally {
      await close()
    }
  }

  function update(path: string) {
    if (closed || (path !== file && !affectsServer(runner, file, path))) return

    controller?.abort()
    ready = ready.then(dispose, dispose).then(() => {
      runner.clearCache()
      return start()
    })

    // plugin-rsc has already notified the browser. Don't let a second runner reload
    // discard the modules we just initialized.
    return ready.then(() => [])
  }

  // This post middleware runs after Vite's assets and before plugin-rsc dispatches a request.
  function install() {
    server.middlewares.use(async (_request, response, next) => {
      try {
        let current
        do {
          current = ready
          await current
        } while (current !== ready)

        if (response.destroyed) return
        if (closed) return response.writeHead(503).end()

        if (!controller) return next()

        const done = new Promise<void>((resolve) => response.once('close', resolve))
        requests.add(done)
        void done.then(() => requests.delete(done))
        next()
      } catch (error) {
        next(error)
      }
    })
  }

  return { update, install }
}

export function developmentServer(readModules: (config: ResolvedConfig) => BuildState): Plugin {
  const applications = new WeakMap<DevEnvironment, ReturnType<typeof manageApplication>>()

  return {
    name: 'waypoint:development-server',
    apply: 'serve',
    configureServer(server) {
      const { server: file } = readModules(server.config).application
      if (!file) return

      const rsc = server.environments.rsc!
      const application = manageApplication(server, rsc, file)
      applications.set(rsc, application)
      return application.install
    },
    async configurePreviewServer({ config }) {
      if (!readModules(config).application.server) return

      const bundle = pathToFileURL(resolve(config.root, config.build.outDir, 'server.mjs'))
      if ('startup' in (await import(bundle.href))) {
        throw new Error('Vite preview cannot run Waypoint startup. Run waypoint-server to serve the built application.')
      }
    },
    hotUpdate: {
      order: 'post',
      handler({ file }) {
        return applications.get(this.environment)?.update(file)
      },
    },
  }
}

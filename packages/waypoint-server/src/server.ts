import type { Server } from './index'

import { createNodeHandler } from '@reduxjs/waypoint-node'
import { statSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { withClientAssets } from './client-assets'

type ApplicationBundle = { default?: Parameters<typeof createNodeHandler>[0]; startup?: Server.Startup }

/** The CLI can signal shutdown even while initialization is still in progress. */
export async function startServer(controller: AbortController, rootDirectory: string, outDir = 'dist') {
  const buildDirectory = resolve(rootDirectory, outDir)
  const bundlePath = resolve(buildDirectory, 'server.mjs')

  if (!statSync(bundlePath, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(
      `Expected an application bundle at "${bundlePath}". Build the application before starting its server.`,
    )
  }

  const bundle: ApplicationBundle = await import(pathToFileURL(bundlePath).href)

  if (typeof bundle.default !== 'function') {
    throw new TypeError(`The application bundle "${bundlePath}" must default-export a request handler.`)
  }

  const handle = await withClientAssets(resolve(buildDirectory, 'client'), bundle.default)
  const listener = createNodeHandler(handle)
  const pending = new Set<Promise<void>>()

  const server = createServer((request, response) => {
    // close() stops new connections. An existing connection can still pipeline a request while its first one drains.
    if (!server.listening) {
      response.writeHead(503, { Connection: 'close' }).end()
      return
    }

    if (!bundle.startup) return listener(request, response)

    // Node types RequestListener as returning void, but our async adapter also awaits
    // response streaming and body cancellation, which can outlive the socket.
    const done = Promise.resolve(listener(request, response))
    pending.add(done)
    void done.finally(() => pending.delete(done))
  })

  controller.signal.throwIfAborted()
  if (!('startup' in bundle)) return server
  if (typeof bundle.startup !== 'function') throw new TypeError('The server entry must export startup as a function.')

  let cleanup: Awaited<ReturnType<Server.Startup>>
  try {
    cleanup = await bundle.startup({ signal: controller.signal, server })
    if (cleanup !== undefined && typeof cleanup !== 'function') {
      throw new TypeError('Return a cleanup function or nothing from startup.')
    }
  } catch (error) {
    controller.abort()
    throw error
  }

  // Node drains open responses, including streams. Share one completion with every close caller
  // and with Node's async disposer, which uses close(callback) internally.
  const close = server.close.bind(server)
  let closing: Promise<void> | undefined
  async function shutdown() {
    await new Promise<void>((resolve) => close(() => resolve()))
    await Promise.allSettled(pending)
    await cleanup?.()
  }

  server.close = (callback) => {
    closing ??= shutdown()
    controller.abort()
    closing.then(
      () => callback?.(),
      (error) => {
        if (callback) callback(error)
        else console.error(error)
      },
    )
    return server
  }

  return server
}

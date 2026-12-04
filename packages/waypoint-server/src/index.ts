import type { Server } from 'node:http'

import { createNodeHandler } from '@reduxjs/waypoint-node'
import { statSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { withClientAssets } from './client-assets'

type ApplicationBundle = { default?: Parameters<typeof createNodeHandler>[0] }

/**
 * Load an application's built Fetch handler and return an HTTP server ready for listen().
 * The caller owns the server's address and lifetime. By default the application root is the
 * current working directory.
 */
export async function createWaypointServer(rootDirectory = process.cwd()): Promise<Server> {
  const bundlePath = resolve(rootDirectory, 'dist/server.mjs')

  if (!statSync(bundlePath, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(
      `Expected an application bundle at "${bundlePath}". Build the application before starting its server.`,
    )
  }

  const bundle: ApplicationBundle = await import(pathToFileURL(bundlePath).href)

  if (typeof bundle.default !== 'function') {
    throw new TypeError(`The application bundle "${bundlePath}" must default-export a request handler.`)
  }

  const handle = await withClientAssets(resolve(rootDirectory, 'dist/client'), bundle.default)
  return createServer(createNodeHandler(handle))
}

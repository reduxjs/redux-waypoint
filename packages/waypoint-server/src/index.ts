import type { Server } from 'node:http'

import { createNodeHandler } from '@reduxjs/waypoint-node'
import { statSync } from 'node:fs'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

import { withClientAssets } from './client-assets'

/**
 * Load an application's built Fetch handler and return an HTTP server ready for listen().
 * The caller owns the server's address and lifetime. By default the application root is the
 * current working directory.
 */
export async function createWaypointServer(rootDirectory = process.cwd()): Promise<Server> {
  const filename = resolve(rootDirectory, 'dist/server.mjs')
  if (!statSync(filename, { throwIfNoEntry: false })?.isFile()) {
    throw new Error(
      `Expected an application bundle at "${filename}". Build the application before starting its server.`,
    )
  }

  const entry: { default?: Parameters<typeof createNodeHandler>[0] } = await import(pathToFileURL(filename).href)
  if (typeof entry.default !== 'function') {
    throw new TypeError(`The application bundle "${filename}" must default-export a request handler.`)
  }

  const handle = await withClientAssets(resolve(rootDirectory, 'dist/client'), entry.default)
  return createServer(createNodeHandler(handle))
}

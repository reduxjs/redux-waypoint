import type { Server as HttpServer } from 'node:http'

import { startServer } from './server'

/** Named exports of an application's server.ts or server.js entry. */
export declare namespace Server {
  /** Run once before listening. Return cleanup to release shared resources after requests drain. */
  type Startup = (context: { signal: AbortSignal; server: HttpServer }) => void | Cleanup | Promise<void | Cleanup>

  /** Answer a request directly or pass it to Waypoint to run middleware and route handling. */
  type Fetch = (request: Request, waypoint: (request: Request) => Promise<Response>) => Response | Promise<Response>
}

type Cleanup = () => void | Promise<void>

/**
 * Load the application and await startup before returning an HTTP server ready for listen().
 * The caller owns the address and lifetime. Use close(callback) or await async disposal to wait for cleanup.
 */
export function createWaypointServer(rootDirectory = process.cwd(), outDir = 'dist'): Promise<HttpServer> {
  return startServer(new AbortController(), rootDirectory, outDir)
}

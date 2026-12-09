#!/usr/bin/env node
import type { Server } from 'node:http'

import { once } from 'node:events'

import { createWaypointServer } from './index'

const host = process.env.HOST || '127.0.0.1'
const configuredPort = process.env.PORT || '3000'
const port = Number(configuredPort)

if (!/^\d+$/.test(configuredPort) || port > 65535) {
  throw new Error(`PORT must be an integer from 0 to 65535. Received "${configuredPort}".`)
}

let server: Server | undefined
let draining = false

function shutdown() {
  if (draining) return
  draining = true

  // A signal during bundle loading has no requests to drain.
  if (!server?.listening) process.exit(0)

  // Release keep-alive connections promptly when their active responses finish.
  server.keepAliveTimeout = 1
  server.keepAliveTimeoutBuffer = 0
  server.close(() => process.exit(0))

  // A stuck stream or an application-owned handle must not keep the CLI alive past the grace period.
  setTimeout(() => process.exit(1), 5_000).unref()
}

process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

server = await createWaypointServer(process.cwd(), process.env.WAYPOINT_OUT_DIR || undefined)

server.listen(port, host)
await once(server, 'listening')

const address = server.address()

if (address && typeof address !== 'string') {
  const hostname = address.family === 'IPv6' ? `[${address.address}]` : address.address
  console.log(`Listening at http://${hostname}:${address.port}`)
}

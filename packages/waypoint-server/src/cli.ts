#!/usr/bin/env node
import { once } from 'node:events'

import { startServer } from './server'

const host = process.env.HOST || '127.0.0.1'
const configuredPort = process.env.PORT || '3000'
const port = Number(configuredPort)

if (!/^\d+$/.test(configuredPort) || port > 65535) {
  throw new Error(`PORT must be an integer from 0 to 65535. Received "${configuredPort}".`)
}

const controller = new AbortController()
const starting = startServer(controller, process.cwd(), process.env.WAYPOINT_OUT_DIR || undefined).catch((error) => {
  if (controller.signal.aborted && error === controller.signal.reason) process.exit(0)
  throw error
})

async function shutdown() {
  if (controller.signal.aborted) return

  // One deadline covers interrupted startup, open streams, upgraded connections and cleanup.
  setTimeout(() => process.exit(1), 5_000)
  controller.abort()

  const server = await starting
  server.keepAliveTimeout = 1
  server.keepAliveTimeoutBuffer = 0
  await server[Symbol.asyncDispose]()
  process.exit(0)
}

process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)

// Before listen(), neither a pending promise nor a signal handler keeps Node alive.
// Keep the CLI available for SIGINT and SIGTERM even if startup has no open handles.
const keepAlive = setInterval(() => {}, 60_000)
const server = await starting.finally(() => clearInterval(keepAlive))

if (!controller.signal.aborted) {
  server.listen(port, host)
  await once(server, 'listening')

  const address = server.address()
  if (address && typeof address !== 'string') {
    const hostname = address.family === 'IPv6' ? `[${address.address}]` : address.address
    console.log(`Listening at http://${hostname}:${address.port}`)
  }
}

#!/usr/bin/env node
import { createWaypointServer } from '@reduxjs/waypoint-server'
import { once } from 'node:events'

const host = process.env.HOST || '127.0.0.1'
const configuredPort = process.env.PORT ?? '3000'
const port = Number(configuredPort)

if (!/^\d+$/.test(configuredPort) || port > 65535) {
  throw new Error(`PORT must be an integer from 0 to 65535. Received "${configuredPort}".`)
}

const server = await createWaypointServer()
server.listen(port, host)
await once(server, 'listening')

const address = server.address()
if (address && typeof address !== 'string') {
  const hostname = address.family === 'IPv6' ? `[${address.address}]` : address.address
  console.log(`Listening at http://${hostname}:${address.port}`)
}

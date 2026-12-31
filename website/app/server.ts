import type { Server } from '@reduxjs/waypoint-server'

import { exports as ctx } from 'cloudflare:workers'

import { allowedOrigin } from './cursors/messages.server'

export { CursorRoom } from './cursors/room.server'

export const fetch: Server.Fetch = (request, waypoint) => {
  const url = new URL(request.url)
  if (url.pathname !== '/cursors/home') return waypoint(request)

  if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
    return new Response(null, { status: 426 })
  }

  if (!allowedOrigin(url, request.headers.get('Origin'))) return new Response(null, { status: 403 })

  return ctx.CursorRoom.getByName('home').fetch(request)
}

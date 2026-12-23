import handleRequest from '@reduxjs/waypoint-cloudflare/handler'

import { allowedOrigin } from './messages'

export { CursorRoom } from './room'

export default {
  fetch(request, _env, ctx) {
    const url = new URL(request.url)
    if (url.pathname !== '/cursors/home') return handleRequest(request)

    if (request.method !== 'GET' || request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') {
      return new Response(null, { status: 426 })
    }

    if (!allowedOrigin(url, request.headers.get('Origin'))) return new Response(null, { status: 403 })

    return ctx.exports.CursorRoom.getByName('home').fetch(request)
  },
} satisfies ExportedHandler

import type { RequestMiddleware } from '@reduxjs/waypoint'

import { createCookie } from '@reduxjs/waypoint'

import { summaryArchive } from './packed-store'

/** Only the server build may have the archive's text, which the client asset check looks for. */
const openArchive: RequestMiddleware = ({ context }) => {
  context.set(summaryArchive, { read: async () => 'packed-query-implementation-only' })
}

const theme = createCookie('packed-theme')
const notice = createCookie('packed-notice')

const markResponse: RequestMiddleware = async ({ request }, next) => {
  const response = await next()
  response.headers.set('X-Packed-Middleware', 'app')

  if (theme.get(request) === 'dark') {
    theme.set(response.headers, 'dark')
    notice.clear(response.headers)
  }
}

const echoUpload: RequestMiddleware = async ({ request }) => {
  if (new URL(request.url).pathname !== '/upload') return
  if (request.method === 'OPTIONS' && request.headers.get('Origin') === 'https://client.example') {
    return new Response(null, {
      status: 204,
      headers: { 'Access-Control-Allow-Origin': 'https://client.example', 'Access-Control-Allow-Methods': 'PUT' },
    })
  }
  if (request.method === 'PUT') {
    return new Response(await request.text(), { status: 201 })
  }
}

export const middleware: RequestMiddleware[] = [echoUpload, openArchive, markResponse]

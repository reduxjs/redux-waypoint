import type { RequestMiddleware } from '@reduxjs/waypoint'

import { apiOrigin } from './feed-api'
import { readActivityPage, readAuthors } from './feed.server'

const activityPath = /^\/api\/projects\/(?<projectId>[^/]+)\/activity$/

/**
 * A small JSON API for RTK Query. Application middleware runs before Waypoint matches a page, so it can answer these
 * requests itself. Every other request continues to the pages.
 */
const jsonApi: RequestMiddleware = ({ request }) => {
  const url = new URL(request.url)
  if (!url.pathname.startsWith('/api/')) return
  // Waypoint sends the same headers for HEAD and omits the response body.
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } })
  }

  const projectId = activityPath.exec(url.pathname)?.groups?.projectId
  if (projectId) {
    const page = readActivityPage(decodeURIComponent(projectId), Number(url.searchParams.get('page') ?? 0))
    return page ? Response.json(page) : Response.json({ message: 'Unknown project' }, { status: 404 })
  }

  if (url.pathname === '/api/authors') {
    return Response.json(readAuthors(url.searchParams.get('ids')?.split(',') ?? []))
  }

  return Response.json({ message: 'Not found' }, { status: 404 })
}

/** Tell server-side queries where the API is. */
const origin: RequestMiddleware = ({ request, context }) => {
  context.set(apiOrigin, new URL(request.url).origin)
}

export const middleware: RequestMiddleware[] = [jsonApi, origin]

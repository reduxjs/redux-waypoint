import type { RequestMiddleware } from '@reduxjs/waypoint'

export const viewerMiddleware: RequestMiddleware[] = [
  ({ request }) => {
    if (!request.headers.has('x-viewer')) return new Response(null, { status: 401 })
  },
]

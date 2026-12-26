import type { RequestMiddleware } from '@reduxjs/waypoint'

export const middleware: RequestMiddleware[] = [
  ({ request }) => {
    if (request.headers.has('X-Private')) return new Response('Private', { status: 401 })
  },
]

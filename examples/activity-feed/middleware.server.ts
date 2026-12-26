import type { RequestMiddleware } from '@reduxjs/waypoint'

import { apiOrigin } from './feed-api'

/** Tell server-side queries where the API is. */
const origin: RequestMiddleware = ({ request, context }) => {
  context.set(apiOrigin, new URL(request.url).origin)
}

export const middleware: RequestMiddleware[] = [origin]

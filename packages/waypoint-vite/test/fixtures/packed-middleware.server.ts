import type { RequestMiddleware } from '@reduxjs/waypoint'

import { summaryArchive } from './packed-store'

/** Only the server build may have the archive's text, which the client asset check looks for. */
const openArchive: RequestMiddleware = ({ context }) => {
  context.set(summaryArchive, { read: async () => 'packed-query-implementation-only' })
}

const markResponse: RequestMiddleware = async (_args, next) => {
  const response = await next()
  response.headers.set('X-Packed-Middleware', 'app')
}

export const middleware: RequestMiddleware[] = [openArchive, markResponse]

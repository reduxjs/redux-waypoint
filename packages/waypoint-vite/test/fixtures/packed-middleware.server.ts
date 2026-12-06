import type { RequestMiddleware } from '@reduxjs/waypoint'

const markResponse: RequestMiddleware = async (_args, next) => {
  const response = await next()
  response.headers.set('X-Packed-Middleware', 'app')
}

export const middleware: RequestMiddleware[] = [markResponse]

import type { RequestErrorReporter, RequestMiddleware } from '@reduxjs/waypoint'

import { serviceToken, viewer } from './keys'

type Session = { name: string; token: string }

/** Ask the session service who sent the request. The tests serve it at the request's origin. */
const lookUpSession: RequestMiddleware = async ({ request, context }) => {
  const response = await fetch(new URL('/session', request.url), {
    headers: { cookie: request.headers.get('cookie') ?? '' },
    signal: request.signal,
  })
  const session = response.ok ? ((await response.json()) as Session) : null

  context.set(viewer, session && { name: session.name })
  if (session) context.set(serviceToken, session.token)
}

export const middleware: RequestMiddleware[] = [lookUpSession]

/** The integration fixture records which request produced a server failure. */
export const reportError: RequestErrorReporter = (error, { request, phase, file }) => {
  console.warn('server-error-fixture', error, request.url, phase, file)
}

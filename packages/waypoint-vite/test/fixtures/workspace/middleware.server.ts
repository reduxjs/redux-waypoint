import type { RequestMiddleware } from '@reduxjs/waypoint'

import { currentUser, readCookie, serviceOrigin, serviceToken, sessionCookie, users } from './session'

/** Identify the user from the session cookie. Anonymous requests set every key too, so readers never fail. */
const session: RequestMiddleware = ({ request, context }) => {
  const id = readCookie(request, sessionCookie)
  const user = users.find((candidate) => candidate.id === id) ?? null

  context.set(currentUser, user)
  // The test project service accepts any `demo-token-` credential for members.
  context.set(serviceToken, user && `demo-token-${user.id}`)
  context.set(serviceOrigin, process.env.PROJECT_SERVICE_ORIGIN ?? '')
}

export const middleware: RequestMiddleware[] = [session]

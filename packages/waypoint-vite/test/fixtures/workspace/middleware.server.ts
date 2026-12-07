import type { RequestMiddleware } from '@reduxjs/waypoint'

import { currentUser, serviceOrigin, serviceToken, sessionCookie, users } from './session'

function readCookie(request: Request, name: string) {
  for (const cookie of request.headers.get('Cookie')?.split(';') ?? []) {
    const [key, value] = cookie.trim().split('=')
    if (key === name) return value
  }
}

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

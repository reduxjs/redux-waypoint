import type { RequestMiddleware } from '@reduxjs/waypoint'

import { currentUser, demoUsers, serviceToken, sessionCookie } from './session'

function readCookie(request: Request, name: string) {
  for (const cookie of request.headers.get('Cookie')?.split(';') ?? []) {
    const [key, value] = cookie.trim().split('=')
    if (key === name) return value
  }
}

/** Identify the demo user from the session cookie. Anonymous requests set both keys too, so readers never fail. */
const session: RequestMiddleware = async ({ request, context }, next) => {
  const id = readCookie(request, sessionCookie)
  const user = demoUsers.find((demoUser) => demoUser.id === id) ?? null

  context.set(currentUser, user)
  // The example's project service accepts this demo credential. A real application would use the user's own token.
  context.set(serviceToken, user && `demo-token-${user.id}`)

  if (!user) return

  // A signed-in page can show the user's own data. `no-store` keeps the browser's cache and back/forward cache from
  // showing it again after sign-out.
  const response = await next()
  if (!response.headers.has('Cache-Control')) response.headers.set('Cache-Control', 'no-store')
}

export const middleware: RequestMiddleware[] = [session]

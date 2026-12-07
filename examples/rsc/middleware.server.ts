import type { RequestMiddleware } from '@reduxjs/waypoint'

import { currentUser, demoUsers, serviceOrigin, serviceToken, sessionCookie } from './session'

function readCookie(request: Request, name: string) {
  for (const cookie of request.headers.get('Cookie')?.split(';') ?? []) {
    const [key, value] = cookie.trim().split('=')
    if (key === name) return value
  }
}

/** Identify the demo user from the session cookie. Anonymous requests set both keys too, so readers never fail. */
const session: RequestMiddleware = async ({ request, context }, next) => {
  // Demo only: the cookie is trusted as is. A real application verifies a signed session or token here.
  const id = readCookie(request, sessionCookie)
  const user = demoUsers.find((demoUser) => demoUser.id === id) ?? null

  context.set(currentUser, user)
  // Demo only: the example's project service accepts this made-up credential. A real application uses a token issued
  // to the signed-in user.
  context.set(serviceToken, user && `demo-token-${user.id}`)
  context.set(serviceOrigin, process.env.PROJECT_SERVICE_ORIGIN ?? '')

  if (!user) return

  // A signed-in page can show the user's own data. `no-store` keeps the browser's cache and back/forward cache from
  // showing it again after sign-out.
  const response = await next()
  if (!response.headers.has('Cache-Control')) response.headers.set('Cache-Control', 'no-store')
}

export const middleware: RequestMiddleware[] = [session]

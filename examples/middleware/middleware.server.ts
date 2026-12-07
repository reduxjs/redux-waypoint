import type { RequestMiddleware } from '@reduxjs/waypoint'

import { findUser } from './notebook.server'
import { currentUser, sessionCookie } from './session'

function readCookie(request: Request, name: string) {
  for (const cookie of request.headers.get('Cookie')?.split(';') ?? []) {
    const [key, value] = cookie.trim().split('=')
    if (key === name) return value
  }
}

/**
 * Runs before every request, including action posts, and tells the routes who is asking. Every request sets
 * `currentUser`, to null for a visitor, because reading a key that no middleware set throws.
 */
const session: RequestMiddleware = async ({ request, context }, next) => {
  // DEMO ONLY: the cookie is trusted as it arrives. A real application verifies a signed session here.
  const user = findUser(readCookie(request, sessionCookie))
  context.set(currentUser, user)

  if (!user) return

  // A signed-in page shows private notes. `no-store` keeps the browser from showing them again after sign-out, for
  // example from its back/forward cache.
  const response = await next()
  response.headers.set('Cache-Control', 'no-store')
}

export const middleware: RequestMiddleware[] = [session]

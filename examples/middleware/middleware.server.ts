import type { RequestMiddleware } from '@reduxjs/waypoint'

import { documentNonce } from '@reduxjs/waypoint'
import { randomBytes } from 'node:crypto'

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

/** The document GET, including the GET that renders an invalid native submission, owns the policy. */
const scriptPolicy: RequestMiddleware = async ({ request, context }, next) => {
  if (request.method !== 'GET') return

  const nonce = randomBytes(18).toString('base64')
  context.set(documentNonce, nonce)

  const response = await next()
  if (response.headers.get('Content-Type')?.startsWith('text/html')) {
    response.headers.set('Content-Security-Policy', `script-src 'nonce-${nonce}' 'strict-dynamic'`)
  }
}

export const middleware: RequestMiddleware[] = [session, scriptPolicy]

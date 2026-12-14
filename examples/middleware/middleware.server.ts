import type { RequestMiddleware } from '@reduxjs/waypoint'

import { documentNonce } from '@reduxjs/waypoint'
import { randomBytes } from 'node:crypto'

import { signedInUsers } from './notebook.server'
import { currentUser, sessionCookie } from './session'

/**
 * Runs before every request, including action posts, and tells the routes who is asking. Every request sets
 * `currentUser`, to null for a visitor, because reading a key that no middleware set throws.
 */
const session: RequestMiddleware = async ({ request, context }, next) => {
  const id = sessionCookie.get(request)
  const user = id ? signedInUsers.get(id) : undefined
  context.set(currentUser, user ?? null)

  if (!id || !user) return

  const response = await next()
  response.headers.set('Cache-Control', 'no-store')

  // Renew on visits only. A sign-out POST must keep the action's expired cookie.
  if (request.method === 'GET') sessionCookie.set(response.headers, id)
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

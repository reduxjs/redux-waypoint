import type { RequestMiddleware } from '@reduxjs/waypoint'

import { documentAttributes, documentNonce, documentRendering } from '@reduxjs/waypoint'
import { randomBytes } from 'node:crypto'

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

const shell: RequestMiddleware = ({ request, context }) => {
  const path = new URL(request.url).pathname
  context.set(documentAttributes, {
    html: { lang: 'en', dir: 'ltr', 'data-document': path },
    head: { id: 'workspace-head' },
    body: { className: 'workspace', 'aria-label': 'Project workspace' },
  })
}

const scriptPolicy: RequestMiddleware = async ({ request, context }, next) => {
  if (!readCookie(request, 'test-csp')) return
  if (new URL(request.url).searchParams.has('complete')) context.set(documentRendering, 'complete')

  const nonce = context.get(documentNonce) ?? randomBytes(18).toString('base64')
  context.set(documentNonce, nonce)

  const response = await next()
  if (response.headers.get('Content-Type')?.startsWith('text/html')) {
    response.headers.set('Content-Security-Policy', `script-src 'nonce-${nonce}' 'strict-dynamic'`)
    response.headers.set('Cache-Control', 'public, max-age=3600')
    response.headers.set('CDN-Cache-Control', 'public')
  }
}

export const middleware: RequestMiddleware[] = [session, shell, scriptPolicy]

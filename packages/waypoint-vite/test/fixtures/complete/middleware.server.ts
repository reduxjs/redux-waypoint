import type { RequestMiddleware } from '@reduxjs/waypoint'

import { documentAttributes, documentNonce, documentRendering } from '@reduxjs/waypoint'

/** The tests ask for a complete document with `?complete`. An application chooses by its own rules. */
const chooseRendering: RequestMiddleware = ({ request, context }) => {
  if (new URL(request.url).searchParams.has('complete')) context.set(documentRendering, 'complete')
}

const shell: RequestMiddleware = ({ request, context }) => {
  const label = request.headers.get('X-Test-Document')
  if (label) context.set(documentAttributes, { html: { 'data-document': label } })

  const nonce = request.headers.get('X-Test-Nonce')
  if (nonce !== null) context.set(documentNonce, nonce)

  if (new URL(request.url).searchParams.has('endpoint')) {
    return new Response('Application endpoint', { headers: { 'Cache-Control': 'public', 'Content-Type': 'text/html' } })
  }
}

export const middleware: RequestMiddleware[] = [chooseRendering, shell]

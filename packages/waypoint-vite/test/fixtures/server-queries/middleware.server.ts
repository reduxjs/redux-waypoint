import type { RequestMiddleware } from '@reduxjs/waypoint'

import { shelf } from './library-api'
import { shelfFor } from './shelf.server'

/** Open the shelf of the reader that the cookie names for every request, including a card that the browser loads. */
const openShelf: RequestMiddleware = ({ request, context }) => {
  const reader = /(?:^|;\s*)reader=([^;]+)/.exec(request.headers.get('Cookie') ?? '')?.[1] ?? 'Guest'

  context.set(shelf, shelfFor(decodeURIComponent(reader)))
}

export const middleware: RequestMiddleware[] = [openShelf]

import type { RequestMiddleware } from '@reduxjs/waypoint'

import { documentRendering } from '@reduxjs/waypoint'

/** The tests ask for a complete document with `?complete`. An application chooses by its own rules. */
const chooseRendering: RequestMiddleware = ({ request, context }) => {
  if (new URL(request.url).searchParams.has('complete')) context.set(documentRendering, 'complete')
}

export const middleware: RequestMiddleware[] = [chooseRendering]

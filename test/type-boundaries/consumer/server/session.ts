import type { RequestMiddleware } from '@reduxjs/waypoint'

import { createContextKey } from '@reduxjs/waypoint'
import { findProject } from 'waypoint-probe-db'

/** A structural copy of the session row, so declarations that read it never name the driver. */
export const currentSession = createContextKey<{ id: string; name: string }>('current session')

/** The Node driver stands in for a session store. */
export const requireSession: RequestMiddleware = ({ request, context }) => {
  const id = request.headers.get('x-session')
  if (!id) return new Response(null, { status: 401 })

  const { name } = findProject(id)
  context.set(currentSession, { id, name })
}

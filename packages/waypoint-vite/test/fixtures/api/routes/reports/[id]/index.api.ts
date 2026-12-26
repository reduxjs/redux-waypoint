import type { LoaderArgs } from '@reduxjs/waypoint'

import { requestNumber, visits } from '../../../state.server'

export function loader({ params, request, context }: LoaderArgs) {
  if (params.id === 'latest') return Response.redirect(new URL('/reports/42', request.url), 307)

  return { id: params.id, number: context.get(requestNumber), visits, marker: 'waypoint-api-only' }
}

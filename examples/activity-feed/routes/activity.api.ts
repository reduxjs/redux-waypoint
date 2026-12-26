import { response } from '@reduxjs/waypoint'

import { readActivityPage } from '../feed.server'

export function loader({ params, search }: Route.LoaderArgs) {
  const page = typeof search.page === 'string' ? search.page : search.page?.[0]
  const activity = params.projectId && readActivityPage(params.projectId, Number(page ?? 0))
  if (!activity) return response({ message: 'Unknown project' }, { status: 'not_found' })

  return activity
}

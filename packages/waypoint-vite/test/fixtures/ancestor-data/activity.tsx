import { useRouteData } from '@reduxjs/waypoint'
import { Suspense, use } from 'react'

import { HydrationMark } from './hydration'

type Project = typeof import('./project')

/** The project's loader already reads its update. This waits for that same read. */
function LatestUpdate() {
  const { loaderData } = useRouteData<Project>('/projects/:id')

  return <p id="activity-update">Latest: {use(loaderData.update)}</p>
}

export default function Activity() {
  return (
    <section aria-label="Activity">
      <HydrationMark name="activity" />
      <Suspense fallback={<p id="activity-update-pending">Waiting for the latest update</p>}>
        <LatestUpdate />
      </Suspense>
    </section>
  )
}

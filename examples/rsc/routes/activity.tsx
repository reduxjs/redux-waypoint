import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { useRouteData } from '@reduxjs/waypoint'
import { Suspense, use } from 'react'

import { readProjectProgress, readProjectText } from '../projects.server'

type Module = typeof import('./activity')
type Project = typeof import('./project')

// The loader reads the project's ID with the project's schema.
export { params } from './project'

/** The project's activity takes longer to read than the project itself. Members log progress on the edit page. */
export function loader({ params, request }: LoaderArgs<Module>) {
  return { progress: readProjectProgress(params.id), activity: readProjectText(params.id, 'activity', request) }
}

/** The project's loader already reads its latest update. This waits for the same read. */
function LatestUpdate() {
  const { loaderData } = useRouteData<Project>('/projects/:id')

  return <p id="activity-update">Latest: {use(loaderData.update).description}</p>
}

/**
 * The project appears as soon as its own data is ready, with this in place of the activity. A failure here shows the
 * project's Error view, because this route has none of its own.
 */
export function Pending() {
  return <p id="activity-pending">Loading activity</p>
}

export default function Activity({ data }: RouteProps<Module>) {
  // The project's selected title follows the store, so a local rename shows here too.
  const project = useRouteData<Project>('/projects/:id')

  return (
    <section aria-label="Activity">
      <h2>Activity for {project.data.name}</h2>
      <p id="activity-title">{project.data.title}</p>
      {data.progress.length > 0 && (
        <ul id="progress">
          {/* The log only grows at its end, so an entry's position identifies it. */}
          {data.progress.map((entry, index) => (
            <li key={index}>{entry}</li>
          ))}
        </ul>
      )}
      <p id="activity">{data.activity}</p>
      <Suspense fallback={<p id="activity-update-pending">Loading the latest update</p>}>
        <LatestUpdate />
      </Suspense>
    </section>
  )
}

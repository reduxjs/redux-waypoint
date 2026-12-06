import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { readProjectProgress, readProjectText } from '../projects.server'

type Module = typeof import('./activity')

/** The project's activity takes longer to read than the project itself. Members log progress on the edit page. */
export function loader({ params, request }: LoaderArgs<Module>) {
  if (!params.id) throw new Error('Expected a project ID')
  return { progress: readProjectProgress(params.id), activity: readProjectText(params.id, 'activity', request) }
}

/**
 * The project appears as soon as its own data is ready, with this in place of the activity. A failure here shows the
 * project's Error view, because this route has none of its own.
 */
export function Pending() {
  return <p id="activity-pending">Loading activity</p>
}

export default function Activity({ data }: RouteProps<Module>) {
  return (
    <section aria-label="Activity">
      <h2>Activity</h2>
      {data.progress.length > 0 && (
        <ul id="progress">
          {/* The log only grows at its end, so an entry's position identifies it. */}
          {data.progress.map((entry, index) => (
            <li key={index}>{entry}</li>
          ))}
        </ul>
      )}
      <p id="activity">{data.activity}</p>
    </section>
  )
}

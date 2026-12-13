import type { RouteProps } from '@reduxjs/waypoint'

import { Activity } from '../components/Activity.server'

type Module = typeof import('./summary.server')

export function Pending() {
  return <p id="summary-pending">Loading summary</p>
}

/** Nothing inside the route catches the activity, so the route's Pending view shows until it arrives. */
export default function Summary({ params }: RouteProps<Module>) {
  if (!params.id) throw new Error('Missing project ID')

  return (
    <section id="summary">
      <Activity id={params.id} />
    </section>
  )
}

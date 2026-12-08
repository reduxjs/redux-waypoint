import type { RouteProps } from '@reduxjs/waypoint'

import * as v from 'valibot'

import { Activity } from '../components/Activity.server'

type Module = typeof import('./summary.server')

export const params = v.object({ id: v.string() })

export function Pending() {
  return <p id="summary-pending">Loading summary</p>
}

/** Nothing inside the route catches the activity, so the route's Pending view shows until it arrives. */
export default function Summary({ params }: RouteProps<Module>) {
  return (
    <section id="summary">
      <Activity id={params.id} />
    </section>
  )
}

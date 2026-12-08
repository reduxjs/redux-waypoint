import type { RouteProps } from '@reduxjs/waypoint'

import { Suspense } from 'react'
import * as v from 'valibot'

import { Activity } from '../components/Activity.server'
import { Detail } from '../components/Detail.server'
import Panel from '../components/Panel'

type Module = typeof import('./panels.server')

export const params = v.object({ id: v.string() })

/**
 * Reusable Server Components inside a managed component. The activity streams into its own Suspense boundary, and the
 * panel's Pending view shows until the detail arrives.
 */
export default function Panels({ params }: RouteProps<Module>) {
  return (
    <article>
      <Panel title="Activity">
        <Suspense fallback={<p id="activity-pending">Loading activity</p>}>
          <Activity id={params.id} />
        </Suspense>
      </Panel>
      <Panel title="Detail">
        <Detail id={params.id} />
      </Panel>
    </article>
  )
}

import type { RouteProps } from '@reduxjs/waypoint'

import Panel from '../components/Panel'

/** A client route passes its child route, rendered on the server, to a managed component as its children. */
export default function Notes({ children }: RouteProps<typeof import('./notes')>) {
  return <Panel title="Notes">{children}</Panel>
}

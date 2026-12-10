import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { readUpstream } from './upstream'

type Module = typeof import('./unowned')

/** No route in this page's chain exports an ErrorBoundary. */
export function loader({ request }: LoaderArgs<Module>) {
  return { title: readUpstream(request, '/title') }
}

export function Pending() {
  return <p id="unowned-pending">Loading page</p>
}

export default function Unowned({ data }: RouteProps<Module>) {
  return <h1>{data.title}</h1>
}

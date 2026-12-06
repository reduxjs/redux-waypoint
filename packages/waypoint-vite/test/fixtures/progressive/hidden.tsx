import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { readUpstream } from './upstream'

type Module = typeof import('./hidden')

export function loader({ request }: LoaderArgs<Module>) {
  return { hidden: readUpstream(request, '/hidden') }
}

export function Pending() {
  return <p id="hidden-pending">Loading hidden</p>
}

export default function Hidden({ data }: RouteProps<Module>) {
  return <p id="hidden">{data.hidden}</p>
}

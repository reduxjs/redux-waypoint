import type { LoaderArgs, RouteProps } from '@reduxjs/waypoint'

import { readUpstream } from './upstream'

type Module = typeof import('./card')

export function loader({ request }: LoaderArgs<Module>) {
  return { card: readUpstream(request, '/card') }
}

export function Pending() {
  return <p id="card-pending">Loading card</p>
}

export function ErrorBoundary() {
  return <p id="card-error">Card unavailable</p>
}

export default function Card({ data }: RouteProps<Module>) {
  return <p id="card">{data.card}</p>
}
